/**
 * Moteur d'exécution : le seul chemin par lequel une commande peut s'exécuter.
 *
 *   1. preview()  analyse la commande, applique la politique, délivre un ticket à usage unique ;
 *   2. start()    exige ce ticket et la confirmation humaine, puis lance PowerShell ;
 *   3. chaque refus et chaque exécution sont écrits dans le journal.
 *
 * L'IA ne peut qu'appeler preview() : elle propose, l'humain confirme.
 */
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Analysis } from '../../shared/analysis.ts'
import type { ExecEvent, ExecOrigin, ExecSummary, Preview, ScopeTarget, Settings, Verdict } from '../../shared/types.ts'
import { AppError, badRequest } from '../errors.ts'
import type { Journal } from '../journal.ts'
import type { Analyzer } from './analyzer.ts'
import { isInside } from './paths.ts'
import { evaluate, modulesToPreload, type PolicyContext } from './policy.ts'
import type { ProbeResult, Runner, RunHandle } from './runner.ts'

export interface EngineDeps {
  analyzer: Analyzer
  runner: Runner
  journal: Journal
  settings: () => Settings
  targets: () => readonly ScopeTarget[]
  probe: ProbeResult
  home: string
  systemRoot: string
}

interface Ticket {
  command: string
  cwd: string
  analysis: Analysis
  verdict: Verdict
  modules: string[]
  origin: ExecOrigin
  expiresAt: number
}

export interface StartOptions {
  acknowledge?: boolean | undefined
  confirmation: 'human' | 'auto'
}

export interface Execution {
  execId: string
  events: AsyncGenerator<ExecEvent>
}

const TICKET_TTL_MS = 5 * 60_000
const MAX_RUNNING = 4
const MAX_OUTPUT_BYTES = 1024 * 1024
const win = path.win32

export class Engine {
  private readonly tickets = new Map<string, Ticket>()
  private readonly active = new Map<string, RunHandle>()
  private readonly deps: EngineDeps

  constructor(deps: EngineDeps) {
    this.deps = deps
  }

  get available(): boolean {
    return this.deps.probe.available
  }

  get running(): number {
    return this.active.size
  }

  defaultCwd(): string {
    return this.deps.settings().engine.roots[0] ?? this.deps.home
  }

  /** Valide un changement de dossier demandé par le terminal (« cd »), sans passer par PowerShell. */
  resolveCwd(from: string, to: string): string {
    const expanded = to === '~' || /^~[\\/]/.test(to) ? this.deps.home + to.slice(1) : to
    if (/^[\\/]{2}/.test(expanded)) throw badRequest('Les chemins réseau ne sont pas autorisés.')
    return this.checkCwd(win.resolve(from, expanded))
  }

  private checkCwd(cwd: string): string {
    const roots = this.deps.settings().engine.roots
    let real: string
    try {
      real = fs.realpathSync.native(cwd)
      if (!fs.statSync(real).isDirectory()) throw new Error('pas un dossier')
    } catch {
      throw badRequest(`Le dossier « ${cwd} » n’existe pas.`, 'bad_cwd')
    }
    if (!roots.some((root) => isInside(real, root))) throw badRequest(`« ${real} » est en dehors des dossiers autorisés (${roots.join(', ')}).`, 'cwd_out_of_scope')
    return real
  }

  private policyContext(cwd: string): PolicyContext {
    const settings = this.deps.settings()
    return {
      cwd,
      roots: settings.engine.roots,
      home: this.deps.home,
      custom: settings.allowlist.custom,
      unlocked: settings.allowlist.unlocked,
      targets: this.deps.targets(),
      systemRoot: this.deps.systemRoot,
    }
  }

  async preview(command: string, cwd: string | undefined, origin: ExecOrigin): Promise<Preview> {
    if (!this.available) throw new AppError('engine_down', 503, this.deps.probe.error ?? 'Le moteur PowerShell n’est pas disponible.')
    const text = command.trim()
    if (/`\s*$/.test(text)) throw badRequest('La commande ne peut pas se terminer par un accent grave (continuation de ligne).')
    const dir = this.checkCwd(cwd ?? this.defaultCwd())
    const analysis = await this.deps.analyzer.analyze(text)
    const verdict = evaluate(analysis, this.policyContext(dir))

    if (verdict.level === 'denied') {
      this.deps.journal.add({
        kind: 'refusal',
        outcome: 'refused',
        title: text.length > 120 ? `${text.slice(0, 120)}…` : text,
        detail: verdict.reasons.filter((r) => r.severity === 'block').map((r) => r.message).join('\n'),
        data: { command: text, cwd: dir, origin, codes: verdict.reasons.filter((r) => r.severity === 'block').map((r) => r.code) },
      })
      return { ticket: null, command: text, cwd: dir, verdict, expiresAt: null }
    }

    const now = Date.now()
    for (const [id, t] of this.tickets) if (t.expiresAt < now) this.tickets.delete(id)
    if (this.tickets.size > 200) this.tickets.clear()
    const ticket = randomBytes(16).toString('hex')
    const expiresAt = now + TICKET_TTL_MS
    this.tickets.set(ticket, { command: text, cwd: dir, analysis, verdict, modules: modulesToPreload(analysis), origin, expiresAt })
    return { ticket, command: text, cwd: dir, verdict, expiresAt }
  }

  /** Lance la commande d'un ticket. Toutes les vérifications ont lieu avant le premier événement. */
  start(ticketId: string, options: StartOptions): Execution {
    const ticket = this.tickets.get(ticketId)
    if (!ticket || ticket.expiresAt < Date.now()) {
      this.tickets.delete(ticketId)
      throw new AppError('ticket_expired', 410, 'Cette prévisualisation a expiré ou a déjà servi. Relance la commande.')
    }
    const settings = this.deps.settings()
    // Les réglages ou le périmètre ont pu changer depuis la prévisualisation : la politique tranche à nouveau.
    const current = evaluate(ticket.analysis, this.policyContext(ticket.cwd))
    if (current.level === 'denied' || (current.level === 'sensitive' && ticket.verdict.level === 'read')) {
      this.tickets.delete(ticketId)
      throw new AppError('policy_changed', 409, 'Les réglages ont changé depuis la prévisualisation : relance la commande pour la faire réévaluer.')
    }
    if (ticket.verdict.level === 'sensitive' && options.acknowledge !== true)
      throw new AppError('ack_required', 428, 'Cette commande est sensible : coche la case de confirmation avant de l’exécuter.')
    if (options.confirmation === 'auto' && (ticket.verdict.level !== 'read' || ticket.origin !== 'terminal' || settings.engine.confirmRead))
      throw new AppError('confirmation_required', 428, 'Cette commande demande une confirmation humaine.')
    if (this.active.size >= MAX_RUNNING) throw new AppError('busy', 429, `${MAX_RUNNING} commandes sont déjà en cours. Attends la fin de l’une d’elles ou annule-la.`)
    this.tickets.delete(ticketId)

    const execId = randomBytes(8).toString('hex')
    const handle = this.deps.runner.run({
      command: ticket.command,
      cwd: ticket.cwd,
      modules: ticket.modules,
      constrained: settings.engine.constrainedLanguage,
      timeoutMs: settings.engine.timeoutSec * 1000,
      maxBytes: MAX_OUTPUT_BYTES,
    })
    this.active.set(execId, handle)
    const { journal } = this.deps
    const active = this.active

    async function* stream(): AsyncGenerator<ExecEvent> {
      let tail = ''
      let ended = false
      try {
        yield { type: 'start', execId, startedAt: new Date().toISOString() }
        for await (const event of handle.events) {
          if (event.type === 'out') {
            tail = (tail + event.text).slice(-800)
            yield event
            continue
          }
          ended = true
          const outcome = event.cancelled ? 'cancelled' : event.timedOut || event.exitCode !== 0 ? 'error' : 'ok'
          journal.add({
            kind: 'command',
            outcome,
            title: ticket && ticket.command.length > 120 ? `${ticket.command.slice(0, 120)}…` : (ticket?.command ?? ''),
            detail: event.timedOut ? `Arrêtée après ${Math.round(event.durationMs / 1000)} s (délai dépassé).` : event.cancelled ? 'Annulée par l’utilisateur.' : `Code de sortie ${event.exitCode ?? '?'} en ${event.durationMs} ms.`,
            data: {
              command: ticket?.command,
              cwd: ticket?.cwd,
              level: ticket?.verdict.level,
              origin: ticket?.origin,
              confirmation: options.confirmation,
              exitCode: event.exitCode,
              durationMs: event.durationMs,
              timedOut: event.timedOut,
              truncated: event.truncated,
              tail,
            },
          })
          yield event
        }
      } finally {
        active.delete(execId)
        // Le client a coupé la connexion avant la fin : on arrête la commande plutôt que de la laisser tourner sans témoin.
        if (!ended) handle.cancel()
      }
    }
    return { execId, events: stream() }
  }

  cancel(execId: string): boolean {
    const handle = this.active.get(execId)
    if (!handle) return false
    handle.cancel()
    return true
  }

  cancelAll(): void {
    for (const handle of this.active.values()) handle.cancel()
  }

  /** Exécute jusqu'au bout et rassemble la sortie (utilisé par le cerveau et les audits). */
  async collect(execution: Execution, onEvent?: (event: ExecEvent) => void): Promise<ExecSummary> {
    let output = ''
    let summary: ExecSummary = { exitCode: null, durationMs: 0, cancelled: false, timedOut: false, truncated: false, output: '' }
    for await (const event of execution.events) {
      onEvent?.(event)
      if (event.type === 'out' && output.length < 200_000) output += event.text
      else if (event.type === 'end') summary = { exitCode: event.exitCode, durationMs: event.durationMs, cancelled: event.cancelled, timedOut: event.timedOut, truncated: event.truncated, output: '' }
    }
    return { ...summary, output }
  }

  /** Commande fixe d'un module d'audit : elle doit être classée « lecture » par la même politique. */
  async runRead(command: string, cwd?: string): Promise<ExecSummary> {
    const preview = await this.preview(command, cwd, 'audit')
    if (preview.verdict.level !== 'read' || !preview.ticket) {
      const why = preview.verdict.reasons.find((r) => r.severity === 'block')?.message ?? 'commande non classée en lecture'
      throw new AppError('audit_command_refused', 500, `Commande d’audit refusée par la politique : ${why}`)
    }
    return this.collect(this.start(preview.ticket, { confirmation: 'human' }))
  }
}
