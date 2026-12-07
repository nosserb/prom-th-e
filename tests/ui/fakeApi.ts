/** Faux serveur local pour les tests d'interface : il remplace fetch et note chaque appel. */
import { vi } from 'vitest'
import type { KnowledgeList, KnowledgePage, PlatformStatus, Preview, Settings, Verdict } from '@shared/types.ts'

export interface Call {
  method: string
  path: string
  body: unknown
  /** La chaîne de requête, « ?kind=search » ou vide. */
  query: string
  /** Les en-têtes envoyés, noms en minuscules (« x-promethee-token »). */
  headers: Record<string, string>
}

type Handler = (call: Call) => unknown
/**
 * Réponse fixe (objet JSON ou Response) ou fonction qui la calcule, éventuellement plus tard (une promesse : une réponse lente,
 * comme les points d'une carte à plusieurs lieux).
 */
type RouteValue = Handler | object

export const STATUS: PlatformStatus = {
  server: { version: '2.0.0', startedAt: '2026-11-12T10:00:00.000Z', listen: '127.0.0.1:4317', dataDir: 'C:\\projet\\data', phone: { active: false, urls: [], devices: 0 } },
  tui: { linked: true, lastAt: null, actions: 0 },
  ollama: { available: true, version: '0.40.16', latencyMs: 12, error: null, baseUrl: 'http://127.0.0.1:11434' },
  models: {
    installed: [{ name: 'promethee:latest', family: 'qwen3', parameterSize: '8.19B', quantization: 'Q4_K_M', contextLength: 32768, sizeBytes: 5_027_785_798, capabilities: ['completion', 'tools'], modifiedAt: '2026-11-11T22:34:16Z' }],
    loaded: [],
    selected: 'promethee:latest',
  },
  search: { enabled: true, url: 'http://127.0.0.1:8888', available: true, latencyMs: 9, error: null },
  fullCyber: false,
  autoRun: false,
  policyMode: 'stricte',
  engine: { available: true, version: '5.1.26100.9818', codePage: 850, constrained: true, running: 0, timeoutSec: 120, error: null },
  policy: { read: 131, sensitive: 21, destructive: 40, forbidden: 63, custom: 0, targets: 0 },
  stats: {
    days: Array.from({ length: 14 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, executed: 0, failed: 0, refused: 0 })),
    executed: 0,
    refused: 0,
    failed: 0,
    audits: 0,
    aiReplies: 0,
    speeds: [],
    findings: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
  },
  recent: [{ id: 'a1', at: '2026-11-12T10:00:00.000Z', kind: 'system', outcome: 'info', title: 'Serveur Prométhée 2.0.0 démarré' }],
  alerts: [],
  audits: [{ module: 'tls', title: 'TLS / SSL', last: null }],
}

export const SETTINGS: Settings = {
  model: null,
  engine: { timeoutSec: 120, constrainedLanguage: true, confirmRead: true, roots: ['C:\\Users\\essai'] },
  allowlist: { custom: [], unlocked: [] },
  policy: 'stricte',
  ollama: { baseUrl: 'http://127.0.0.1:11434', replyTimeoutSec: 180 },
  search: { enabled: true, url: 'http://127.0.0.1:8888', learn: true },
  fullCyber: false,
  autoRun: false,
}

/** Le savoir local vide (GET /api/savoir), comme au premier lancement. */
export const SAVOIR_VIDE: KnowledgeList = { pages: [], total: 0, chars: 0, bytes: 0 }

export const verdict = (level: Verdict['level'], over: Partial<Verdict> = {}): Verdict => ({
  level,
  reasons: [],
  commands: [{ name: 'Get-Date', resolved: 'Get-Date', kind: 'Cmdlet', source: null, level, note: 'pipeline' }],
  writes: [],
  network: [],
  ...over,
})

export const preview = (command: string, v: Verdict): Preview => ({ ticket: v.level === 'denied' ? null : 'a'.repeat(32), command, cwd: 'C:\\Users\\essai', verdict: v, expiresAt: v.level === 'denied' ? null : Date.now() + 300_000 })

const json = (data: unknown, status = 200): Response => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
export const ndjson = (events: unknown[]): Response => new Response(events.map((e) => JSON.stringify(e)).join('\n') + '\n', { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } })

/**
 * Installe un faux fetch. « routes » associe « MÉTHODE /chemin » à une réponse ou à une fonction. Un chemin qui finit par « * »
 * vaut pour tous ceux qui commencent ainsi (« GET /api/map/tile/* »), quand aucun chemin exact ne répond.
 */
export function fakeApi(routes: Record<string, RouteValue> = {}): { calls: Call[]; set(key: string, value: RouteValue): void } {
  const table: Record<string, RouteValue> = {
    'GET /api/session': { token: 't'.repeat(48), version: '2.0.0', dev: false },
    'GET /api/status': STATUS,
    'GET /api/settings': SETTINGS,
    'GET /api/journal': { entries: [], total: 0 },
    'GET /api/engine/cwd': { cwd: 'C:\\Users\\essai' },
    'GET /api/savoir': SAVOIR_VIDE,
    ...routes,
  }
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'http://127.0.0.1:4317')
      const method = init?.method ?? 'GET'
      const call: Call = { method, path: url.pathname, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined, query: url.search, headers: Object.fromEntries(new Headers(init?.headers).entries()) }
      calls.push(call)
      const cle = `${method} ${url.pathname}`
      const found = table[cle] ?? Object.entries(table).find(([k]) => k.endsWith('*') && cle.startsWith(k.slice(0, -1)))?.[1]
      if (found === undefined) return json({ error: { code: 'not_found', message: `Route de test absente : ${method} ${url.pathname}` } }, 404)
      const value = typeof found === 'function' ? await (found as Handler)(call) : found
      return value instanceof Response ? value : json(value)
    }),
  )
  return { calls, set: (key, value) => void (table[key] = value) }
}

/** Faux fetch qui échoue toujours : le serveur local est arrêté. */
export function offlineApi(): void {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
}

/**
 * Un faux savoir local qui garde son état : la liste (q filtre sur le titre, l'adresse et le texte, comme le serveur), une page et
 * son texte, l'oubli d'une page, l'oubli de tout. total, chars et bytes portent sur tout le savoir, pas sur la liste filtrée.
 */
export function savoirFactice(depart: readonly { page: KnowledgePage; text: string }[]): Record<string, RouteValue> {
  let pages = [...depart]
  const id = (call: Call): string => decodeURIComponent(call.path.slice('/api/savoir/'.length))
  return {
    'GET /api/savoir': (call: Call): KnowledgeList => {
      const q = (new URLSearchParams(call.query).get('q') ?? '').trim().toLowerCase()
      const vues = pages.filter(({ page, text }) => !q || [page.title, page.url, text].some((t) => t.toLowerCase().includes(q)))
      const chars = pages.reduce((n, p) => n + p.page.chars, 0)
      return { pages: vues.map((p) => p.page), total: pages.length, chars, bytes: pages.length === 0 ? 0 : 8192 + chars * 2 }
    },
    'GET /api/savoir/*': (call: Call) => {
      const trouvee = pages.find((p) => p.page.id === id(call))
      return trouvee ?? json({ error: { code: 'not_found', message: 'Page inconnue du savoir.' } }, 404)
    },
    'DELETE /api/savoir/*': (call: Call) => {
      pages = pages.filter((p) => p.page.id !== id(call))
      return { ok: true }
    },
    'DELETE /api/savoir': () => {
      const removed = pages.length
      pages = []
      return { removed }
    },
  }
}
