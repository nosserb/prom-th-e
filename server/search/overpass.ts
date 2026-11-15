/**
 * Overpass : la base d'OpenStreetMap interrogée par catégorie (« tous les hôtels dans les limites de Paris »).
 * Photon trouve un lieu par son nom, Overpass liste les lieux d'un type dans une zone. Service public, gratuit, sans clé.
 * Il reçoit le filtre de la catégorie et la zone, rien de la conversation. https://wiki.openstreetmap.org/wiki/Overpass_API
 */
import type { MapPoint, PlacesResult, ZoneSpec } from '../../shared/types.ts'
import { VERSION } from '../config.ts'
import { AppError } from '../errors.ts'
import { cut } from './searxng.ts'

/**
 * Deux instances publiques, dans l'ordre. Mesuré le 15/11/2026 aux heures chargées : la principale répondait 502 « at
 * capacity » ou en 38 s, celle de VK en 17 s, pour les hôtels de Paris (757 Ko). La seconde part si la première échoue
 * ou n'a pas répondu au bout de HEDGE_MS. La première réponse gagne, l'autre est abandonnée.
 */
export const OVERPASS_URLS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'] as const
/** Points rendus au plus. total dit combien il y en a en tout. */
export const MAX_POINTS = 2000
const TIMEOUT_MS = 45_000
const HEDGE_MS = 8_000
/**
 * Quand toutes les instances refusent (429, 502, 503, 504), on réessaie après 3 s, puis 6 s, 12 s, tant que le tout
 * tient en une minute, comme le demande Overpass. Mesuré le 15/11/2026 : VK répondait 504 en 0,5 s pendant que la
 * principale refusait par moments, et répondait en 33 s à d'autres.
 */
const RETRY_MS = 3_000
const BUDGET_MS = 60_000

/** Attend `ms`, ou rejette dès que `signal` est arrêté. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('Opération interrompue.', 'AbortError'))
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop)
      resolve()
    }, ms)
    const stop = (): void => {
      clearTimeout(timer)
      reject(new DOMException('Opération interrompue.', 'AbortError'))
    }
    signal.addEventListener('abort', stop, { once: true })
  })
}

type Fetch = typeof fetch

const clean = (s: unknown): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '')
const coord = (n: number): string => n.toFixed(7)

/** La requête Overpass : le nombre de lieux nommés de la catégorie dans la zone, puis leurs noms, centres et étiquettes. */
export function overpassQuery(filter: string, zone: ZoneSpec): string {
  let scope = ''
  let clause: string
  if (zone.kind === 'area') {
    scope = `area(${zone.id})->.zone;`
    clause = '(area.zone)'
  } else if (zone.kind === 'bbox') {
    const [south, north, west, east] = zone.bbox
    clause = `(${coord(south)},${coord(west)},${coord(north)},${coord(east)})`
  } else clause = `(around:${Math.round(zone.radius)},${coord(zone.lat)},${coord(zone.lon)})`
  return `[out:json][timeout:20];${scope}nwr${filter}["name"]${clause}->.lieux;.lieux out count;.lieux out tags center ${MAX_POINTS};`
}

/** L'adresse d'après les étiquettes addr:* : « 12 Rue de Tolbiac, 75013 Paris », ou null. */
export function addressOf(tags: Record<string, unknown>): string | null {
  const street = [clean(tags['addr:housenumber']), clean(tags['addr:street'])].filter(Boolean).join(' ')
  const city = [clean(tags['addr:postcode']), clean(tags['addr:city'])].filter(Boolean).join(' ')
  const out = [street, city].filter(Boolean).join(', ')
  return out ? cut(out, 160) : null
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Les lieux d'une réponse Overpass : nommés, avec des coordonnées, dans l'ordre d'Overpass. */
export function toPoints(body: unknown): PlacesResult {
  const elements = Array.isArray((body as { elements?: unknown })?.elements) ? ((body as { elements: unknown[] }).elements as Record<string, unknown>[]) : []
  let total = 0
  const points: MapPoint[] = []
  for (const e of elements) {
    const tags = (e?.tags ?? {}) as Record<string, unknown>
    if (e?.type === 'count') {
      total = Number(tags.total) || 0
      continue
    }
    if (!['node', 'way', 'relation'].includes(String(e?.type)) || typeof e.id !== 'number') continue
    const center = (e.type === 'node' ? e : (e.center ?? {})) as Record<string, unknown>
    const lat = num(center.lat)
    const lon = num(center.lon)
    const name = clean(tags.name)
    if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !name) continue
    points.push({ name: cut(name, 120), lat, lon, address: addressOf(tags), osm: `${String(e.type)}/${e.id}` })
  }
  return { total: Math.max(total, points.length), points }
}

/** Les étiquettes OpenStreetMap utiles à une fiche, prises telles quelles. */
export type OsmTags = Record<string, string>

export interface PlacesBackend {
  many(filter: string, zone: ZoneSpec, signal: AbortSignal): Promise<PlacesResult>
  tags(osm: string, signal: AbortSignal): Promise<OsmTags | null>
}

export class Overpass implements PlacesBackend {
  private readonly fetcher: Fetch
  private readonly urls: readonly string[]
  private readonly hedgeMs: number
  private readonly retryMs: number
  private readonly budgetMs: number

  constructor(fetcher: Fetch = fetch, urls: readonly string[] = OVERPASS_URLS, hedgeMs = HEDGE_MS, retryMs = RETRY_MS, budgetMs = BUDGET_MS) {
    this.fetcher = fetcher
    this.urls = urls
    this.hedgeMs = hedgeMs
    this.retryMs = retryMs
    this.budgetMs = budgetMs
  }

  /** Des tours sur les instances, avec une attente qui double entre deux tours refusés, dans le budget d'une minute. */
  private async run(query: string, signal: AbortSignal): Promise<Record<string, unknown>> {
    const started = Date.now()
    let wait = this.retryMs
    for (;;) {
      try {
        return await this.round(query, signal)
      } catch (err) {
        const busy = err instanceof AppError && err.code === 'map_busy'
        if (signal.aborted || !busy || Date.now() - started + wait > this.budgetMs) throw err
        await sleep(wait, signal)
        wait *= 2
      }
    }
  }

  /** Un tour : les instances l'une après l'autre, ou ensemble passé HEDGE_MS. La première réponse lisible gagne. */
  private round(query: string, signal: AbortSignal): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const controllers: AbortController[] = []
      let next = 0
      let running = 0
      let settled = false
      let lastError: unknown = null
      let timer: ReturnType<typeof setTimeout> | undefined
      const finish = (fn: () => void): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        for (const c of controllers) c.abort()
        signal.removeEventListener('abort', onAbort)
        fn()
      }
      const onAbort = (): void => finish(() => reject(signal.reason instanceof Error ? signal.reason : new DOMException('Opération interrompue.', 'AbortError')))
      const start = (): boolean => {
        const url = this.urls[next++]
        if (url === undefined) return false
        const controller = new AbortController()
        controllers.push(controller)
        running++
        clearTimeout(timer)
        timer = setTimeout(() => {
          if (!settled) start()
        }, this.hedgeMs)
        this.once(url, query, controller.signal).then(
          (body) => finish(() => resolve(body)),
          (err: unknown) => {
            running--
            if (settled) return
            lastError = err
            if (!start() && running === 0) finish(() => reject(lastError))
          },
        )
        return true
      }
      if (signal.aborted) return onAbort()
      signal.addEventListener('abort', onAbort, { once: true })
      start()
    })
  }

  private async once(url: string, query: string, signal: AbortSignal): Promise<Record<string, unknown>> {
    let res: Response
    try {
      res = await this.fetcher(url, {
        method: 'POST',
        body: new URLSearchParams({ data: query }).toString(),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': `Promethee/${VERSION} (console locale, carte des recherches)` },
        signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
      })
    } catch (err) {
      if (signal.aborted) throw err
      if (err instanceof Error && err.name === 'TimeoutError') throw new AppError('map_timeout', 504, `OpenStreetMap (Overpass) n’a pas répondu en ${TIMEOUT_MS / 1000} s.`)
      throw new AppError('map_unreachable', 502, 'OpenStreetMap (Overpass) ne répond pas. Vérifie la connexion à internet.')
    }
    if ([429, 502, 503, 504].includes(res.status)) throw new AppError('map_busy', 503, 'OpenStreetMap (Overpass) est occupé. Réessaie dans une minute.')
    if (!res.ok) throw new AppError('map_error', 502, `OpenStreetMap (Overpass) a répondu ${res.status}.`)
    let body: Record<string, unknown>
    try {
      body = (await res.json()) as Record<string, unknown>
    } catch {
      throw new AppError('map_error', 502, 'OpenStreetMap (Overpass) a renvoyé une réponse illisible.')
    }
    // Overpass répond 200 avec une remarque quand la requête dépasse son temps ou sa mémoire
    if (typeof body.remark === 'string' && /error|timed out/i.test(body.remark)) throw new AppError('map_error', 502, 'OpenStreetMap (Overpass) n’a pas pu finir la recherche. Essaie une zone plus petite.')
    return body
  }

  async many(filter: string, zone: ZoneSpec, signal: AbortSignal): Promise<PlacesResult> {
    const found = toPoints(await this.run(overpassQuery(filter, zone), signal))
    // Une relation sans zone calculée par Overpass (un site, un quartier récent) ne rend rien : sa boîte prend le relais
    if (found.total === 0 && zone.kind === 'area' && zone.bbox) return toPoints(await this.run(overpassQuery(filter, { kind: 'bbox', bbox: zone.bbox }), signal))
    return found
  }

  async tags(osm: string, signal: AbortSignal): Promise<OsmTags | null> {
    const m = /^(node|way|relation)\/(\d{1,12})$/.exec(osm)
    if (!m) return null
    const body = await this.run(`[out:json][timeout:10];${m[1]}(${m[2]});out tags;`, signal)
    const elements = Array.isArray(body.elements) ? (body.elements as Record<string, unknown>[]) : []
    const first = elements.find((e) => e?.type === m[1])
    const tags = first?.tags
    if (!tags || typeof tags !== 'object') return null
    return Object.fromEntries(Object.entries(tags).filter((e): e is [string, string] => typeof e[1] === 'string'))
  }
}
