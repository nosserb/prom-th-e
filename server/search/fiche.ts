/**
 * La fiche d'un lieu, ouverte d'un clic sur son point : GET /api/map/card et GET /api/map/image/:id
 * (.equipe/recherche/CONTRAT-LIEUX.md).
 *
 * 1. Les étiquettes OpenStreetMap du lieu (Overpass) : son site, son article Wikipédia ou son élément Wikidata.
 * 2. Un article Wikipédia : son résumé et sa photo.
 * 3. Sinon, ou pour ce qui manque : SearXNG, avec « nom zone ». L'extrait du site du lieu s'il est dans les résultats,
 *    sinon du premier résultat dont le titre porte la majorité des mots du nom. Même règle pour l'image.
 *
 * Les images passent par le serveur, comme les tuiles : la page ne contacte que lui. Il ne télécharge que les adresses
 * qu'il a lui-même choisies (id opaque), en https, sur une liste fermée d'hôtes de vignettes, sans redirection, 2 Mo au
 * plus, et seulement des jpeg, png, webp ou gif.
 */
import crypto from 'node:crypto'
import type { CardSource, PlaceCard, WebSource } from '../../shared/types.ts'
import { VERSION } from '../config.ts'
import { AppError, badRequest, describeError } from '../errors.ts'
import type { OsmTags, PlacesBackend } from './overpass.ts'
import { cut, hasMajority, type ImageHit, placeWords, type SearchBackend } from './searxng.ts'

type Fetch = typeof fetch

const USER_AGENT = `Promethee/${VERSION} (console locale, fiches des lieux)`
const WIKI_TIMEOUT_MS = 8_000
const IMAGE_TIMEOUT_MS = 8_000
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
/** Les hôtes des vignettes : Wikimédia, Bing et Brave (ce que rend SearXNG ici). */
const IMAGE_HOSTS = [/^upload\.wikimedia\.org$/, /^thumb\.wikimedia\.org$/, /^tse?\d{0,2}\.mm\.bing\.net$/, /^th\.bing\.com$/, /^imgs\.search\.brave\.com$/]
const TAGS_TIMEOUT_MS = 6_000
const MAX_CARDS = 300
const MAX_IMAGES = 500
const MAX_IMAGE_BYTES_KEPT = 100

const clean = (s: unknown): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '')

/** Une vignette que le serveur accepte de télécharger. */
export function imageAllowed(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && !u.username && !u.password && u.port === '' && IMAGE_HOSTS.some((h) => h.test(u.hostname))
  } catch {
    return false
  }
}

const DATA_IMAGE = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]{16,700000})$/

/** Le domaine d'une adresse, sans « www. », ou null. */
export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || null
  } catch {
    return null
  }
}

/** Le site d'un lieu d'après OpenStreetMap, s'il est en http(s). */
export function safeWebsite(value: string | null | undefined): string | null {
  const v = clean(value)
  try {
    const u = new URL(v)
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password ? u.toString() : null
  } catch {
    return null
  }
}

const ENGINE_NAMES: Record<string, string> = {
  google: 'Google',
  bing: 'Bing',
  duckduckgo: 'DuckDuckGo',
  brave: 'Brave',
  qwant: 'Qwant',
  startpage: 'Startpage',
  wikipedia: 'Wikipédia',
  wikicommons: 'Wikimedia Commons',
  mojeek: 'Mojeek',
  yahoo: 'Yahoo',
  pinterest: 'Pinterest',
}

/** Le moteur qui a donné le résultat, lisible : « bing images » donne « Bing », « google cse » donne « Google ». */
export function engineName(engines: readonly string[]): string | null {
  const first = engines[0]
  if (!first) return null
  return ENGINE_NAMES[first.toLowerCase().split(/[\s.]/)[0] ?? ''] ?? first
}

/**
 * Le titre porte le nom du lieu : tous ses mots significatifs, ou tous sauf un au-delà de trois. Plus strict que la
 * majorité des lieux de carte (essai réel : « Pharmacie Saint-Jean, Lyon » prenait une herboristerie Saint-Jean).
 */
export function namesPlace(name: string, text: string): boolean {
  const words = placeWords(name)
  if (words.length === 0) return false
  const own = new Set(placeWords(text))
  const found = words.filter((w) => own.has(w)).length
  return found >= (words.length <= 3 ? words.length : words.length - 1)
}

/** L'extrait qui décrit le lieu : celui de son site s'il est dans les résultats, sinon le premier dont le titre porte son nom. */
export function pickDescription(sources: readonly WebSource[], name: string, website: string | null): { text: string; source: CardSource } | null {
  const site = website ? hostOf(website) : null
  const usable = sources.filter((s) => s.snippet)
  const hit = (site ? usable.find((s) => hostOf(s.url) === site) : undefined) ?? usable.find((s) => namesPlace(name, s.title))
  if (!hit) return null
  return { text: hit.snippet, source: { label: hostOf(hit.url) ?? hit.url, url: hit.url, via: engineName(hit.engines) } }
}

/**
 * L'image du lieu, parmi les vignettes que le serveur sait télécharger : d'abord celle d'un site de confiance (le site du
 * lieu, celui de l'extrait), sinon la première dont le titre porte le nom et, s'il y a une zone, la ville (essai réel : une
 * « Pharmacie Saint-Jean » d'Orléans pour celle de Lyon).
 */
export function pickImage(hits: readonly ImageHit[], name: string, zone: string, trusted: readonly (string | null)[]): { url: string; source: CardSource } | null {
  const hosts = new Set(trusted.filter((h): h is string => Boolean(h)))
  const zoneWords = placeWords(zone)
  const usable = hits.filter((h) => imageAllowed(h.thumbnail) || DATA_IMAGE.test(h.thumbnail))
  const hit =
    usable.find((h) => hosts.has(hostOf(h.url) ?? '')) ??
    usable.find((h) => namesPlace(name, h.title) && (zoneWords.length === 0 || hasMajority(zoneWords, `${h.title} ${h.url.replace(/[^a-z0-9]+/gi, ' ')}`)))
  if (!hit) return null
  return { url: hit.thumbnail, source: { label: hostOf(hit.url) ?? hit.url, url: hit.url, via: engineName(hit.engines) } }
}

/** Un résultat web qui est l'article Wikipédia du lieu : sa langue et son titre, pour lire son résumé. */
export function wikipediaArticle(sources: readonly WebSource[], name: string): { lang: string; title: string } | null {
  for (const s of sources) {
    const m = /^https:\/\/(fr|en)\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)$/.exec(s.url)
    if (!m?.[1] || !m[2]) continue
    let title: string
    try {
      title = decodeURIComponent(m[2]).replace(/_/g, ' ')
    } catch {
      continue
    }
    if (namesPlace(name, title)) return { lang: m[1], title }
  }
  return null
}

interface WikiSummary {
  extract: string
  url: string
  thumbnail: string | null
}

export interface CardRequest {
  name: string
  zone: string
  osm: string | null
}

/** Les paramètres de GET /api/map/card, vérifiés. */
export function parseCardRequest(params: URLSearchParams): CardRequest {
  const name = clean(params.get('name'))
  const zone = clean(params.get('zone'))
  const osm = clean(params.get('osm')) || null
  if (!name || name.length > 160) throw badRequest('Nom de lieu manquant ou trop long (160 caractères au plus).', 'invalid_input')
  if (zone.length > 120) throw badRequest('Zone trop longue (120 caractères au plus).', 'invalid_input')
  if (osm !== null && !/^(node|way|relation)\/\d{1,12}$/.test(osm)) throw badRequest('Objet OpenStreetMap invalide.', 'invalid_input')
  return { name, zone, osm }
}

interface StoredImage {
  url: string
  bytes?: Buffer
  type?: string
}

export interface FichesDeps {
  search: () => SearchBackend
  places: () => PlacesBackend
  /** Wikipédia, Wikidata et les vignettes. */
  fetcher: Fetch
  /** Appelé après chaque fiche cherchée (pas celles servies par le cache) : le journal. */
  onLookup?: (request: CardRequest, card: PlaceCard) => void
  /** Attente maximale des étiquettes OpenStreetMap (6 s par défaut). */
  tagsTimeoutMs?: number
}

export class Fiches {
  private readonly deps: FichesDeps
  private readonly cards = new Map<string, PlaceCard>()
  private readonly images = new Map<string, StoredImage>()
  private readonly kept: string[] = []

  constructor(deps: FichesDeps) {
    this.deps = deps
  }

  private async json(url: string, signal: AbortSignal): Promise<Record<string, unknown> | null> {
    const res = await this.deps.fetcher(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.any([signal, AbortSignal.timeout(WIKI_TIMEOUT_MS)]) })
    if (res.status === 404) return null
    if (!res.ok) throw new AppError('wiki_error', 502, `Wikipédia a répondu ${res.status}.`)
    return (await res.json()) as Record<string, unknown>
  }

  private async summary(lang: string, title: string, signal: AbortSignal): Promise<WikiSummary | null> {
    const body = await this.json(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, signal)
    if (!body || body.type === 'disambiguation') return null
    const extract = clean(body.extract)
    const page = clean((body.content_urls as { desktop?: { page?: unknown } } | undefined)?.desktop?.page)
    const url = page.startsWith(`https://${lang}.wikipedia.org/`) ? page : `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`
    const thumbnail = clean((body.thumbnail as { source?: unknown } | undefined)?.source) || null
    return extract ? { extract, url, thumbnail } : null
  }

  /** L'article du lieu : l'étiquette wikipedia en français, sinon l'article français ou anglais de son élément Wikidata. */
  private async wiki(tags: OsmTags, signal: AbortSignal): Promise<WikiSummary | null> {
    const tagged = /^([a-z]{2,3}):(.{1,250})$/.exec(tags.wikipedia ?? '')
    if (tagged?.[1] === 'fr' && tagged[2]) return this.summary('fr', tagged[2], signal)
    const qid = tags.wikidata ?? ''
    if (/^Q\d{1,12}$/.test(qid)) {
      const body = await this.json(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=sitelinks&sitefilter=frwiki%7Cenwiki&format=json`, signal)
      const links = ((body?.entities as Record<string, { sitelinks?: Record<string, { title?: string }> }> | undefined)?.[qid]?.sitelinks ?? {}) as Record<string, { title?: string }>
      const fr = clean(links.frwiki?.title)
      const en = clean(links.enwiki?.title)
      if (fr) return this.summary('fr', fr, signal)
      if (en) return this.summary('en', en, signal)
    }
    if (tagged?.[1] && tagged[2]) return this.summary(tagged[1], tagged[2], signal)
    return null
  }

  /** Retient une adresse d'image choisie par le serveur et rend son id. Une image data: est décodée tout de suite. */
  private register(url: string): string {
    const id = crypto.createHash('sha256').update(url).digest('hex').slice(0, 24)
    if (!this.images.has(id)) {
      const data = DATA_IMAGE.exec(url)
      this.images.set(id, data?.[1] && data[2] ? { url: '', type: data[1], bytes: Buffer.from(data[2], 'base64') } : { url })
      while (this.images.size > MAX_IMAGES) this.images.delete(this.images.keys().next().value as string)
    }
    return id
  }

  async card(request: CardRequest, signal: AbortSignal): Promise<PlaceCard> {
    const key = JSON.stringify([request.osm, request.name, request.zone])
    const cached = this.cards.get(key)
    if (cached) return cached

    // Les étiquettes sont un plus : sans Overpass, ou s'il tarde (essai réel : 40 s pour la Tour Eiffel un jour chargé),
    // la fiche se cherche par le nom
    let tags: OsmTags | null = null
    if (request.osm) {
      try {
        tags = await this.deps.places().tags(request.osm, AbortSignal.any([signal, AbortSignal.timeout(this.deps.tagsTimeoutMs ?? TAGS_TIMEOUT_MS)]))
      } catch (err) {
        if (signal.aborted) throw err
      }
    }
    const website = safeWebsite(tags?.website ?? tags?.['contact:website'])
    let description: string | null = null
    let descriptionSource: CardSource | null = null
    let image: PlaceCard['image'] = null
    let note: string | null = null

    let wiki: WikiSummary | null = null
    try {
      wiki = tags ? await this.wiki(tags, signal) : null
    } catch (err) {
      if (signal.aborted) throw err
    }
    const useWiki = (found: WikiSummary): void => {
      description = cut(found.extract, 600)
      descriptionSource = { label: 'Wikipédia', url: found.url, via: null }
      if (!image && found.thumbnail && imageAllowed(found.thumbnail)) image = { id: this.register(found.thumbnail), source: { label: 'Wikipédia', url: found.url, via: null } }
    }
    if (wiki) useWiki(wiki)

    if (!description || !image) {
      const query = `${request.name} ${request.zone}`.trim()
      const backend = this.deps.search()
      const [web, images] = await Promise.allSettled([description ? Promise.resolve([]) : backend.web(query, signal), image ? Promise.resolve([]) : backend.images(query, signal)])
      if (signal.aborted) throw new DOMException('Opération interrompue.', 'AbortError')
      if (!description && web.status === 'fulfilled') {
        // L'article Wikipédia du lieu parmi les résultats : son résumé et sa photo valent mieux qu'un extrait
        const article = wikipediaArticle(web.value, request.name)
        let fromWiki: WikiSummary | null = null
        try {
          fromWiki = article ? await this.summary(article.lang, article.title, signal) : null
        } catch (err) {
          if (signal.aborted) throw err
        }
        const found = fromWiki ? null : pickDescription(web.value, request.name, website)
        if (fromWiki) useWiki(fromWiki)
        else if (found) {
          description = cut(found.text, 600)
          descriptionSource = found.source
        }
      }
      if (!image && images.status === 'fulfilled') {
        const trusted = [website ? hostOf(website) : null, descriptionSource ? hostOf((descriptionSource as CardSource).url) : null]
        const found = pickImage(images.value, request.name, request.zone, trusted)
        if (found) image = { id: this.register(found.url), source: found.source }
      }
      const failed = [web, images].find((r): r is PromiseRejectedResult => r.status === 'rejected')
      if (failed) note = describeError(failed.reason).message
    }

    const card: PlaceCard = { name: request.name, description, descriptionSource, image, website, note }
    if (!note) {
      this.cards.set(key, card)
      while (this.cards.size > MAX_CARDS) this.cards.delete(this.cards.keys().next().value as string)
    }
    this.deps.onLookup?.(request, card)
    return card
  }

  /** L'image d'une fiche, téléchargée une fois puis gardée en mémoire (les 100 dernières). */
  async image(id: string, signal: AbortSignal): Promise<{ bytes: Buffer; type: string }> {
    const stored = /^[a-f0-9]{24}$/.test(id) ? this.images.get(id) : undefined
    if (!stored) throw new AppError('image_unknown', 404, 'Image inconnue. Rouvre la fiche du lieu.')
    if (stored.bytes && stored.type) return { bytes: stored.bytes, type: stored.type }
    if (!imageAllowed(stored.url)) throw new AppError('image_unknown', 404, 'Image inconnue. Rouvre la fiche du lieu.')
    let res: Response
    try {
      res = await this.deps.fetcher(stored.url, { headers: { 'User-Agent': USER_AGENT, Accept: 'image/*' }, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(IMAGE_TIMEOUT_MS)]) })
    } catch (err) {
      if (signal.aborted) throw err
      throw new AppError('image_unreachable', 502, 'L’image n’a pas pu être téléchargée.')
    }
    const type = (res.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
    const length = Number(res.headers.get('content-length') ?? 0)
    if (!res.ok) throw new AppError('image_unreachable', 502, `L’image n’a pas pu être téléchargée (${res.status}).`)
    if (!IMAGE_TYPES.has(type) || length > MAX_IMAGE_BYTES) throw new AppError('image_unreachable', 502, 'Le fichier reçu n’est pas une image utilisable.')
    const bytes = Buffer.from(await res.arrayBuffer())
    if (bytes.length > MAX_IMAGE_BYTES || bytes.length === 0) throw new AppError('image_unreachable', 502, 'Le fichier reçu n’est pas une image utilisable.')
    stored.bytes = bytes
    stored.type = type
    this.kept.push(id)
    while (this.kept.length > MAX_IMAGE_BYTES_KEPT) {
      const old = this.images.get(this.kept.shift() as string)
      if (old?.url) {
        delete old.bytes
        delete old.type
      }
    }
    return { bytes, type }
  }
}
