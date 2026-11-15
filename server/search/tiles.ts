/**
 * Tuiles de carte d'OpenStreetMap, servies par le serveur local.
 *
 * La CSP de la console n'autorise que ses propres images : le serveur va chercher la tuile, la garde sept jours
 * sur le disque et la renvoie. Règles d'usage d'OSM respectées : User-Agent qui nomme l'application, deux
 * connexions au plus, cache local. https://operations.osmfoundation.org/policies/tiles/
 */
import fs from 'node:fs'
import path from 'node:path'
import { VERSION } from '../config.ts'
import { AppError, badRequest } from '../errors.ts'

export const TILE_URL = 'https://tile.openstreetmap.org'
export const MAX_ZOOM = 19
const KEEP_MS = 7 * 86_400_000
const MAX_PARALLEL = 2
const MAX_TILE_BYTES = 512 * 1024

type Fetch = typeof fetch

/** z, x, y entiers et dans la grille du niveau de zoom. */
export function parseTile(z: string, x: string, y: string): { z: number; x: number; y: number } {
  const ok = (s: string): boolean => /^\d{1,7}$/.test(s)
  if (!ok(z) || !ok(x) || !ok(y.replace(/\.png$/, ''))) throw badRequest('Tuile invalide.')
  const t = { z: Number(z), x: Number(x), y: Number(y.replace(/\.png$/, '')) }
  const size = 2 ** t.z
  if (t.z > MAX_ZOOM || t.x >= size || t.y >= size) throw badRequest('Tuile hors de la carte.')
  return t
}

export class TileCache {
  private readonly dir: string | null
  private readonly fetcher: Fetch
  private readonly memory = new Map<string, Buffer>()
  private readonly pending = new Map<string, Promise<Buffer>>()
  private active = 0
  private readonly queue: (() => void)[] = []

  /** dir null : cache en mémoire seulement (tests). */
  constructor(dir: string | null, fetcher: Fetch = fetch) {
    this.dir = dir
    this.fetcher = fetcher
  }

  private file(z: number, x: number, y: number): string | null {
    return this.dir ? path.join(this.dir, String(z), String(x), `${y}.png`) : null
  }

  private cached(key: string, file: string | null, fresh: boolean): Buffer | null {
    if (!file) return this.memory.get(key) ?? null
    const stat = fs.statSync(file, { throwIfNoEntry: false })
    if (!stat || (fresh && Date.now() - stat.mtimeMs > KEEP_MS)) return null
    return fs.readFileSync(file)
  }

  private async slot<T>(work: () => Promise<T>): Promise<T> {
    if (this.active >= MAX_PARALLEL) await new Promise<void>((resolve) => this.queue.push(resolve))
    this.active++
    try {
      return await work()
    } finally {
      this.active--
      this.queue.shift()?.()
    }
  }

  async get(z: number, x: number, y: number): Promise<Buffer> {
    const key = `${z}/${x}/${y}`
    const file = this.file(z, x, y)
    const fresh = this.cached(key, file, true)
    if (fresh) return fresh
    const running = this.pending.get(key)
    if (running) return running
    const work = this.slot(() => this.download(key, file)).finally(() => this.pending.delete(key))
    this.pending.set(key, work)
    return work
  }

  private async download(key: string, file: string | null): Promise<Buffer> {
    let body: Buffer
    try {
      const res = await this.fetcher(`${TILE_URL}/${key}.png`, { headers: { 'User-Agent': `Promethee/${VERSION} (console locale, carte des recherches)` }, signal: AbortSignal.timeout(10_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      body = Buffer.from(await res.arrayBuffer())
      if (body.length === 0 || body.length > MAX_TILE_BYTES) throw new Error('taille inattendue')
    } catch {
      // Hors ligne : une tuile ancienne vaut mieux qu'un trou dans la carte
      const stale = this.cached(key, file, false)
      if (stale) return stale
      throw new AppError('tile_unreachable', 502, 'Impossible de charger la carte depuis OpenStreetMap.')
    }
    if (file) {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const tmp = `${file}.${process.pid}.tmp`
      fs.writeFileSync(tmp, body)
      fs.renameSync(tmp, file)
    } else this.memory.set(key, body)
    return body
  }
}
