/**
 * Cœur du pont entre la TUI « prmt » et le moteur de politique de la console.
 *
 * La TUI pose une question par ligne (JSON), le pont répond par ligne. Il n'exécute jamais rien :
 * il analyse une commande, rend un verdict, et tient à jour la liste blanche et le périmètre que
 * les deux interfaces partagent.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { Analysis, Element } from '../../shared/analysis.ts'
import { scopeInput } from '../../shared/schemas.ts'
import type { PolicyMode, PolicyOutcome, PolicyReason, Verdict } from '../../shared/types.ts'
import type { Analyzer } from '../engine/analyzer.ts'
import { APPS, CMDLETS, appKey } from '../engine/catalog.ts'
import { existingDirectory, hostInScope, isInside, mentionedHosts } from '../engine/paths.ts'
import { evaluate, modulesToPreload } from '../engine/policy.ts'
import { decide, isPolicyMode } from '../engine/relax.ts'
import type { Journal } from '../journal.ts'
import type { ScopeStore, SettingsStore } from '../stores.ts'

export interface BridgeDeps {
  analyzer: Analyzer
  settings: SettingsStore
  scope: ScopeStore
  journal: Journal
  home: string
  systemRoot: string
  dataDir: string
}

export type BridgeRequest = Record<string, unknown> & { id?: unknown; op?: unknown }

export interface BridgeVerdict extends Verdict {
  outcome: PolicyOutcome
  mode: PolicyMode
  /** Raisons qui refusent la commande dans ce mode. */
  blocking: PolicyReason[]
  modules: string[]
  /** La commande doit s'exécuter en mode de langage contraint (réglage de la console, commandes de la liste blanche). */
  constrained: boolean
  /** « cd dossier » seul : le dossier où la commande mène. */
  cd?: string
}

export class BridgeError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

const MAX_COMMAND = 4000
const MAX_SCRIPT = 256 * 1024

/** Toutes les constantes d'une commande, quel que soit leur niveau (paramètres, listes). */
function constants(elements: readonly Element[]): string[] {
  const out: string[] = []
  for (const el of elements) {
    if ((el.k === 's' || el.k === 'n' || el.k === 'x') && el.v) out.push(el.v)
    if (el.a) out.push(...constants([el.a]))
    if (el.i) out.push(...constants(el.i))
  }
  return out
}

/** Machines citées en clair dans les arguments d'une commande (adresses IPv4, hôtes d'URL). */
export function explicitTargets(analysis: Analysis): string[] {
  const hosts = new Set<string>()
  for (const cmd of analysis.commands) {
    for (const value of [cmd.name ?? '', ...constants(cmd.elements)]) for (const host of mentionedHosts(value)) hosts.add(host)
  }
  return [...hosts]
}

/**
 * Script PowerShell que la commande lance par son chemin : « .\\scan.ps1 », « & C:\\x\\scan.ps1 »,
 * « powershell -File scan.ps1 ». Renvoie le chemin tel qu'il est écrit, ou null.
 */
export function scriptPath(analysis: Analysis): string | null {
  if (!analysis.ok || analysis.commands.length !== 1) return null
  const cmd = analysis.commands[0]
  if (!cmd?.name) return null
  if (/\.ps1$/i.test(cmd.name)) return cmd.name
  if (!/^(?:powershell|pwsh)(?:\.exe)?$/i.test(cmd.name)) return null
  const values = cmd.elements.filter((el) => el.k === 's' && typeof el.v === 'string').map((el) => el.v ?? '')
  return values.find((v) => /\.ps1$/i.test(v)) ?? null
}
const CD_NODES = new Set(['ScriptBlockAst', 'NamedBlockAst', 'PipelineAst', 'CommandAst', 'CommandParameterAst', 'StringConstantExpressionAst'])

const text = (value: unknown, name: string): string => {
  if (typeof value !== 'string' || value.trim() === '') throw new BridgeError('bad_request', `Champ « ${name} » manquant.`)
  return value
}

const names = (value: unknown): string[] => {
  if (!Array.isArray(value) || value.length === 0 || value.length > 20) throw new BridgeError('bad_request', 'Champ « names » : une liste de 1 à 20 noms est attendue.')
  return value.map((v) => text(v, 'names').trim())
}

/**
 * « cd dossier » (ou « D: ») seul sur sa ligne : renvoie le dossier demandé, sinon null.
 * Dans une commande composée, Set-Location reste interdit : les chemins relatifs qui suivent ne seraient plus vérifiables.
 */
export function soleCd(analysis: Analysis): string | null {
  if (!analysis.ok || analysis.commands.length !== 1) return null
  if (analysis.redirections.length + analysis.variables.length + analysis.members.length + analysis.types.length + analysis.assignTargets.length > 0) return null
  if (analysis.nodes.some((node) => !CD_NODES.has(node))) return null
  const cmd = analysis.commands[0]
  if (!cmd || cmd.bindErrors.length > 0) return null
  if (cmd.kind === 'Function' && /^[A-Za-z]:$/.test(cmd.name ?? '') && cmd.elements.length <= 1) return `${(cmd.name ?? '').toUpperCase()}\\`
  if ((cmd.resolved ?? '').toLowerCase() !== 'set-location' || cmd.bound.length !== 1) return null
  const bound = cmd.bound[0]
  if (!bound || !['path', 'literalpath'].includes(bound.name.toLowerCase())) return null
  return bound.el?.k === 's' && bound.el.v ? bound.el.v : null
}

export class Bridge {
  private readonly deps: BridgeDeps

  constructor(deps: BridgeDeps) {
    this.deps = deps
  }

  summary(): Record<string, unknown> {
    const s = this.deps.settings.get()
    const counts = { read: 0, sensitive: 0, destructive: 0, forbidden: 0 }
    for (const rule of [...CMDLETS.values(), ...APPS.values()]) counts[rule.level]++
    return {
      counts,
      constrained: s.engine.constrainedLanguage,
      custom: s.allowlist.custom,
      unlocked: s.allowlist.unlocked,
      roots: s.engine.roots,
      targets: this.deps.scope.list().map((t) => ({ host: t.host, includeSubdomains: t.includeSubdomains, note: t.note, attestedAt: t.attestedAt })),
      dataDir: this.deps.dataDir,
    }
  }

  async verdict(command: string, cwd: string | null, mode: PolicyMode): Promise<BridgeVerdict> {
    if (command.length > MAX_COMMAND) throw new BridgeError('too_long', `Commande trop longue (${command.length} caractères, ${MAX_COMMAND} au plus).`)
    const { settings, scope, home, systemRoot, analyzer } = this.deps
    const s = settings.get()
    const dir = cwd && cwd.trim() ? cwd : (s.engine.roots[0] ?? home)
    const analysis = await analyzer.analyze(command.trim())

    const target = soleCd(analysis)
    if (target !== null) {
      const cmd = analysis.commands[0]
      const finding = { name: cmd?.name ?? 'cd', resolved: 'Set-Location', kind: 'Cmdlet' as const, source: null, level: 'read' as const, note: 'dossier courant' }
      const found = existingDirectory(dir, target, home)
      if (!found.ok) {
        const reason: PolicyReason = { code: 'bad-cwd', message: found.message, severity: 'block', floor: true }
        return { level: 'denied', reasons: [reason], commands: [{ ...finding, level: 'denied' }], writes: [], network: [], outcome: 'refused', mode, blocking: [reason], modules: [], constrained: false }
      }
      const reasons: PolicyReason[] = [{ code: 'cd', message: `Change le dossier courant : ${found.cwd}`, severity: 'info' }]
      if (!s.engine.roots.some((root) => isInside(found.cwd, root)))
        reasons.push({ code: 'cd-outside', message: 'Ce dossier est en dehors de tes dossiers autorisés : les écritures y seront refusées.', severity: 'info' })
      return { level: 'read', reasons, commands: [finding], writes: [], network: [], outcome: 'read', mode, blocking: [], modules: [], constrained: s.engine.constrainedLanguage, cd: found.cwd }
    }

    // La TUI applique son mode « stricte/souple » via decide() ci-dessous : l'évaluation reste stricte (soft: false).
    const ctx = { cwd: dir, roots: s.engine.roots, home, custom: s.allowlist.custom, unlocked: s.allowlist.unlocked, targets: scope.list(), systemRoot, soft: false }
    const verdict = evaluate(analysis, ctx)
    const decision = decide(verdict, mode)
    const result: BridgeVerdict = { ...verdict, ...decision, mode, modules: modulesToPreload(analysis), constrained: s.engine.constrainedLanguage && decision.outcome !== 'outside' }
    if (decision.outcome !== 'outside') return result

    // Hors politique (mode souple) : l'analyse ne sait pas ce que fait la commande. Deux contrôles restent possibles.
    // 1. Une machine citée en clair dans ses arguments doit être dans le périmètre.
    const foreign = explicitTargets(analysis).filter((host) => !hostInScope(host, scope.list()))
    if (foreign.length > 0) {
      const blocking: PolicyReason[] = foreign.map((host) => ({
        code: 'target-out-of-scope',
        severity: 'block',
        floor: true,
        subject: host,
        message: `« ${host} » n’est pas dans ton périmètre autorisé, et cette commande n’est pas analysable : elle est refusée.`,
        plain: `« ${host} » n’est pas dans ton périmètre autorisé, et cette commande n’est pas analysable : elle est refusée.`,
      }))
      return { ...result, outcome: 'refused', blocking, reasons: [...verdict.reasons, ...blocking], network: [...new Set([...verdict.network, ...foreign])] }
    }
    // 2. Un script PowerShell lancé par son chemin : son contenu, lui, s'analyse.
    const script = scriptPath(analysis)
    if (script) return this.withScript(result, script, dir, mode, ctx)
    return result
  }

  /** Analyse le contenu d'un script .ps1 : ses planchers refusent la commande, le reste s'ajoute à ce que tu lis avant de valider. */
  private async withScript(outer: BridgeVerdict, script: string, dir: string, mode: PolicyMode, ctx: Parameters<typeof evaluate>[1]): Promise<BridgeVerdict> {
    const file = path.win32.resolve(dir, script.replace(/^~(?=[\\/])/, this.deps.home))
    const name = path.win32.basename(file)
    const note = (message: string): BridgeVerdict => ({ ...outer, reasons: [...outer.reasons, { code: 'script', message, severity: 'warn' }] })
    let content: string
    try {
      if (/^[\\/]{2}/.test(file)) return outer
      if (fs.statSync(file).size > MAX_SCRIPT) return note(`${name} est trop long pour être analysé : son contenu n’est pas contrôlé.`)
      content = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim()
    } catch {
      return note(`${name} est introuvable ou illisible : son contenu n’est pas contrôlé.`)
    }
    if (!content) return outer
    const inner = evaluate(await this.deps.analyzer.analyze(content), ctx)
    const floors = decide(inner, mode).blocking
    if (floors.length > 0) {
      const blocking = floors.map((r) => ({ ...r, message: `Dans ${name} : ${r.plain ?? r.message}`, plain: `Dans ${name} : ${r.plain ?? r.message}` }))
      return { ...outer, outcome: 'refused', blocking, reasons: [...outer.reasons, ...blocking], writes: inner.writes, network: inner.network }
    }
    return {
      ...note(`Contenu de ${name} analysé : aucune commande destructrice verrouillée ni cible hors périmètre.`),
      writes: [...new Set([...outer.writes, ...inner.writes])],
      network: [...new Set([...outer.network, ...inner.network])],
    }
  }

  /** Autorise des commandes : débloque une destructrice, ou ajoute une commande absente de la liste. Les interdites le restent. */
  allow(list: string[]): { added: string[]; unlocked: string[]; already: string[]; refused: { name: string; reason: string }[] } {
    const s = this.deps.settings.get()
    const custom = [...s.allowlist.custom]
    const unlocked = [...s.allowlist.unlocked]
    const result = { added: [] as string[], unlocked: [] as string[], already: [] as string[], refused: [] as { name: string; reason: string }[] }
    for (const raw of list) {
      if (!/^[A-Za-z][\w.-]{0,63}$/.test(raw)) {
        result.refused.push({ name: raw, reason: 'nom de commande invalide' })
        continue
      }
      const lower = raw.toLowerCase()
      const key = appKey(raw).key
      const cmdlet = CMDLETS.get(lower)
      const app = cmdlet ? undefined : APPS.get(key)
      const rule = cmdlet ?? app
      const id = cmdlet ? lower : key
      if (rule?.level === 'forbidden') result.refused.push({ name: raw, reason: `interdite (${rule.note ?? rule.category})` })
      else if (rule?.level === 'destructive' || app?.unlockable) {
        if (unlocked.includes(id)) result.already.push(raw)
        else {
          unlocked.push(id)
          result.unlocked.push(raw)
        }
      } else if (rule || custom.some((c) => c.name.toLowerCase() === id)) result.already.push(raw)
      else if (custom.length >= 60) result.refused.push({ name: raw, reason: 'la liste personnelle est limitée à 60 commandes' })
      else {
        custom.push({ name: id, level: 'sensitive' })
        result.added.push(raw)
      }
    }
    if (result.added.length + result.unlocked.length > 0) {
      this.deps.settings.patch({ allowlist: { custom, unlocked } })
      this.deps.journal.add({
        kind: 'settings',
        outcome: 'info',
        title: `Liste blanche modifiée depuis la TUI : ${[...result.added, ...result.unlocked].join(', ')}`,
        data: { origin: 'tui', added: result.added, unlocked: result.unlocked },
      })
    }
    return result
  }

  revoke(list: string[]): { removed: string[] } {
    const s = this.deps.settings.get()
    const wanted = new Set(list.flatMap((n) => [n.toLowerCase(), appKey(n).key]))
    const custom = s.allowlist.custom.filter((c) => !wanted.has(c.name.toLowerCase()))
    const unlocked = s.allowlist.unlocked.filter((u) => !wanted.has(u.toLowerCase()))
    const removed = [...s.allowlist.custom.map((c) => c.name), ...s.allowlist.unlocked].filter((n) => wanted.has(n.toLowerCase()))
    if (removed.length > 0) {
      this.deps.settings.patch({ allowlist: { custom, unlocked } })
      this.deps.journal.add({ kind: 'settings', outcome: 'info', title: `Autorisation retirée depuis la TUI : ${removed.join(', ')}`, data: { origin: 'tui', removed } })
    }
    return { removed }
  }

  async handle(req: BridgeRequest): Promise<unknown> {
    const { scope, journal } = this.deps
    switch (req.op) {
      case 'verdict':
        return this.verdict(text(req.command, 'command'), typeof req.cwd === 'string' ? req.cwd : null, isPolicyMode(req.mode) ? req.mode : 'stricte')
      case 'politique':
        return this.summary()
      case 'autoriser':
        return { ...this.allow(names(req.names)), policy: this.summary() }
      case 'retirer':
        return { ...this.revoke(names(req.names)), policy: this.summary() }
      case 'cible-ajouter': {
        const parsed = scopeInput.safeParse({ host: req.host, note: typeof req.note === 'string' ? req.note : '', includeSubdomains: req.includeSubdomains === true, attest: req.attest })
        if (!parsed.success) throw new BridgeError('bad_request', parsed.error.issues[0]?.message ?? 'Cible invalide.')
        const target = scope.add(parsed.data)
        journal.add({
          kind: 'scope',
          outcome: 'info',
          title: `Cible ajoutée au périmètre depuis la TUI : ${target.host}`,
          detail: 'Attestation : la cible t’appartient ou tu as une autorisation écrite.',
          data: { origin: 'tui', host: target.host, includeSubdomains: target.includeSubdomains, note: target.note },
        })
        return { added: target.host, policy: this.summary() }
      }
      case 'cible-retirer': {
        const host = text(req.host, 'host').trim().toLowerCase()
        const target = scope.list().find((t) => t.host === host)
        if (!target) throw new BridgeError('not_found', `« ${host} » n’est pas dans le périmètre.`)
        scope.remove(target.id)
        journal.add({ kind: 'scope', outcome: 'info', title: `Cible retirée du périmètre depuis la TUI : ${host}`, data: { origin: 'tui', host } })
        return { removed: host, policy: this.summary() }
      }
      default:
        throw new BridgeError('unknown_op', `Opération inconnue : ${String(req.op)}`)
    }
  }
}
