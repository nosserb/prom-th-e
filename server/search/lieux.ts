/**
 * Les points d'une carte à plusieurs lieux : GET /api/map/places (.equipe/recherche/CONTRAT-LIEUX.md).
 * Le cerveau lance la requête dès qu'il connaît la zone (prefetch), l'interface la lit ensuite : une seule requête Overpass
 * pour les deux. Le résultat est gardé 7 jours sur le disque ({données}/lieux). Plus vieux, il sert encore si Overpass échoue.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { PlacesResult, ZoneSpec } from '../../shared/types.ts'
import { badRequest } from '../errors.ts'
import { AROUND_RADIUS, type Category, categoryByLabel, diagonalKm, MAX_ZONE_KM } from './categories.ts'
import type { PlacesBackend } from './overpass.ts'

const KEEP_MS = 7 * 86_400_000
const MAX_MEMORY = 30

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function parseBox(v: unknown): [number, number, number, number] | null {
  if (!Array.isArray(v) || v.length !== 4 || !v.every(finite)) return null
  const [south, north, west, east] = v as [number, number, number, number]
  if (south < -90 || north > 90 || west < -180 || east > 180 || south > north || west > east) return null
  return [south, north, west, east]
}

/** La demande de l'interface, vérifiée : une catégorie connue (son filtre vient du serveur) et une zone raisonnable. */
export function parsePlacesRequest(category: string | null, where: string | null): { category: Category; where: ZoneSpec } {
  const known = categoryByLabel(category ?? '')
  if (!known) throw badRequest('Catégorie de lieux inconnue.', 'invalid_input')
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(where ?? '') as Record<string, unknown>
  } catch {
    throw badRequest('Zone illisible.', 'invalid_input')
  }
  const tooBig = badRequest(`Zone trop grande : ${MAX_ZONE_KM} km de diagonale au plus.`, 'invalid_input')
  if (raw?.kind === 'area') {
    const bbox = parseBox(raw.bbox)
    if (!Number.isInteger(raw.id) || (raw.id as number) <= 3_600_000_000 || (raw.id as number) >= 3_700_000_000 || !bbox) throw badRequest('Zone invalide.', 'invalid_input')
    if (diagonalKm(bbox) > MAX_ZONE_KM) throw tooBig
    return { category: known, where: { kind: 'area', id: raw.id as number, bbox } }
  }
  if (raw?.kind === 'bbox') {
    const bbox = parseBox(raw.bbox)
    if (!bbox) throw badRequest('Zone invalide.', 'invalid_input')
    if (diagonalKm(bbox) > MAX_ZONE_KM) throw tooBig
    return { category: known, where: { kind: 'bbox', bbox } }
  }
  if (raw?.kind === 'around') {
    const { lat, lon, radius } = raw
    if (!finite(lat) || !finite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !Number.isInteger(radius) || (radius as number) < 100 || (radius as number) > 5 * AROUND_RADIUS)
      throw badRequest('Zone invalide.', 'invalid_input')
    return { category: known, where: { kind: 'around', lat, lon, radius: radius as number } }
  }
  throw badRequest('Zone invalide.', 'invalid_input')
}

export class PlacesService {
  private readonly backend: () => PlacesBackend
  private readonly dir: string | null
  private readonly memory = new Map<string, { at: number; result: PlacesResult }>()
  private readonly pending = new Map<string, Promise<PlacesResult>>()

  constructor(backend: () => PlacesBackend, dir: string | null) {
    this.backend = backend
    this.dir = dir
  }

  private key(category: Category, where: ZoneSpec): string {
    return crypto.createHash('sha256').update(JSON.stringify([category.filter, where])).digest('hex').slice(0, 32)
  }

  private read(key: string): { at: number; result: PlacesResult } | null {
    const inMemory = this.memory.get(key)
    if (inMemory) return inMemory
    if (!this.dir) return null
    try {
      const file = path.join(this.dir, `${key}.json`)
      const at = fs.statSync(file).mtimeMs
      const result = JSON.parse(fs.readFileSync(file, 'utf8')) as PlacesResult
      if (!Array.isArray(result.points) || typeof result.total !== 'number') return null
      return { at, result }
    } catch {
      return null
    }
  }

  private write(key: string, result: PlacesResult): void {
    this.memory.set(key, { at: Date.now(), result })
    while (this.memory.size > MAX_MEMORY) this.memory.delete(this.memory.keys().next().value as string)
    if (!this.dir) return
    try {
      fs.mkdirSync(this.dir, { recursive: true })
      fs.writeFileSync(path.join(this.dir, `${key}.json`), JSON.stringify(result))
    } catch {
      // Un cache qui ne s'écrit pas ne doit pas faire échouer la carte
    }
  }

  /**
   * Les points, depuis le cache s'il a moins de 7 jours, sinon par Overpass. Deux demandes identiques en même temps n'en
   * font qu'une. La requête ne dépend pas de qui l'attend : une page fermée ne l'interrompt pas, et le cache se remplit.
   */
  get(category: Category, where: ZoneSpec): Promise<PlacesResult> {
    const key = this.key(category, where)
    const cached = this.read(key)
    if (cached && Date.now() - cached.at < KEEP_MS) return Promise.resolve(cached.result)
    const inFlight = this.pending.get(key)
    if (inFlight) return inFlight
    const run = this.backend()
      .many(category.filter, where, new AbortController().signal)
      .then((result) => {
        this.write(key, result)
        return result
      })
      .catch((err: unknown) => {
        if (cached) return cached.result
        throw err
      })
      .finally(() => this.pending.delete(key))
    this.pending.set(key, run)
    return run
  }

  /** Lance la requête sans l'attendre : l'interface la retrouvera en vol ou dans le cache. */
  prefetch(category: Category, where: ZoneSpec): void {
    this.get(category, where).catch(() => undefined)
  }
}
