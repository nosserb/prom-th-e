/** État de la plateforme pour le tableau de bord. Tout vient de mesures réelles : journal, audits, Ollama, moteur. */
import fs from 'node:fs'
import path from 'node:path'
import type { Alert, CatalogItem, CatalogLevel, DayStat, JournalEntry, PlatformStatus, ScopeTarget, Settings, Severity } from '../shared/types.ts'
import type { Audits } from './audits/registry.ts'
import { countBySeverity, MODULES } from './audits/registry.ts'
import type { Brain } from './brain/brain.ts'
import type { ModelProvider, ProviderHealth } from './brain/provider.ts'
import { VERSION, type Config } from './config.ts'
import { APPS, CMDLETS } from './engine/catalog.ts'
import type { Engine } from './engine/engine.ts'
import type { ProbeResult } from './engine/runner.ts'
import type { Journal } from './journal.ts'
import { RENDEZVOUS } from './lien.ts'
import type { SearchBackend, SearchHealth } from './search/searxng.ts'

export interface StatusDeps {
  config: Config
  startedAt: string
  journal: Journal
  audits: Audits
  brain: Brain
  engine: Engine
  probe: ProbeResult
  provider: () => ModelProvider
  search: () => SearchBackend
  settings: () => Settings
  targets: () => readonly ScopeTarget[]
  /** Nombre de requêtes refusées par la garde depuis le démarrage. */
  guardRejections: () => { count: number; last: string | null; reason: string | null }
  /** Accès depuis le téléphone (server/telephone/acces.ts). */
  phone: () => { active: boolean; urls: string[]; devices: number }
}

const DAYS = 14
const dayKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function catalogItems(settings: Settings): CatalogItem[] {
  const unlocked = new Set(settings.allowlist.unlocked.map((u) => u.toLowerCase()))
  const items: CatalogItem[] = []
  for (const [name, rule] of CMDLETS) items.push({ name, level: rule.level, category: rule.category, note: rule.note ?? '', ...(rule.level === 'destructive' ? { unlocked: unlocked.has(name) } : {}) })
  for (const [name, rule] of APPS) items.push({ name: `${name}.exe`, level: rule.level, category: rule.category, note: rule.note ?? '', ...(rule.level === 'destructive' || rule.unlockable ? { unlocked: unlocked.has(name) } : {}) })
  for (const c of settings.allowlist.custom) items.push({ name: c.name, level: c.level, category: 'liste personnelle', note: 'ajoutée par toi, arguments non contrôlés', custom: true })
  return items.sort((a, b) => a.name.localeCompare(b.name))
}

export function dayStats(entries: readonly JournalEntry[], now: Date): DayStat[] {
  const days = new Map<string, DayStat>()
  for (let i = DAYS - 1; i >= 0; i--) {
    const d = new Date(now)
    d.setDate(d.getDate() - i)
    const date = dayKey(d)
    days.set(date, { date, executed: 0, failed: 0, refused: 0 })
  }
  for (const e of entries) {
    if (e.kind !== 'command' && e.kind !== 'refusal') continue
    const stat = days.get(dayKey(new Date(e.at)))
    if (!stat) continue
    if (e.kind === 'refusal') stat.refused++
    else if (e.outcome === 'ok') stat.executed++
    // Une commande annulée (par toi, ici ou dans la TUI) n'est pas un échec
    else if (e.outcome !== 'cancelled') stat.failed++
  }
  return [...days.values()]
}

export class StatusService {
  private health: { at: number; value: ProviderHealth } | null = null
  private searchHealthCache: { at: number; url: string; value: SearchHealth } | null = null
  private readonly deps: StatusDeps

  constructor(deps: StatusDeps) {
    this.deps = deps
  }

  /** L'état d'Ollama est gardé trois secondes pour ne pas l'interroger à chaque rafraîchissement. */
  private async providerHealth(): Promise<ProviderHealth> {
    if (this.health && Date.now() - this.health.at < 3000) return this.health.value
    const value = await this.deps.provider().health()
    this.health = { at: Date.now(), value }
    return value
  }

  /** SearXNG n'est interrogé que si la recherche est active, et pas plus d'une fois toutes les trois secondes. */
  private async searchHealth(settings: Settings): Promise<PlatformStatus['search']> {
    const { enabled, url } = settings.search
    if (!enabled) return { enabled, url, available: false, latencyMs: null, error: null }
    const cache = this.searchHealthCache
    if (cache && cache.url === url && Date.now() - cache.at < 3000) return { enabled, url, ...cache.value }
    const value = await this.deps.search().health()
    this.searchHealthCache = { at: Date.now(), url, value }
    return { enabled, url, ...value }
  }

  private alerts(entries: readonly JournalEntry[]): Alert[] {
    const alerts: Alert[] = []
    const { probe, audits, guardRejections } = this.deps
    const now = new Date().toISOString()
    if (!probe.available) alerts.push({ id: 'engine', at: now, severity: 'high', title: 'Moteur PowerShell indisponible', detail: probe.error ?? 'PowerShell ne répond pas.', source: 'system' })
    const guard = guardRejections()
    if (guard.count > 0 && guard.last) alerts.push({ id: 'guard', at: guard.last, severity: 'medium', title: `${guard.count} requête${guard.count > 1 ? 's' : ''} refusée${guard.count > 1 ? 's' : ''} par la garde de l’API`, detail: `Dernier motif : ${guard.reason ?? 'inconnu'}. Une autre page ou un autre programme a tenté d’appeler le serveur local.`, source: 'guard' })
    for (const run of audits.latest()) {
      for (const f of run.findings) {
        if (f.severity !== 'critical' && f.severity !== 'high') continue
        alerts.push({ id: `${run.id}-${f.id}`, at: run.startedAt, severity: f.severity, title: f.title, detail: `${run.target} · ${f.detail}`, source: 'audit' })
      }
    }
    const weekAgo = Date.now() - 7 * 86_400_000
    for (let i = entries.length - 1, kept = 0; i >= 0 && kept < 5; i--) {
      const e = entries[i]
      if (!e || e.kind !== 'refusal' || new Date(e.at).getTime() < weekAgo) continue
      const codes = Array.isArray(e.data?.codes) ? (e.data.codes as unknown[]).map(String) : []
      if (!codes.some((c) => ['forbidden', 'destructive', 'method-call', 'static-member', 'dynamic-command', 'target-out-of-scope', 'out-of-scope', 'unc-path', 'env-assign', 'drive-variable'].includes(c))) continue
      kept++
      alerts.push({ id: e.id, at: e.at, severity: 'low', title: 'Commande refusée par la politique', detail: `${e.title}${e.data?.origin === 'ai' ? ' (proposée par le modèle)' : e.data?.origin === 'tui' ? ' (dans la TUI prmt)' : ''}`, source: 'policy' })
    }
    const order: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 }
    return alerts.sort((a, b) => order[a.severity] - order[b.severity] || b.at.localeCompare(a.at)).slice(0, 12)
  }

  async snapshot(): Promise<PlatformStatus> {
    const { config, journal, audits, brain, engine, probe, settings, targets, startedAt } = this.deps
    const s = settings()
    const [health, search] = await Promise.all([this.providerHealth(), this.searchHealth(s)])
    let models: PlatformStatus['models'] = { installed: [], loaded: [], selected: null }
    if (health.available) {
      try {
        models = await brain.models()
      } catch {
        /* Ollama a répondu à /api/version mais pas à la suite : on garde les listes vides */
      }
    }
    const entries = journal.all()
    const days = dayStats(entries, new Date())
    const levels: Record<CatalogLevel, number> = { read: 0, sensitive: 0, destructive: 0, forbidden: 0 }
    for (const rule of [...CMDLETS.values(), ...APPS.values()]) levels[rule.level]++

    const findings: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
    const latest = audits.latest()
    for (const run of latest) {
      const counts = countBySeverity(run.findings)
      for (const key of Object.keys(findings) as Severity[]) findings[key] += counts[key]
    }
    const history = audits.history()
    const ai = entries.filter((e) => e.kind === 'ai' && e.outcome === 'ok')
    // Activité de la TUI : les entrées de son journal (commandes exécutées, refusées, annulées)
    const fromTui = entries.filter((e) => e.data?.origin === 'tui' && (e.kind === 'command' || e.kind === 'refusal'))
    const speeds = ai.map((e) => Number(e.data?.tokensPerSec ?? 0)).filter((v) => v > 0).slice(-20)

    return {
      server: { version: VERSION, startedAt, listen: `${config.host}:${config.port}`, dataDir: config.dataDir, phone: this.deps.phone() },
      tui: { linked: fs.existsSync(path.join(config.tuiDir, RENDEZVOUS)), lastAt: fromTui.at(-1)?.at ?? null, actions: fromTui.length },
      ollama: { available: health.available, version: health.version, latencyMs: health.latencyMs, error: health.error, baseUrl: s.ollama.baseUrl },
      models,
      search,
      fullCyber: s.fullCyber,
      autoRun: s.autoRun,
      policyMode: s.policy,
      engine: { available: probe.available, version: probe.version, codePage: probe.codePage, constrained: s.engine.constrainedLanguage, running: engine.running, timeoutSec: s.engine.timeoutSec, error: probe.error },
      policy: { ...levels, custom: s.allowlist.custom.length, targets: targets().length },
      stats: {
        days,
        executed: days.reduce((n, d) => n + d.executed, 0),
        refused: days.reduce((n, d) => n + d.refused, 0),
        failed: days.reduce((n, d) => n + d.failed, 0),
        audits: history.length,
        aiReplies: ai.length,
        speeds,
        findings,
      },
      recent: journal.query({ limit: 8 }),
      alerts: this.alerts(entries),
      audits: MODULES.map((m) => ({ module: m.info.id, title: m.info.title, last: history.find((h) => h.module === m.info.id) ?? null })),
    }
  }
}
