/**
 * Carte à plusieurs lieux et fiches (.equipe/recherche/CONTRAT-LIEUX.md) : repérage des demandes, zones, Overpass,
 * cache des points, fiches Wikipédia ou SearXNG, images, et le tour de conversation de bout en bout.
 * Rien ne sort sur le réseau : SearXNG, Overpass, Wikipédia et les vignettes sont remplacés par des faux.
 */
import fs from 'node:fs'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, type App } from '../../server/app.ts'
import { loadConfig } from '../../server/config.ts'
import { AppError } from '../../server/errors.ts'
import { anchorAccepted, anchorCandidates, categoryByLabel, detectMany, diagonalKm, zoneOf } from '../../server/search/categories.ts'
import { Fiches, engineName, imageAllowed, parseCardRequest } from '../../server/search/fiche.ts'
import { PlacesService, parsePlacesRequest } from '../../server/search/lieux.ts'
import { Overpass, overpassQuery, type PlacesBackend, toPoints } from '../../server/search/overpass.ts'
import type { BrainEvent, Conversation, JournalEntry, Place, PlaceCard, PlacesResult, ZoneSpec } from '../../shared/types.ts'
import { FakePlaces, FakeProvider, FakeRunner, FakeSearch, FixtureAnalyzer, PROBE } from './helpers.ts'

const TOKEN = 'e'.repeat(48)
const windows = process.platform === 'win32'

const lieu = (over: Partial<Place>): Place => ({ name: 'Lieu', address: null, lat: 48.85, lon: 2.35, bbox: null, osmUrl: 'https://www.openstreetmap.org/', osm: null, city: null, ...over })
const PARIS = lieu({ name: 'Paris', lat: 48.8588897, lon: 2.320041, bbox: [48.8155755, 48.902156, 2.224122, 2.4697602], osm: 'relation/71525' })
const CATHEDRALE = lieu({ name: 'Vieux Lyon - Cathédrale Saint-Jean', lat: 45.7601, lon: 4.8272, osm: 'node/123' })
const FRANCE = lieu({ name: 'France', bbox: [41.3, 51.1, -5.2, 9.6], osm: 'relation/2202162' })
const HOTELS = categoryByLabel('hôtels')

const POINTS: PlacesResult = {
  total: 1762,
  points: [
    { name: 'Hôtel Tolbiac', lat: 48.8265, lon: 2.3571, address: '122 Rue de Tolbiac, 75013 Paris', osm: 'node/1' },
    { name: 'Hôtel Lutetia', lat: 48.8509, lon: 2.3271, address: null, osm: 'way/2' },
  ],
}

type Call = { url: string; init: RequestInit | undefined }
/** Faux fetch : note les appels et rend la réponse prévue. */
function fakeFetch(reply: (url: string, init?: RequestInit) => Response | Promise<Response>): typeof fetch & { calls: Call[] } {
  const calls: Call[] = []
  const f = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    return Promise.resolve(reply(url, init))
  }) as typeof fetch & { calls: Call[] }
  f.calls = calls
  return f
}
const jsonResponse = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const never = (init?: RequestInit): Promise<Response> =>
  new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('abandon', 'AbortError')), { once: true }))

describe('demandes de plusieurs lieux', () => {
  const cas: [string, string, string | null][] = [
    ['montre-moi tous les hôtels de Paris', 'hôtels Paris', 'hôtels'],
    ["montre-moi où est la gare d'Amiens", "gare d'Amiens", null],
    ['trouve une pharmacie près de la cathédrale de Lyon', 'pharmacie cathédrale Lyon', 'pharmacies'],
    ['quels sont les meilleurs restaurants de Lyon ?', 'meilleurs restaurants Lyon', 'restaurants'],
    ["où est l'hôtel Lutetia ?", 'hôtel Lutetia Paris', null],
    ['hôtel Lutetia', 'hôtel Lutetia', null],
    ['et à Lyon ?', 'hôtels Lyon', 'hôtels'],
    ['et à Lyon ?', 'gare Lyon', null],
    ['comment inventorier le parc informatique ?', 'inventaire parc informatique', null],
    ['comment gérer un parc de machines Windows ?', 'gestion parc machines Windows', null],
    ['quelle est la dernière version de PowerShell 7 ?', 'dernière version PowerShell 7', null],
    ['les stations-service à Amiens', 'stations-service Amiens', 'stations-service'],
    ['où sont les distributeurs de billets à Amiens ?', 'distributeurs billets Amiens', 'distributeurs de billets'],
    ["donne-moi l'adresse de la mairie d'Amiens", 'adresse mairie Amiens', null],
    ['un bon resto pas cher à Amiens', 'restaurant pas cher Amiens', 'restaurants'],
  ]
  it.each(cas)('« %s » (requête « %s ») : %s', (text, query, label) => {
    expect(detectMany(text, query)?.label ?? null).toBe(label)
  })

  it('cherche la zone par la requête sans la catégorie, le lieu, puis les noms propres', () => {
    const k = (label: string) => categoryByLabel(label) ?? expect.unreachable()
    expect(anchorCandidates('hôtels Paris', 'Paris', k('hôtels'))).toEqual(['Paris'])
    expect(anchorCandidates('pharmacie cathédrale Lyon', 'Cathédrale Saint-Jean de Lyon, Lyon', k('pharmacies'))).toEqual(['cathédrale Lyon', 'Cathédrale Saint-Jean de Lyon, Lyon', 'Lyon'])
    expect(anchorCandidates('meilleurs restaurants Lyon', null, k('restaurants'))).toEqual(['Lyon'])
    expect(anchorCandidates('stations-service Amiens', null, k('stations-service'))).toEqual(['Amiens'])
    // Mots de liaison retirés aux bords, gardés au milieu
    expect(anchorCandidates('hôtels près de la Tour Eiffel', 'Tour Eiffel, Paris', k('hôtels'))).toEqual(['Tour Eiffel', 'Tour Eiffel, Paris'])
    expect(anchorCandidates('distributeur de billets Amiens', 'Amiens', k('distributeurs de billets'))).toEqual(['Amiens'])
    expect(anchorCandidates('pharmacie Saint-Jean de Lyon', null, k('pharmacies'))).toEqual(['Saint-Jean de Lyon', 'Saint-Jean Lyon'])
    // Le modèle écrit parfois la ville sans majuscule (mesure-plusieurs.ts : « musées de paris »)
    expect(anchorCandidates('musées de paris', null, k('musées'))).toEqual(['paris'])
    expect(anchorCandidates('meilleures écoles cybersécurité', null, k('écoles'))).toEqual(['cybersécurité'])
  })

  it('n’accepte une zone sans majuscule que si Photon y trouve une ville ou un quartier', () => {
    expect(anchorAccepted('paris', PARIS)).toBe(true)
    expect(anchorAccepted('cybersécurité', lieu({ name: 'Campus cybersécurité', osm: 'node/5' }))).toBe(false)
    expect(anchorAccepted('Tour Eiffel', lieu({ name: 'Tour Eiffel', osm: 'way/5013364' }))).toBe(true)
  })

  it('choisit la zone : une ville dans ses limites, un point dans un rayon, rien pour un pays', () => {
    expect(zoneOf(PARIS)).toEqual({ kind: 'area', id: 3_600_071_525, bbox: PARIS.bbox })
    expect(zoneOf(CATHEDRALE)).toEqual({ kind: 'around', lat: 45.7601, lon: 4.8272, radius: 1000 })
    // Un jardin (relation de 400 m) se traite comme un point, un grand bois (chemin de 6 km) par sa boîte
    expect(zoneOf(lieu({ bbox: [48.846, 48.849, 2.336, 2.34], osm: 'relation/9' }))).toMatchObject({ kind: 'around' })
    expect(zoneOf(lieu({ bbox: [48.83, 48.88, 2.24, 2.28], osm: 'way/9' }))).toEqual({ kind: 'bbox', bbox: [48.83, 48.88, 2.24, 2.28] })
    expect(zoneOf(FRANCE)).toBeNull()
    expect(diagonalKm(PARIS.bbox as [number, number, number, number])).toBeGreaterThan(15)
  })
})

describe('Overpass', () => {
  it('écrit la requête selon la zone : aire, boîte (sud, ouest, nord, est) ou rayon', () => {
    expect(overpassQuery('["tourism"="hotel"]', { kind: 'area', id: 3_600_071_525, bbox: null })).toBe(
      '[out:json][timeout:20];area(3600071525)->.zone;nwr["tourism"="hotel"]["name"](area.zone)->.lieux;.lieux out count;.lieux out tags center 2000;',
    )
    expect(overpassQuery('["shop"="bakery"]', { kind: 'bbox', bbox: [48.8, 48.9, 2.2, 2.4] })).toContain('nwr["shop"="bakery"]["name"](48.8000000,2.2000000,48.9000000,2.4000000)')
    expect(overpassQuery('["amenity"="pharmacy"]', { kind: 'around', lat: 45.7601, lon: 4.8272, radius: 1000 })).toContain('(around:1000,45.7601000,4.8272000)')
  })

  it('garde les lieux nommés avec un centre, et le total compté par Overpass', () => {
    const body = {
      elements: [
        { type: 'count', id: 0, tags: { total: '1762' } },
        { type: 'node', id: 1, lat: 48.8265, lon: 2.3571, tags: { name: 'Hôtel Tolbiac', 'addr:housenumber': '122', 'addr:street': 'Rue de Tolbiac', 'addr:postcode': '75013', 'addr:city': 'Paris' } },
        { type: 'way', id: 2, center: { lat: 48.8509, lon: 2.3271 }, tags: { name: 'Hôtel Lutetia', wikidata: 'Q1' } },
        { type: 'node', id: 3, lat: 48.86, lon: 2.34, tags: { tourism: 'hotel' } },
        { type: 'relation', id: 4, tags: { name: 'Sans centre' } },
      ],
    }
    expect(toPoints(body)).toEqual(POINTS)
    expect(toPoints({})).toEqual({ total: 0, points: [] })
  })

  it('passe à la seconde instance si la première est saturée, avec le User-Agent et la requête en POST', async () => {
    const fetcher = fakeFetch((url) => (url.startsWith('https://a.test') ? new Response('at capacity', { status: 502 }) : jsonResponse({ elements: [{ type: 'count', id: 0, tags: { total: '0' } }] })))
    const overpass = new Overpass(fetcher, ['https://a.test/api', 'https://b.test/api'], 50)
    await expect(overpass.many('["tourism"="hotel"]', { kind: 'around', lat: 1, lon: 2, radius: 1000 }, new AbortController().signal)).resolves.toEqual({ total: 0, points: [] })
    expect(fetcher.calls.map((c) => c.url)).toEqual(['https://a.test/api', 'https://b.test/api'])
    const init = fetcher.calls[0]?.init
    expect(init?.method).toBe('POST')
    expect(String(init?.body)).toMatch(/^data=%5Bout%3Ajson%5D/)
    expect((init?.headers as Record<string, string>)['User-Agent']).toMatch(/^Promethee\/[\d.]+ \(console locale, carte des recherches\)$/)
  })

  it('lance la seconde instance quand la première tarde, prend la première réponse et abandonne l’autre', async () => {
    const fetcher = fakeFetch((url, init) => (url.startsWith('https://a.test') ? never(init) : jsonResponse({ elements: [{ type: 'count', id: 0, tags: { total: '5' } }] })))
    const overpass = new Overpass(fetcher, ['https://a.test/api', 'https://b.test/api'], 20)
    await expect(overpass.many('["tourism"="hotel"]', { kind: 'bbox', bbox: [1, 2, 3, 4] }, new AbortController().signal)).resolves.toEqual({ total: 5, points: [] })
    expect(fetcher.calls[0]?.init?.signal?.aborted).toBe(true)
  })

  it('rend l’erreur de la dernière instance, signale une requête trop lourde, et s’arrête quand on l’arrête', async () => {
    // Toujours refusé : deux tours (attente de 10 ms puis 20 ms, budget de 25 ms), puis l'erreur
    const refusals = fakeFetch(() => new Response('', { status: 429 }))
    const busy = new Overpass(refusals, ['https://a.test/api', 'https://b.test/api'], 50, 10, 25)
    await expect(busy.many('[x]', { kind: 'around', lat: 1, lon: 2, radius: 1000 }, new AbortController().signal)).rejects.toMatchObject({ code: 'map_busy', status: 503 })
    expect(refusals.calls).toHaveLength(4)
    const heavy = new Overpass(fakeFetch(() => jsonResponse({ remark: 'runtime error: Query timed out in "query" at line 1', elements: [] })), ['https://a.test/api'], 50)
    await expect(heavy.many('[x]', { kind: 'around', lat: 1, lon: 2, radius: 1000 }, new AbortController().signal)).rejects.toMatchObject({ code: 'map_error' })
    const stopped = new AbortController()
    const slow = new Overpass(fakeFetch((_, init) => never(init)), ['https://a.test/api'], 50)
    const pending = slow.many('[x]', { kind: 'around', lat: 1, lon: 2, radius: 1000 }, stopped.signal)
    stopped.abort()
    await expect(pending).rejects.toThrow()
  })

  it('réessaie après un refus de toutes les instances, puis réussit', async () => {
    let n = 0
    const fetcher = fakeFetch(() => (++n <= 2 ? new Response('at capacity', { status: 502 }) : jsonResponse({ elements: [{ type: 'count', id: 0, tags: { total: '3' } }] })))
    const overpass = new Overpass(fetcher, ['https://a.test/api', 'https://b.test/api'], 50, 5, 1000)
    await expect(overpass.many('[x]', { kind: 'around', lat: 1, lon: 2, radius: 1000 }, new AbortController().signal)).resolves.toEqual({ total: 3, points: [] })
    expect(fetcher.calls.map((c) => c.url)).toEqual(['https://a.test/api', 'https://b.test/api', 'https://a.test/api'])
  })

  it('reprend une ville sans aire calculée par sa boîte, et lit les étiquettes d’un objet', async () => {
    const fetcher = fakeFetch((_, init) =>
      String(init?.body).includes('area') ? jsonResponse({ elements: [{ type: 'count', id: 0, tags: { total: '0' } }] }) : jsonResponse({ elements: [{ type: 'count', id: 0, tags: { total: '1' } }, { type: 'node', id: 7, lat: 1, lon: 2, tags: { name: 'Hôtel', website: 'https://h.test/' } }] }),
    )
    const overpass = new Overpass(fetcher, ['https://a.test/api'], 50)
    const signal = new AbortController().signal
    expect((await overpass.many('[x]', { kind: 'area', id: 3_600_000_009, bbox: [1, 2, 3, 4] }, signal)).total).toBe(1)
    expect(fetcher.calls).toHaveLength(2)
    expect(await overpass.tags('node/7', signal)).toEqual({ name: 'Hôtel', website: 'https://h.test/' })
    expect(await overpass.tags('page/7', signal)).toBeNull()
  })
})

describe('points d’une carte : demande et cache', () => {
  it('n’accepte qu’une catégorie connue et une zone raisonnable', () => {
    const where = (w: unknown): string => JSON.stringify(w)
    expect(parsePlacesRequest('hôtels', where({ kind: 'area', id: 3_600_071_525, bbox: PARIS.bbox })).where).toEqual({ kind: 'area', id: 3_600_071_525, bbox: PARIS.bbox })
    expect(() => parsePlacesRequest('["amenity"]', where({ kind: 'around', lat: 1, lon: 2, radius: 1000 }))).toThrow(/Catégorie/)
    expect(() => parsePlacesRequest('hôtels', '{')).toThrow(/illisible/)
    expect(() => parsePlacesRequest('hôtels', where({ kind: 'area', id: 3_600_071_525, bbox: null }))).toThrow(/invalide/)
    expect(() => parsePlacesRequest('hôtels', where({ kind: 'bbox', bbox: FRANCE.bbox }))).toThrow(/trop grande/)
    expect(() => parsePlacesRequest('hôtels', where({ kind: 'around', lat: 1, lon: 2, radius: 50_000 }))).toThrow(/invalide/)
    try {
      parsePlacesRequest('hôtels', where({ kind: 'nulle part' }))
    } catch (err) {
      expect(err).toMatchObject({ code: 'invalid_input', status: 400 })
    }
  })

  it('ne demande qu’une fois, garde le résultat sur le disque, et sert un vieux résultat si Overpass échoue', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promethee-lieux-'))
    try {
      const fake = new FakePlaces()
      fake.result = POINTS
      const where: ZoneSpec = { kind: 'around', lat: 45.76, lon: 4.83, radius: 1000 }
      const hotels = HOTELS ?? expect.unreachable()
      const service = new PlacesService(() => fake, dir)
      service.prefetch(hotels, where)
      expect(await Promise.all([service.get(hotels, where), service.get(hotels, where)])).toEqual([POINTS, POINTS])
      expect(fake.calls).toHaveLength(1)

      const files = fs.readdirSync(dir)
      expect(files).toHaveLength(1)
      const again = new PlacesService(() => fake, dir)
      expect(await again.get(hotels, where)).toEqual(POINTS)
      expect(fake.calls).toHaveLength(1)

      // Huit jours plus tard, Overpass échoue : le vieux résultat sert encore
      const old = new Date(Date.now() - 8 * 86_400_000)
      fs.utimesSync(path.join(dir, files[0] as string), old, old)
      fake.fail = new AppError('map_busy', 503, 'occupé')
      expect(await new PlacesService(() => fake, dir).get(hotels, where)).toEqual(POINTS)
      await expect(new PlacesService(() => fake, null).get(hotels, where)).rejects.toMatchObject({ code: 'map_busy' })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('fiches des lieux', () => {
  const SUMMARY = {
    type: 'standard',
    extract: 'Le Lutetia est un hôtel de luxe du 6e arrondissement de Paris.',
    thumbnail: { source: 'https://upload.wikimedia.org/thumb/330px-Lutetia.jpg' },
    content_urls: { desktop: { page: 'https://fr.wikipedia.org/wiki/H%C3%B4tel_Lutetia' } },
  }
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
  const wiki = () =>
    fakeFetch((url) => {
      if (url === 'https://fr.wikipedia.org/api/rest_v1/page/summary/H%C3%B4tel_Lutetia') return jsonResponse(SUMMARY)
      if (url.startsWith('https://www.wikidata.org/w/api.php?action=wbgetentities&ids=Q1&')) return jsonResponse({ entities: { Q1: { sitelinks: { frwiki: { title: 'Hôtel Lutetia' } } } } })
      if (url === 'https://upload.wikimedia.org/thumb/330px-Lutetia.jpg' || url.startsWith('https://ts4.mm.bing.net/')) return new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } })
      if (url === 'https://ts1.mm.bing.net/th?id=html') return new Response('<html>', { headers: { 'content-type': 'text/html' } })
      return new Response('', { status: 404 })
    })
  const setup = () => {
    const search = new FakeSearch()
    const places = new FakePlaces()
    const fetcher = wiki()
    const lookups: PlaceCard[] = []
    const fiches = new Fiches({ search: () => search, places: () => places, fetcher, onLookup: (_, card) => lookups.push(card) })
    return { search, places, fetcher, fiches, lookups }
  }
  const signal = new AbortController().signal

  it('prend l’article Wikipédia de l’étiquette du lieu, et sa photo par le serveur', async () => {
    const { search, places, fetcher, fiches, lookups } = setup()
    places.tagsFor['way/2'] = { name: 'Hôtel Lutetia', wikipedia: 'fr:Hôtel Lutetia' }
    const card = await fiches.card({ name: 'Hôtel Lutetia', zone: 'Paris', osm: 'way/2' }, signal)
    expect(card).toMatchObject({
      description: SUMMARY.extract,
      descriptionSource: { label: 'Wikipédia', url: 'https://fr.wikipedia.org/wiki/H%C3%B4tel_Lutetia', via: null },
      image: { id: expect.stringMatching(/^[a-f0-9]{24}$/), source: { label: 'Wikipédia' } },
      website: null,
      note: null,
    })
    expect(search.calls).toEqual([])
    expect(lookups).toHaveLength(1)
    const image = await fiches.image(card.image?.id ?? '', signal)
    expect(image.type).toBe('image/jpeg')
    expect([...image.bytes]).toEqual([...JPEG])
    await fiches.image(card.image?.id ?? '', signal)
    expect(fetcher.calls.filter((c) => c.url.includes('upload.wikimedia.org'))).toHaveLength(1)
    expect(fetcher.calls.at(-1)?.init?.redirect).toBe('error')
    // La même fiche revient du cache, sans nouvel appel
    await fiches.card({ name: 'Hôtel Lutetia', zone: 'Paris', osm: 'way/2' }, signal)
    expect(lookups).toHaveLength(1)
  })

  it('passe par Wikidata pour trouver l’article français', async () => {
    const { places, fiches } = setup()
    places.tagsFor['way/2'] = { name: 'Hôtel Lutetia', wikidata: 'Q1' }
    expect((await fiches.card({ name: 'Hôtel Lutetia', zone: 'Paris', osm: 'way/2' }, signal)).description).toBe(SUMMARY.extract)
  })

  it('sans article : l’extrait et la vignette des résultats qui portent le nom, avec le moteur en petit', async () => {
    const { search, fiches } = setup()
    search.sources = [
      { n: 1, title: 'Ibis Paris Italie', url: 'https://ibis.test/', snippet: 'Un autre hôtel.', engines: ['google'], publishedDate: null },
      { n: 2, title: 'Hôtel Tolbiac | Paris 13', url: 'https://www.hotel-tolbiac.test/', snippet: 'Hôtel deux étoiles dans le 13e.', engines: ['google cse'], publishedDate: null },
    ]
    search.imageHits = [
      { thumbnail: 'http://ts4.mm.bing.net/th?id=http', url: 'https://www.hotel-tolbiac.test/', title: 'Hôtel Tolbiac', engines: ['bing images'] },
      { thumbnail: 'https://evil.test/x.jpg', url: 'https://www.hotel-tolbiac.test/', title: 'Hôtel Tolbiac', engines: ['bing images'] },
      { thumbnail: 'https://ts4.mm.bing.net/th?id=OIP.2', url: 'https://www.hotel-tolbiac.test/photos', title: 'Hôtel Tolbiac, la façade', engines: ['bing images'] },
    ]
    const card = await fiches.card({ name: 'Hôtel Tolbiac', zone: 'Paris', osm: null }, signal)
    expect(card).toMatchObject({
      description: 'Hôtel deux étoiles dans le 13e.',
      descriptionSource: { label: 'hotel-tolbiac.test', url: 'https://www.hotel-tolbiac.test/', via: 'Google' },
      image: { source: { label: 'hotel-tolbiac.test', url: 'https://www.hotel-tolbiac.test/photos', via: 'Bing' } },
    })
    expect(search.calls).toEqual([
      { kind: 'web', query: 'Hôtel Tolbiac Paris' },
      { kind: 'images', query: 'Hôtel Tolbiac Paris' },
    ])
  })

  it('préfère le site du lieu d’après OpenStreetMap, même si son titre ne porte pas le nom', async () => {
    const { search, places, fiches } = setup()
    places.tagsFor['node/1'] = { name: 'Hôtel Tolbiac', website: 'https://www.hotel-tolbiac.test/' }
    search.sources = [
      { n: 1, title: 'HOTEL TOLBIAC : avis', url: 'https://avis.test/tolbiac', snippet: 'Avis des voyageurs.', engines: ['bing'], publishedDate: null },
      { n: 2, title: 'Accueil', url: 'https://hotel-tolbiac.test/', snippet: 'Bienvenue à l’hôtel.', engines: ['duckduckgo'], publishedDate: null },
    ]
    const card = await fiches.card({ name: 'Hôtel Tolbiac', zone: 'Paris', osm: 'node/1' }, signal)
    expect(card.description).toBe('Bienvenue à l’hôtel.')
    expect(card.descriptionSource?.via).toBe('DuckDuckGo')
    expect(card.website).toBe('https://www.hotel-tolbiac.test/')
  })

  it('veut tout le nom dans le titre, et la ville pour une image d’un autre site (essai réel, Pharmacie Saint-Jean à Lyon)', async () => {
    const { search, fiches } = setup()
    search.sources = [
      { n: 1, title: 'Herboristerie Saint-Jean Lyon', url: 'https://herboristerie.test/', snippet: 'Plantes et tisanes.', engines: ['google'], publishedDate: null },
      { n: 2, title: 'Pharmacie Saint Jean, Lyon 5e : horaires', url: 'https://horaires.test/lyon/pharmacie-saint-jean', snippet: 'Ouverte du lundi au samedi.', engines: ['duckduckgo'], publishedDate: null },
    ]
    search.imageHits = [
      { thumbnail: 'https://ts4.mm.bing.net/th?id=orleans', url: 'https://www.facebook.test/pharmaciesaintjeanorleans/photos', title: 'Pharmacie Saint Jean', engines: ['bing images'] },
      { thumbnail: 'https://ts4.mm.bing.net/th?id=lyon', url: 'https://photos.test/lyon-5', title: 'Pharmacie Saint-Jean, Lyon', engines: ['bing images'] },
    ]
    const card = await fiches.card({ name: 'Pharmacie Saint-Jean', zone: 'Lyon', osm: null }, signal)
    expect(card.descriptionSource?.label).toBe('horaires.test')
    expect(card.image?.source.url).toBe('https://photos.test/lyon-5')
  })

  it('prend l’image du site qui a donné l’extrait, et l’article Wikipédia trouvé parmi les résultats', async () => {
    const { search, fiches } = setup()
    search.sources = [{ n: 1, title: 'Hôtel Tolbiac | Paris 13', url: 'https://www.hotel-tolbiac.test/', snippet: 'Hôtel deux étoiles.', engines: ['google'], publishedDate: null }]
    search.imageHits = [
      { thumbnail: 'https://ts4.mm.bing.net/th?id=ratp', url: 'https://ratp.test/poi/hotel-tolbiac', title: 'Hôtel Tolbiac Paris', engines: ['brave.images'] },
      { thumbnail: 'https://ts4.mm.bing.net/th?id=site', url: 'https://hotel-tolbiac.test/galerie', title: 'Galerie', engines: ['bing images'] },
    ]
    expect((await fiches.card({ name: 'Hôtel Tolbiac', zone: 'Paris', osm: null }, signal)).image?.source.url).toBe('https://hotel-tolbiac.test/galerie')

    search.sources = [
      { n: 1, title: 'Lutetia : réservez', url: 'https://resa.test/lutetia', snippet: 'Réservez au meilleur prix.', engines: ['bing'], publishedDate: null },
      { n: 2, title: 'Hôtel Lutetia — Wikipédia', url: 'https://fr.wikipedia.org/wiki/H%C3%B4tel_Lutetia', snippet: 'Hôtel parisien.', engines: ['google'], publishedDate: null },
    ]
    const card = await fiches.card({ name: 'Hôtel Lutetia', zone: 'Paris', osm: null }, signal)
    expect(card).toMatchObject({ description: SUMMARY.extract, descriptionSource: { label: 'Wikipédia', via: null }, image: { source: { label: 'Wikipédia' } } })
  })

  it('n’attend pas Overpass plus que prévu : la fiche se cherche alors par le nom', async () => {
    const search = new FakeSearch()
    search.sources = [{ n: 1, title: 'Tour Eiffel', url: 'https://www.toureiffel.test/', snippet: 'Monument de Paris.', engines: ['google'], publishedDate: null }]
    const slow: PlacesBackend = { many: () => Promise.reject(new Error('inutile')), tags: (_, s) => never({ signal: s }).then(() => null) }
    const fiches = new Fiches({ search: () => search, places: () => slow, fetcher: wiki(), tagsTimeoutMs: 30 })
    expect((await fiches.card({ name: 'Tour Eiffel', zone: 'Paris', osm: 'way/5013364' }, signal)).description).toBe('Monument de Paris.')
  })

  it('dit pourquoi une fiche est vide et ne la garde pas, décode une image data: sans la télécharger', async () => {
    const { search, fetcher, fiches, lookups } = setup()
    search.fail = 'SearXNG ne répond pas sur http://127.0.0.1:8888.'
    const empty = await fiches.card({ name: 'Hôtel Tolbiac', zone: 'Paris', osm: null }, signal)
    expect(empty).toMatchObject({ description: null, image: null, note: 'SearXNG ne répond pas sur http://127.0.0.1:8888.' })
    await fiches.card({ name: 'Hôtel Tolbiac', zone: 'Paris', osm: null }, signal)
    expect(lookups).toHaveLength(2)

    search.fail = null
    search.sources = []
    search.imageHits = [{ thumbnail: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==', url: 'https://x.test/', title: 'Hôtel Tolbiac', engines: ['google images'] }]
    const card = await fiches.card({ name: 'Hôtel Tolbiac', zone: '', osm: null }, signal)
    const before = fetcher.calls.length
    expect((await fiches.image(card.image?.id ?? '', signal)).type).toBe('image/png')
    expect(fetcher.calls).toHaveLength(before)
    expect(card.image?.source.via).toBe('Google')
  })

  it('refuse les images inconnues et les fichiers qui ne sont pas des images', async () => {
    const { search, fiches } = setup()
    await expect(fiches.image('0'.repeat(24), signal)).rejects.toMatchObject({ code: 'image_unknown', status: 404 })
    await expect(fiches.image('../../etc', signal)).rejects.toMatchObject({ code: 'image_unknown' })
    search.sources = []
    search.imageHits = [{ thumbnail: 'https://ts1.mm.bing.net/th?id=html', url: 'https://x.test/', title: 'Hôtel Tolbiac', engines: ['bing images'] }]
    const card = await fiches.card({ name: 'Hôtel Tolbiac', zone: '', osm: null }, signal)
    await expect(fiches.image(card.image?.id ?? '', signal)).rejects.toMatchObject({ code: 'image_unreachable', status: 502 })
  })

  it('n’accepte que des vignettes https sur les hôtes connus, et nomme les moteurs', () => {
    expect(imageAllowed('https://upload.wikimedia.org/a.jpg')).toBe(true)
    expect(imageAllowed('https://tse2.mm.bing.net/th?id=1')).toBe(true)
    expect(imageAllowed('https://imgs.search.brave.com/x')).toBe(true)
    expect(imageAllowed('http://upload.wikimedia.org/a.jpg')).toBe(false)
    expect(imageAllowed('https://upload.wikimedia.org:8443/a.jpg')).toBe(false)
    expect(imageAllowed('https://user@upload.wikimedia.org/a.jpg')).toBe(false)
    expect(imageAllowed('https://upload.wikimedia.org.evil.test/a.jpg')).toBe(false)
    expect(imageAllowed('https://127.0.0.1/a.jpg')).toBe(false)
    expect(engineName(['bing images'])).toBe('Bing')
    expect(engineName(['brave.images'])).toBe('Brave')
    expect(engineName(['google cse', 'bing'])).toBe('Google')
    expect(engineName(['moteur inconnu'])).toBe('moteur inconnu')
    expect(engineName([])).toBeNull()
  })

  it('vérifie les paramètres de la fiche', () => {
    expect(parseCardRequest(new URLSearchParams({ name: ' Hôtel Tolbiac ', zone: 'Paris', osm: 'node/1' }))).toEqual({ name: 'Hôtel Tolbiac', zone: 'Paris', osm: 'node/1' })
    expect(parseCardRequest(new URLSearchParams({ name: 'Tour Eiffel' }))).toEqual({ name: 'Tour Eiffel', zone: '', osm: null })
    expect(() => parseCardRequest(new URLSearchParams({ name: '' }))).toThrow(/manquant/)
    expect(() => parseCardRequest(new URLSearchParams({ name: 'x'.repeat(161) }))).toThrow(/trop long/)
    expect(() => parseCardRequest(new URLSearchParams({ name: 'x', osm: 'node/1;out' }))).toThrow(/OpenStreetMap/)
  })
})

describe.skipIf(!windows)('tour avec une carte à plusieurs lieux', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'promethee-lieux-api-'))
  const provider = new FakeProvider()
  const search = new FakeSearch()
  const places = new FakePlaces()
  const cardFetch = fakeFetch((url) => (url.startsWith('https://ts4.mm.bing.net/') ? new Response(new Uint8Array([0xff, 0xd8, 0xff]), { headers: { 'content-type': 'image/jpeg' } }) : new Response('', { status: 404 })))
  let app: App
  let base = ''

  beforeAll(async () => {
    const config = loadConfig({ SystemRoot: 'C:\\Windows' }, { home, dataDir: path.join(home, 'donnees'), distDir: path.join(home, 'pas-de-dist'), tuiDir: path.join(home, 'tui') })
    app = await createApp({ config, persist: false, analyzer: new FixtureAnalyzer(), runner: new FakeRunner(), probe: PROBE, provider, search, places, cardFetch, token: TOKEN })
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  })
  afterAll(async () => {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  beforeEach(async () => {
    provider.calls.length = 0
    provider.structuredCalls.length = 0
    provider.script = [[{ type: 'token', text: 'Voici des hôtels [1].' }]]
    search.calls.length = 0
    search.fail = null
    search.found = null
    search.foundFor = {}
    places.calls.length = 0
    places.fail = null
    places.result = POINTS
    await call('PUT', '/api/settings', { search: { enabled: true, learn: false } }) // la lecture des pages a ses propres tests (savoir.test.ts)
  })

  const call = (method: string, url: string, body?: unknown): Promise<Response> =>
    fetch(base + url, { method, headers: { 'X-Promethee-Token': TOKEN, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const json = async <T>(method: string, url: string, body?: unknown): Promise<T> => (await (await call(method, url, body)).json()) as T
  const send = async (text: string): Promise<BrainEvent[]> => {
    const { id } = await json<Conversation>('POST', '/api/brain/conversations', {})
    const res = await call('POST', `/api/brain/conversations/${id}/send`, { text })
    expect(res.status).toBe(200)
    return (await res.text())
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as BrainEvent)
  }
  const placesUrl = (category: string, where: ZoneSpec): string => `/api/map/places?category=${encodeURIComponent(category)}&where=${encodeURIComponent(JSON.stringify(where))}`
  const PARIS_ZONE: ZoneSpec = { kind: 'area', id: 3_600_071_525, bbox: PARIS.bbox }

  it('« tous les hôtels de Paris » : la demande des points dans le message, lancée tout de suite, sans « lieu introuvable »', async () => {
    provider.searchRoute = { chercher: true, requete: 'hôtels Paris', lieu: 'Paris' }
    search.foundFor.Paris = PARIS
    const events = await send('montre-moi tous les hôtels de Paris')
    const done = events.find((e) => e.type === 'search')
    expect(done?.type === 'search' && done.search).toMatchObject({
      state: 'done',
      place: null,
      placeQuery: null,
      places: { label: 'hôtels', zone: 'Paris', mode: 'area', radius: null, request: { category: 'hôtels', where: PARIS_ZONE } },
      placesNote: null,
    })
    expect(search.calls.filter((c) => c.kind === 'place').map((c) => c.query)).toEqual(['Paris'])
    expect(places.calls).toEqual([{ kind: 'many', filter: '["tourism"="hotel"]', where: PARIS_ZONE }])

    const request = provider.calls.at(-1)
    expect(request?.messages[0]?.content).toContain("L'interface montre aussi les hôtels sur une carte")
    expect(request?.messages.at(-1)?.content).toContain("Carte affichée : les hôtels dans Paris, d'après OpenStreetMap.")
    const entry = (await json<{ entries: JournalEntry[] }>('GET', '/api/journal?kind=search')).entries[0]
    expect(entry?.detail).toBe('2 sources, carte : hôtels (Paris)')

    // L'interface lit les points : la requête lancée par le cerveau sert, sans nouvel appel à Overpass
    const res = await call('GET', placesUrl('hôtels', PARIS_ZONE))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(POINTS)
    expect(places.calls).toHaveLength(1)
  })

  it('« une pharmacie près de la cathédrale » : un rayon de 1 km autour du lieu', async () => {
    provider.searchRoute = { chercher: true, requete: 'pharmacie cathédrale Lyon', lieu: 'Cathédrale Saint-Jean, Lyon' }
    search.foundFor['cathédrale Lyon'] = CATHEDRALE
    const events = await send('trouve une pharmacie près de la cathédrale de Lyon')
    const done = events.find((e) => e.type === 'search')
    expect(done?.type === 'search' && done.search.places).toMatchObject({ label: 'pharmacies', zone: CATHEDRALE.name, mode: 'around', radius: 1000 })
  })

  it('dit quand la zone est introuvable ou trop grande, seulement si le classement voulait une carte', async () => {
    provider.searchRoute = { chercher: true, requete: 'hôtels Paris', lieu: 'Paris' }
    search.foundFor = { Paris: null }
    let done = (await send('montre-moi tous les hôtels de Paris')).find((e) => e.type === 'search')
    expect(done?.type === 'search' && done.search).toMatchObject({ places: null, placesNote: 'Zone introuvable sur la carte : « Paris ».' })

    search.foundFor = { France: FRANCE }
    provider.searchRoute = { chercher: true, requete: 'hôtels France', lieu: 'France' }
    done = (await send('tous les hôtels de France')).find((e) => e.type === 'search')
    expect(done?.type === 'search' && done.search.placesNote).toBe('La zone « France » est trop grande pour y lister des hôtels. Précise une ville ou un quartier.')

    provider.searchRoute = { chercher: true, requete: 'hôpitaux ransomware France', lieu: '' }
    done = (await send('les hôpitaux victimes de ransomware en France')).find((e) => e.type === 'search')
    expect(done?.type === 'search' && done.search).toMatchObject({ places: null, placesNote: null })
    expect(places.calls).toEqual([])
  })

  it('points : refuse une catégorie inconnue ou une zone trop grande, rend l’erreur d’Overpass, et se coupe avec la recherche', async () => {
    expect((await call('GET', placesUrl('["amenity"="bank"]', PARIS_ZONE))).status).toBe(400)
    expect((await call('GET', placesUrl('hôtels', { kind: 'bbox', bbox: [41.3, 51.1, -5.2, 9.6] }))).status).toBe(400)
    places.fail = new AppError('map_busy', 503, 'OpenStreetMap (Overpass) est occupé. Réessaie dans une minute.')
    const busy = await call('GET', placesUrl('bars', { kind: 'around', lat: 1, lon: 2, radius: 1000 }))
    expect(busy.status).toBe(503)
    expect(await busy.json()).toMatchObject({ error: { code: 'map_busy', message: 'OpenStreetMap (Overpass) est occupé. Réessaie dans une minute.' } })
    await call('PUT', '/api/settings', { search: { enabled: false } })
    for (const url of [placesUrl('hôtels', PARIS_ZONE), '/api/map/card?name=Tour%20Eiffel', `/api/map/image/${'a'.repeat(24)}`]) {
      const res = await call('GET', url)
      expect(res.status).toBe(403)
      expect(await res.json()).toMatchObject({ error: { code: 'search_disabled' } })
    }
  })

  it('fiche : la carte d’un lieu par l’API, son image par le serveur, et une ligne au journal', async () => {
    search.sources = [{ n: 1, title: 'Hôtel Tolbiac | Paris 13', url: 'https://hotel-tolbiac.test/', snippet: 'Hôtel deux étoiles.', engines: ['google'], publishedDate: null }]
    search.imageHits = [{ thumbnail: 'https://ts4.mm.bing.net/th?id=OIP.1', url: 'https://hotel-tolbiac.test/', title: 'Hôtel Tolbiac', engines: ['bing images'] }]
    const res = await call('GET', '/api/map/card?name=H%C3%B4tel%20Tolbiac&zone=Paris&osm=node%2F1')
    expect(res.status).toBe(200)
    const { card } = (await res.json()) as { card: PlaceCard }
    expect(card).toMatchObject({ name: 'Hôtel Tolbiac', description: 'Hôtel deux étoiles.', descriptionSource: { label: 'hotel-tolbiac.test', via: 'Google' }, note: null })
    expect(places.calls).toEqual([{ kind: 'tags', osm: 'node/1' }])

    const image = await call('GET', `/api/map/image/${card.image?.id ?? ''}`)
    expect(image.status).toBe(200)
    expect(image.headers.get('content-type')).toBe('image/jpeg')
    expect(image.headers.get('x-content-type-options')).toBe('nosniff')
    expect((await call('GET', `/api/map/image/${'b'.repeat(24)}`)).status).toBe(404)
    expect((await call('GET', '/api/map/card?name=x&osm=node%2Fabc')).status).toBe(400)

    const entry = (await json<{ entries: JournalEntry[] }>('GET', '/api/journal?kind=search')).entries[0]
    expect(entry).toMatchObject({ title: 'Fiche du lieu : Hôtel Tolbiac', outcome: 'ok', detail: 'description : hotel-tolbiac.test, image' })
  })
})
