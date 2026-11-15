/**
 * Recherche web et carte dans la console (.equipe/recherche/CONTRAT.md, §4 et §5) : un tour du Cerveau avec recherche, ses trois
 * états, ses sources et leurs renvois dans la réponse, la carte et ses tuiles lues avec le jeton, puis les Réglages, le journal
 * et le tableau de bord. Aucune requête ne quitte le faux serveur : les tuiles sont des réponses de test.
 * Plusieurs lieux et fiches (CONTRAT-LIEUX.md) : l'attente des points et ses secondes, « Réessayer », aucun lieu, la carte, la
 * phrase et la liste, la fiche Wikipédia, la fiche venue du web, la fiche vide, l'image perdue, Échap, le lieu seul et sa fiche.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrainEvent, ChatMessage, Conversation, JournalEntry, Place, PlaceCard, PlaceSet, PlacesResult, WebSearch, WebSource } from '@shared/types.ts'
import App from '@/App.tsx'
import { rayonDesLieux } from '@/console/Carte.tsx'
import { fr } from '@/lib/format.ts'
import { STATUS, SETTINGS, fakeApi, ndjson, type Call } from './fakeApi.ts'

const JETON = 't'.repeat(48)
const AT = '2026-11-15T10:00:00.000Z'
const MODELE = 'promethee:latest'
const TITRE = fr('Recherche web : « tour Eiffel adresse »')

const CONVERSATION: Conversation = { id: 'c1', title: '', model: MODELE, createdAt: AT, updatedAt: AT, messages: [] }
const QUESTION: ChatMessage = { id: 'u1', role: 'user', content: 'Où se trouve la tour Eiffel ?', at: AT }

const LIEU: Place = {
  name: 'Tour Eiffel',
  address: '5 Avenue Anatole France, 75007 Paris, France',
  lat: 48.8582599,
  lon: 2.2945006,
  bbox: [48.8574753, 48.8590453, 2.2933119, 2.2956897],
  osmUrl: 'https://www.openstreetmap.org/way/5013364',
}
const SOURCES: WebSource[] = [
  { n: 1, title: 'La tour Eiffel, site officiel', url: 'https://www.toureiffel.paris/fr', snippet: 'Monument de Paris, au bord de la Seine.', engines: ['google'], publishedDate: null },
  { n: 2, title: 'Tour Eiffel, Wikipédia', url: 'https://fr.wikipedia.org/wiki/Tour_Eiffel', snippet: 'Tour de fer puddlé de 330 mètres.', engines: ['brave'], publishedDate: '2026-10-02T00:00:00Z' },
]
const EN_COURS: WebSearch = { query: 'tour Eiffel adresse', state: 'running', sources: [], placeQuery: 'Tour Eiffel, Paris', place: null, error: null, durationMs: null }
const TERMINEE: WebSearch = { ...EN_COURS, state: 'done', sources: SOURCES, place: LIEU, durationMs: 1240 }
const INJOIGNABLE = 'SearXNG ne répond pas sur http://127.0.0.1:8888. Lance « npm run searxng » pour le démarrer.'

const porteur = (search: WebSearch): ChatMessage => ({ id: 's1', role: 'assistant', content: '', at: AT, model: MODELE, search })
const reponse = (content: string): ChatMessage => ({ id: 'a1', role: 'assistant', content, at: AT, model: MODELE })

/** Un flux NDJSON que le test remplit événement par événement, pour voir chaque état. */
function flux(): { response: Response; envoyer(e: BrainEvent): void; fermer(): void } {
  let ctrl: ReadableStreamDefaultController<Uint8Array> | null = null
  const encodeur = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      ctrl = c
    },
  })
  return {
    response: new Response(body, { headers: { 'Content-Type': 'application/x-ndjson' } }),
    envoyer: (e) => ctrl?.enqueue(encodeur.encode(`${JSON.stringify(e)}\n`)),
    fermer: () => ctrl?.close(),
  }
}

/** Une tuile : quelques octets suffisent, jsdom ne décode pas les images. */
const tuile = (): Response => new Response(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), { status: 200, headers: { 'Content-Type': 'image/png' } })

/** La tuile qui contient un point, au zoom z (projection de Mercator d'OpenStreetMap). */
function tuileDuPoint(lat: number, lon: number, z: number): string {
  const n = 2 ** z
  const r = (lat * Math.PI) / 180
  const x = Math.floor(((lon + 180) / 360) * n)
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)
  return `/api/map/tile/${z}/${x}/${y}`
}

const routesDuCerveau = (send: () => Response, tuiles: (call: Call) => Response = tuile) => ({
  'GET /api/brain/conversations': { conversations: [] },
  'GET /api/tui/sessions': { sessions: [] },
  'POST /api/brain/conversations': CONVERSATION,
  'POST /api/brain/conversations/c1/send': send,
  'GET /api/map/tile/*': tuiles,
})

/** Ouvre le Cerveau et envoie la question. */
async function poser(): Promise<void> {
  const user = userEvent.setup()
  const champ = await screen.findByRole('textbox', { name: 'Message pour Prométhée' })
  await waitFor(() => expect(champ).toBeEnabled())
  await user.type(champ, `${QUESTION.content}{Enter}`)
}

const blobs: string[] = []
beforeEach(() => {
  blobs.length = 0
  let n = 0
  // jsdom n'a pas d'URL blob: : chaque tuile reçoit une adresse de test, et chaque adresse rendue est notée.
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => `blob:http://127.0.0.1:4317/tuile-${++n}`) })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn((url: string) => void blobs.push(url)) })
})
afterEach(() => {
  Reflect.deleteProperty(URL, 'createObjectURL')
  Reflect.deleteProperty(URL, 'revokeObjectURL')
  vi.unstubAllGlobals()
})

describe('Cerveau : un tour avec recherche web', () => {
  it('en cours, puis réussie : la requête, l’état, les sources numérotées, la carte et les renvois de la réponse', async () => {
    const f = flux()
    const { calls } = fakeApi(routesDuCerveau(() => f.response))
    window.location.hash = '#console-ia'
    const { unmount } = render(<App />)
    await poser()

    f.envoyer({ type: 'message', message: QUESTION })
    f.envoyer({ type: 'message', message: porteur(EN_COURS) })
    const titre = await screen.findByRole('heading', { name: TITRE, level: 2 })
    const recherche = titre.closest('section') as HTMLElement
    expect(recherche).toHaveAttribute('aria-busy', 'true')
    expect(within(recherche).getByText('En cours')).toBeInTheDocument()
    // Le message qui porte la recherche n'a pas de texte : ce n'est pas « Réflexion du modèle ».
    expect(screen.queryByText('Réflexion du modèle')).toBeNull()
    expect(within(recherche).queryByRole('list', { name: 'Sources' })).toBeNull()
    expect(within(recherche).queryByText(/Lieu introuvable/)).toBeNull()

    f.envoyer({ type: 'search', messageId: 's1', search: TERMINEE })
    expect(await within(recherche).findByText('Réussie')).toBeInTheDocument()
    expect(recherche).not.toHaveAttribute('aria-busy')
    expect(within(recherche).getByText('2 sources')).toBeInTheDocument()
    expect(within(recherche).getByText('1,2 s')).toBeInTheDocument()

    // Les sources : le numéro cité par la réponse, le titre en lien qui s'ouvre dans un nouvel onglet, le domaine, l'extrait.
    const sources = within(recherche).getByRole('list', { name: 'Sources' })
    const lignes = within(sources).getAllByRole('listitem')
    expect(lignes.map((li) => li.getAttribute('value'))).toEqual(['1', '2'])
    expect(lignes.map((li) => li.querySelector('.recherche-numero')?.textContent)).toEqual(['1', '2'])
    const premier = within(lignes[0] as HTMLElement).getByRole('link', { name: 'La tour Eiffel, site officiel' })
    expect(premier).toHaveAttribute('href', 'https://www.toureiffel.paris/fr')
    expect(premier).toHaveAttribute('target', '_blank')
    expect(premier).toHaveAttribute('rel', 'noopener noreferrer')
    expect(within(lignes[0] as HTMLElement).getByText('toureiffel.paris')).toBeInTheDocument()
    expect(within(lignes[0] as HTMLElement).getByText('Monument de Paris, au bord de la Seine.')).toBeInTheDocument()
    expect(within(lignes[1] as HTMLElement).getByText('fr.wikipedia.org')).toBeInTheDocument()
    expect(within(lignes[1] as HTMLElement).getByText('2 oct. 2026')).toBeInTheDocument()

    // La carte, chargée à la demande : sa région, l'attribution d'OpenStreetMap et ses droits, le lieu sous la carte.
    const carte = await within(recherche).findByRole('region', { name: 'Carte : Tour Eiffel' })
    expect(carte.querySelector('.carte-repere')).not.toBeNull()
    expect(within(recherche).getByText('©', { exact: false })).toHaveTextContent('© les contributeurs d’OpenStreetMap')
    const droits = within(recherche).getByRole('link', { name: 'les contributeurs d’OpenStreetMap' })
    expect(droits).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright')
    expect(droits).toHaveAttribute('rel', 'noopener noreferrer')
    expect(within(recherche).getByRole('button', { name: 'Zoomer' })).toBeInTheDocument()
    expect(within(recherche).getByRole('button', { name: 'Dézoomer' })).toBeInTheDocument()
    const legende = recherche.querySelector('figcaption') as HTMLElement
    expect(within(legende).getByText('Tour Eiffel')).toBeInTheDocument()
    expect(within(legende).getByText('5 Avenue Anatole France, 75007 Paris, France')).toBeInTheDocument()
    expect(within(legende).getByRole('link', { name: 'Ouvrir dans OpenStreetMap' })).toHaveAttribute('href', LIEU.osmUrl)

    // Les tuiles passent par le serveur local, avec le jeton de session en en-tête, et deviennent des URL blob:. jsdom n'a pas de
    // taille de mise en page : la carte reste sur le point, au zoom 16, et la tuile du point est demandée.
    await waitFor(() => expect(calls.some((c) => c.path.startsWith('/api/map/tile/'))).toBe(true))
    const lues = calls.filter((c) => c.path.startsWith('/api/map/tile/'))
    for (const c of lues) {
      expect(c.method).toBe('GET')
      expect(c.headers['x-promethee-token']).toBe(JETON)
      expect(c.path).toMatch(/^\/api\/map\/tile\/16\/\d+\/\d+$/)
    }
    expect(lues.map((c) => c.path)).toContain(tuileDuPoint(LIEU.lat, LIEU.lon, 16))
    expect(calls.filter((c) => !c.path.startsWith('/api/') || /openstreetmap|8888/.test(c.path))).toEqual([])
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled())
    await waitFor(() => expect(carte.querySelector('img.leaflet-tile[src^="blob:"]')).not.toBeNull())

    // La réponse : ses renvois deviennent des liens vers leurs sources, un numéro sans source reste du texte.
    f.envoyer({ type: 'message', message: reponse('') })
    f.envoyer({ type: 'token', messageId: 'a1', text: 'La tour Eiffel est au 5 avenue Anatole France [1], à Paris [2, 9].' })
    f.envoyer({ type: 'message', message: reponse('La tour Eiffel est au 5 avenue Anatole France [1], à Paris [2, 9].') })
    f.envoyer({ type: 'done' })
    f.fermer()
    const phrase = await screen.findByText(/La tour Eiffel est au 5 avenue/)
    const renvoi = within(phrase).getByRole('link', { name: '1, source toureiffel.paris' })
    expect(renvoi).toHaveTextContent(/^1/)
    expect(renvoi).toHaveAttribute('href', 'https://www.toureiffel.paris/fr')
    expect(renvoi).toHaveAttribute('target', '_blank')
    expect(renvoi).toHaveAttribute('rel', 'noopener noreferrer')
    expect(within(phrase).getAllByRole('link')).toHaveLength(1)
    expect(phrase.textContent).toContain('[2, 9]')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Envoyer' })).toBeInTheDocument())

    // La page fermée, la carte est retirée : chaque URL blob: posée est rendue.
    const posees = [...carte.querySelectorAll('img.leaflet-tile')].map((img) => img.getAttribute('src')).filter((src): src is string => src?.startsWith('blob:') === true)
    expect(posees.length).toBeGreaterThan(0)
    unmount()
    expect(blobs).toEqual(expect.arrayContaining(posees))
  })

  it('échec : le message du serveur, qui dit quoi lancer, le lien vers les réglages, et la réponse quand même', async () => {
    const echec: WebSearch = { ...EN_COURS, state: 'failed', error: INJOIGNABLE, durationMs: 3 }
    fakeApi(
      routesDuCerveau(() =>
        ndjson([
          { type: 'message', message: QUESTION },
          { type: 'message', message: porteur(EN_COURS) },
          { type: 'search', messageId: 's1', search: echec },
          { type: 'message', message: reponse('Je n’ai pas pu chercher sur internet.') },
          { type: 'done' },
        ]),
      ),
    )
    window.location.hash = '#console-ia'
    render(<App />)
    await poser()
    const titre = await screen.findByRole('heading', { name: TITRE })
    const recherche = titre.closest('section') as HTMLElement
    const message = await within(recherche).findByText(/SearXNG ne répond pas/)
    expect(message.closest('.message')).toHaveAttribute('data-issue', 'echec')
    expect(message.closest('.message')?.textContent).toContain('Échec.')
    // La commande reste telle qu'écrite par le serveur : seuls ses guillemets prennent l'espace insécable.
    expect(message.closest('.message')?.textContent).toContain('« npm run searxng »')
    expect(within(recherche).getByRole('link', { name: 'Voir les réglages' })).toHaveAttribute('href', '#console-reglages-recherche')
    expect(within(recherche).queryByText('Réussie')).toBeNull()
    expect(within(recherche).queryByRole('list', { name: 'Sources' })).toBeNull()
    // Le lieu n'a pas été cherché : la page ne dit pas qu'il est introuvable.
    expect(within(recherche).queryByText(/Lieu introuvable/)).toBeNull()
    expect(await screen.findByText('Je n’ai pas pu chercher sur internet.')).toBeInTheDocument()
  })

  it('arrêtée par toi : « Arrêtée », sans rouge ni lien', async () => {
    fakeApi(
      routesDuCerveau(() =>
        ndjson([
          { type: 'message', message: QUESTION },
          { type: 'message', message: porteur(EN_COURS) },
          { type: 'search', messageId: 's1', search: { ...EN_COURS, state: 'failed', error: 'Recherche interrompue.', durationMs: 800 } },
          { type: 'done' },
        ]),
      ),
    )
    window.location.hash = '#console-ia'
    render(<App />)
    await poser()
    const titre = await screen.findByRole('heading', { name: TITRE })
    const recherche = titre.closest('section') as HTMLElement
    const message = await within(recherche).findByText('Tu as arrêté la recherche.')
    expect(message.closest('.message')).toHaveAttribute('data-issue', 'neutre')
    expect(recherche.querySelector('[data-issue="echec"]')).toBeNull()
    expect(within(recherche).queryByRole('link')).toBeNull()
  })

  it('réussie sans lieu trouvé : une ligne discrète, pas de carte, et aucune tuile demandée', async () => {
    const { calls } = fakeApi(
      routesDuCerveau(() =>
        ndjson([
          { type: 'message', message: QUESTION },
          { type: 'message', message: porteur(EN_COURS) },
          { type: 'search', messageId: 's1', search: { ...TERMINEE, place: null, sources: SOURCES.slice(0, 1) } },
          { type: 'done' },
        ]),
      ),
    )
    window.location.hash = '#console-ia'
    render(<App />)
    await poser()
    const titre = await screen.findByRole('heading', { name: TITRE })
    const recherche = titre.closest('section') as HTMLElement
    expect(await within(recherche).findByText('1 source')).toBeInTheDocument()
    expect(within(recherche).getByText(/^Lieu introuvable sur la carte/)).toHaveTextContent('Lieu introuvable sur la carte : « Tour Eiffel, Paris ».')
    expect(within(recherche).queryByRole('region')).toBeNull()
    expect(calls.filter((c) => c.path.startsWith('/api/map/tile/'))).toEqual([])
  })

  it('une tuile refusée par le serveur : la carte dit pourquoi', async () => {
    const coupee = (): Response => new Response(JSON.stringify({ error: { code: 'search_disabled', message: 'La recherche web est coupée dans les réglages, la carte aussi.' } }), { status: 403, headers: { 'Content-Type': 'application/json' } })
    fakeApi(
      routesDuCerveau(
        () =>
          ndjson([
            { type: 'message', message: QUESTION },
            { type: 'message', message: porteur(EN_COURS) },
            { type: 'search', messageId: 's1', search: TERMINEE },
            { type: 'done' },
          ]),
        coupee,
      ),
    )
    window.location.hash = '#console-ia'
    render(<App />)
    await poser()
    const carte = await screen.findByRole('region', { name: 'Carte : Tour Eiffel' })
    const erreur = await screen.findByText(/La carte n’a pas pu se charger/)
    expect(erreur).toHaveTextContent('La carte n’a pas pu se charger. La recherche web est coupée dans les réglages, la carte aussi.')
    expect(erreur.closest('.message')).toHaveAttribute('data-issue', 'echec')
    expect(carte.querySelector('img.leaflet-tile[src^="blob:"]')).toBeNull()
  })
})

// ------------------------------------------------------------------ Plusieurs lieux et fiches (CONTRAT-LIEUX.md)

const HOTELS: PlaceSet = {
  label: 'hôtels',
  zone: 'Paris',
  mode: 'area',
  radius: null,
  request: { category: 'hôtels', where: { kind: 'area', id: 3600007444, bbox: [48.8155755, 48.902156, 2.224122, 2.4697602] } },
}
const POINTS_HOTELS: PlacesResult = {
  total: 1762,
  points: [
    { name: 'Hôtel Lutetia', lat: 48.8509, lon: 2.3271, address: '45 Boulevard Raspail, 75006 Paris', osm: 'way/123' },
    { name: 'Hôtel Tolbiac', lat: 48.8265, lon: 2.3631, address: '122 Rue de Tolbiac, 75013 Paris', osm: 'node/456' },
    { name: 'Citadines Montmartre', lat: 48.8867, lon: 2.3368, address: null, osm: 'node/789' },
  ],
}
const PLUSIEURS: WebSearch = { query: 'hôtels Paris', state: 'done', sources: SOURCES, placeQuery: 'Paris', place: null, places: HOTELS, placesNote: null, error: null, durationMs: 2100 }
const FICHE_WIKIPEDIA: PlaceCard = {
  name: 'Hôtel Lutetia',
  description: 'Le Lutetia est un hôtel du 6e arrondissement de Paris, au 45 boulevard Raspail.',
  descriptionSource: { label: 'Wikipédia', url: 'https://fr.wikipedia.org/wiki/H%C3%B4tel_Lutetia', via: null },
  image: { id: 'a'.repeat(24), source: { label: 'Wikipédia', url: 'https://fr.wikipedia.org/wiki/H%C3%B4tel_Lutetia', via: null } },
  website: 'https://www.hotellutetia.com/',
  note: null,
}
const FICHE_WEB: PlaceCard = {
  name: 'Hôtel Tolbiac',
  description: 'Hôtel deux étoiles dans le 13e arrondissement, près de la place d’Italie.',
  descriptionSource: { label: 'hotel-tolbiac.com', url: 'https://www.hotel-tolbiac.com/', via: 'Google' },
  image: { id: 'b'.repeat(24), source: { label: 'hotel-tolbiac.com', url: 'https://www.hotel-tolbiac.com/', via: 'Bing' } },
  website: 'https://www.hotel-tolbiac.com/',
  note: null,
}
const FICHE_VIDE: PlaceCard = { name: 'Citadines Montmartre', description: null, descriptionSource: null, image: null, website: null, note: 'SearXNG ne répond pas sur http://127.0.0.1:8888.' }

/** Une image de fiche : quelques octets, jsdom ne la décode pas. */
const image = (): Response => new Response(new Blob([new Uint8Array([255, 216, 255])], { type: 'image/jpeg' }), { status: 200, headers: { 'Content-Type': 'image/jpeg' } })
const perdue = (): Response => new Response(JSON.stringify({ error: { code: 'image_unknown', message: 'Image inconnue : relis la fiche.' } }), { status: 404, headers: { 'Content-Type': 'application/json' } })

/** La fiche demandée, d'après son nom. */
function fiches(call: Call): { card: PlaceCard } {
  const nom = new URLSearchParams(call.query).get('name')
  const card = [FICHE_WIKIPEDIA, FICHE_WEB, FICHE_VIDE].find((f) => f.name === nom) ?? { ...FICHE_VIDE, name: nom ?? '', note: null }
  return { card }
}

const tourAvec =
  (search: WebSearch): (() => Response) =>
  () =>
    ndjson([
      { type: 'message', message: QUESTION },
      { type: 'message', message: porteur({ ...search, state: 'running', places: null, placesNote: null }) },
      { type: 'search', messageId: 's1', search },
      { type: 'done' },
    ])

/**
 * jsdom n'a pas de canvas : Leaflet y dessine les points. Un contexte 2D muet (toute méthode est une fonction vide, toute
 * propriété s'écrit) suffit pour que la carte se monte.
 */
function canvasMuet(): () => void {
  const avant = HTMLCanvasElement.prototype.getContext
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (t, k) => (k in t ? t[k] : () => undefined),
    set: (t, k, v) => {
      t[k] = v
      return true
    },
  })
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as typeof avant
  return () => {
    HTMLCanvasElement.prototype.getContext = avant
  }
}

/** Le texte d'un élément, ses blancs (insécables compris) ramenés à une espace. */
const lu = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()

/** Ouvre la liste des lieux et choisit un nom. */
async function choisirDansLaListe(user: ReturnType<typeof userEvent.setup>, nom: string): Promise<HTMLElement> {
  const voir = await screen.findByRole('button', { name: /^(?:Voir|Masquer) la liste/ })
  if (voir.getAttribute('aria-expanded') !== 'true') await user.click(voir)
  const bouton = screen.getByRole('button', { name: nom })
  await user.click(bouton)
  return bouton
}

describe('Cerveau : plusieurs lieux sur la carte, et la fiche d’un lieu', () => {
  let rendre: () => void = () => undefined
  beforeEach(() => {
    rendre = canvasMuet()
  })
  afterEach(() => rendre())

  it('tous les points, la phrase, la liste triée, puis la fiche Wikipédia d’un lieu, son image en blob:, et Échap', async () => {
    const { calls } = fakeApi({ ...routesDuCerveau(tourAvec(PLUSIEURS)), 'GET /api/map/places': POINTS_HOTELS, 'GET /api/map/card': fiches, 'GET /api/map/image/*': image })
    window.location.hash = '#console-ia'
    render(<App />)
    const user = userEvent.setup()
    await poser()
    const titre = await screen.findByRole('heading', { name: fr('Recherche web : « hôtels Paris »'), level: 2 })
    const recherche = titre.closest('section') as HTMLElement

    // La carte de tous les points : dessinés sur un canvas, pas de repère du lieu seul, pas de « Lieu introuvable ».
    const carte = await within(recherche).findByRole('region', { name: 'Carte : hôtels dans Paris' })
    expect(carte.querySelector('canvas')).not.toBeNull()
    expect(carte.querySelector('.carte-repere')).toBeNull()
    expect(within(recherche).queryByText(/Lieu introuvable/)).toBeNull()
    // jsdom n'a pas de taille de mise en page : la carte attend au centre des points, au zoom 13, avant de les cadrer.
    await waitFor(() => expect(calls.map((c) => c.path)).toContain(tuileDuPoint((48.8265 + 48.8867) / 2, (2.3271 + 2.3631) / 2, 13)))

    const legende = recherche.querySelector('figcaption') as HTMLElement
    expect(lu(legende)).toContain('1 762 hôtels dans Paris, d’après OpenStreetMap')
    expect(legende).toHaveTextContent('Seuls les 3 premiers sont sur la carte.')

    // La liste, repliée : un bouton l'ouvre, les noms sont triés, l'adresse suit quand elle est connue.
    const voir = within(legende).getByRole('button', { name: 'Voir la liste des 3 hôtels' })
    expect(voir).toHaveAttribute('aria-expanded', 'false')
    expect(within(recherche).queryByRole('list', { name: 'Liste des hôtels' })).toBeNull()
    await user.click(voir)
    expect(voir).toHaveAttribute('aria-expanded', 'true')
    expect(voir).toHaveTextContent('Masquer la liste')
    const liste = within(recherche).getByRole('list', { name: 'Liste des hôtels' })
    expect(within(liste).getAllByRole('button').map((b) => b.textContent)).toEqual(['Citadines Montmartre', 'Hôtel Lutetia', 'Hôtel Tolbiac'])
    expect(liste).toHaveTextContent('45 Boulevard Raspail, 75006 Paris')

    // Un nom de la liste : le point est choisi, la fiche s'ouvre dans le cadre de la carte et prend le focus.
    const lutetia = within(liste).getByRole('button', { name: 'Hôtel Lutetia' })
    await user.click(lutetia)
    expect(lutetia).toHaveAttribute('aria-current', 'true')
    const nom = await within(recherche).findByRole('heading', { name: 'Hôtel Lutetia', level: 3 })
    const fiche = nom.closest('section') as HTMLElement
    expect(fiche.closest('.carte-cadre')).not.toBeNull()
    expect(nom).toHaveFocus()
    const demande = calls.find((c) => c.path === '/api/map/card')
    expect(demande?.headers['x-promethee-token']).toBe(JETON)
    expect(Object.fromEntries(new URLSearchParams(demande?.query))).toEqual({ name: 'Hôtel Lutetia', zone: 'Paris', osm: 'way/123' })

    // L'article : la description, sa source en petit, l'image lue avec le jeton et posée en blob:, le site et OpenStreetMap.
    expect(await within(fiche).findByText(FICHE_WIKIPEDIA.description ?? '')).toBeInTheDocument()
    const img = await within(fiche).findByRole('img', { name: 'Image trouvée pour Hôtel Lutetia' })
    expect(img.getAttribute('src')).toMatch(/^blob:/)
    const lueImage = calls.find((c) => c.path.startsWith('/api/map/image/'))
    expect(lueImage?.path).toBe(`/api/map/image/${'a'.repeat(24)}`)
    expect(lueImage?.headers['x-promethee-token']).toBe(JETON)
    const sources = [...fiche.querySelectorAll('.fiche-lieu-source')].map((p) => p.textContent?.replace(/\s+/g, ' '))
    expect(sources).toEqual(['Image : Wikipédia', 'Description : Wikipédia'])
    expect(within(fiche).getAllByRole('link', { name: 'Wikipédia' })[1]).toHaveAttribute('href', FICHE_WIKIPEDIA.descriptionSource?.url)
    expect(within(fiche).getByRole('link', { name: 'hotellutetia.com' })).toHaveAttribute('href', 'https://www.hotellutetia.com/')
    expect(within(fiche).getByRole('link', { name: 'Ouvrir dans OpenStreetMap' })).toHaveAttribute('href', 'https://www.openstreetmap.org/way/123')
    expect(fiche).toHaveTextContent('45 Boulevard Raspail, 75006 Paris')

    // Échap ferme la fiche, rend le focus au nom de la liste et l'URL blob: de l'image.
    const posee = img.getAttribute('src') ?? ''
    await user.keyboard('{Escape}')
    await waitFor(() => expect(within(recherche).queryByRole('heading', { name: 'Hôtel Lutetia', level: 3 })).toBeNull())
    expect(lutetia).toHaveFocus()
    expect(lutetia).not.toHaveAttribute('aria-current')
    expect(blobs).toContain(posee)
    expect(calls.filter((c) => !c.path.startsWith('/api/'))).toEqual([])
  })

  it('une fiche venue du web : l’extrait, son site et son moteur en petit, une image perdue ne casse rien, puis une fiche vide', async () => {
    fakeApi({ ...routesDuCerveau(tourAvec(PLUSIEURS)), 'GET /api/map/places': POINTS_HOTELS, 'GET /api/map/card': fiches, 'GET /api/map/image/*': perdue })
    window.location.hash = '#console-ia'
    render(<App />)
    const user = userEvent.setup()
    await poser()
    await screen.findByRole('region', { name: 'Carte : hôtels dans Paris' })
    await choisirDansLaListe(user, 'Hôtel Tolbiac')
    const fiche = (await screen.findByRole('heading', { name: 'Hôtel Tolbiac', level: 3 })).closest('section') as HTMLElement
    expect(await within(fiche).findByText(FICHE_WEB.description ?? '')).toBeInTheDocument()
    const source = fiche.querySelector('.fiche-lieu-description .fiche-lieu-source')
    expect(source?.textContent?.replace(/\s+/g, ' ')).toBe('Description : hotel-tolbiac.com · Google')
    expect(within(source as HTMLElement).getByRole('link', { name: 'hotel-tolbiac.com' })).toHaveAttribute('href', 'https://www.hotel-tolbiac.com/')
    // L'image annoncée n'est plus sur le serveur (404) : ni image ni source d'image, le reste est là.
    await waitFor(() => expect(fiche.querySelector('.fiche-lieu-image-attente')).toBeNull())
    expect(within(fiche).queryByRole('img')).toBeNull()
    expect(fiche.querySelector('.fiche-lieu-image')).toBeNull()
    expect(within(fiche).getByRole('link', { name: 'Ouvrir dans OpenStreetMap' })).toHaveAttribute('href', 'https://www.openstreetmap.org/node/456')

    // Un autre nom : la fiche change de lieu. Fiche vide : elle le dit, avec la note du serveur.
    await choisirDansLaListe(user, 'Citadines Montmartre')
    const vide = (await screen.findByRole('heading', { name: 'Citadines Montmartre', level: 3 })).closest('section') as HTMLElement
    expect(screen.queryByRole('heading', { name: 'Hôtel Tolbiac', level: 3 })).toBeNull()
    expect(await within(vide).findByText('Pas de description trouvée pour ce lieu.')).toBeInTheDocument()
    expect(vide).toHaveTextContent('SearXNG ne répond pas sur http://127.0.0.1:8888.')
    expect(within(vide).queryByRole('img')).toBeNull()

    // La croix ferme la fiche.
    await user.click(within(vide).getByRole('button', { name: 'Fermer la fiche' }))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Citadines Montmartre', level: 3 })).toBeNull())
  })

  it('une fiche refusée par le serveur : l’échec dans la fiche, avec son message', async () => {
    const coupee = (): Response => new Response(JSON.stringify({ error: { code: 'search_disabled', message: 'La recherche web est coupée dans les réglages, la carte aussi.' } }), { status: 403, headers: { 'Content-Type': 'application/json' } })
    fakeApi({ ...routesDuCerveau(tourAvec(PLUSIEURS)), 'GET /api/map/places': POINTS_HOTELS, 'GET /api/map/card': coupee })
    window.location.hash = '#console-ia'
    render(<App />)
    const user = userEvent.setup()
    await poser()
    await screen.findByRole('region', { name: 'Carte : hôtels dans Paris' })
    await choisirDansLaListe(user, 'Hôtel Lutetia')
    const fiche = (await screen.findByRole('heading', { name: 'Hôtel Lutetia', level: 3 })).closest('section') as HTMLElement
    const echec = await within(fiche).findByText(/La recherche web est coupée/)
    expect(echec.closest('.message')).toHaveAttribute('data-issue', 'echec')
  })

  it('le lieu seul : « Voir la fiche » l’ouvre avec sa ville et son objet OpenStreetMap, le repère passe au feu', async () => {
    const lieu: Place = { ...LIEU, osm: 'way/5013364', city: 'Paris' }
    const { calls } = fakeApi({ ...routesDuCerveau(tourAvec({ ...TERMINEE, place: lieu })), 'GET /api/map/card': fiches, 'GET /api/map/image/*': image })
    window.location.hash = '#console-ia'
    render(<App />)
    const user = userEvent.setup()
    await poser()
    const carte = await screen.findByRole('region', { name: 'Carte : Tour Eiffel' })
    const legende = carte.closest('figure')?.querySelector('figcaption') as HTMLElement
    const voir = within(legende).getByRole('button', { name: 'Voir la fiche' })
    await user.click(voir)
    const nom = await screen.findByRole('heading', { name: 'Tour Eiffel', level: 3 })
    expect(nom).toHaveFocus()
    expect(carte.querySelector('.carte-repere')).toHaveAttribute('data-choisi')
    const demande = calls.find((c) => c.path === '/api/map/card')
    expect(Object.fromEntries(new URLSearchParams(demande?.query))).toEqual({ name: 'Tour Eiffel', zone: 'Paris', osm: 'way/5013364' })
    expect(await screen.findByText('Pas de description trouvée pour ce lieu.')).toBeInTheDocument()
    expect(within(nom.closest('section') as HTMLElement).getByRole('link', { name: 'Ouvrir dans OpenStreetMap' })).toHaveAttribute('href', LIEU.osmUrl)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Tour Eiffel', level: 3 })).toBeNull())
    expect(voir).toHaveFocus()
    expect(carte.querySelector('.carte-repere')).not.toHaveAttribute('data-choisi')
  })

  it('un lieu d’une recherche ancienne, sans objet ni ville : la fiche est demandée par son nom seul', async () => {
    const { calls } = fakeApi({ ...routesDuCerveau(tourAvec(TERMINEE)), 'GET /api/map/card': fiches })
    window.location.hash = '#console-ia'
    render(<App />)
    const user = userEvent.setup()
    await poser()
    await screen.findByRole('region', { name: 'Carte : Tour Eiffel' })
    await user.click(screen.getByRole('button', { name: 'Voir la fiche' }))
    await screen.findByRole('heading', { name: 'Tour Eiffel', level: 3 })
    await waitFor(() => expect(calls.some((c) => c.path === '/api/map/card')).toBe(true))
    expect(calls.find((c) => c.path === '/api/map/card')?.query).toBe('?name=Tour+Eiffel')
  })

  it('les points se font attendre : la place de la carte dit ce qu’elle attend et depuis combien de secondes', async () => {
    let repondre: (r: PlacesResult) => void = () => undefined
    const lente = new Promise<PlacesResult>((r) => {
      repondre = r
    })
    fakeApi({ ...routesDuCerveau(tourAvec(PLUSIEURS)), 'GET /api/map/places': () => lente })
    window.location.hash = '#console-ia'
    render(<App />)
    await poser()
    const attente = await screen.findByText('Recherche des hôtels dans Paris sur OpenStreetMap')
    const place = attente.closest('.recherche-lieux-attente') as HTMLElement
    expect(screen.queryByRole('region', { name: 'Carte : hôtels dans Paris' })).toBeNull()
    await waitFor(() => expect(place).toHaveTextContent(/\d+ s$/), { timeout: 2500 })
    repondre(POINTS_HOTELS)
    expect(await screen.findByRole('region', { name: 'Carte : hôtels dans Paris' })).toBeInTheDocument()
    expect(screen.queryByText('Recherche des hôtels dans Paris sur OpenStreetMap')).toBeNull()
  })

  it('OpenStreetMap occupé : le message du serveur et « Réessayer », qui relit les points', async () => {
    let essais = 0
    const occupe = (): Response => new Response(JSON.stringify({ error: { code: 'map_busy', message: 'OpenStreetMap (Overpass) est occupé. Réessaie dans une minute.' } }), { status: 503, headers: { 'Content-Type': 'application/json' } })
    const { calls } = fakeApi({ ...routesDuCerveau(tourAvec(PLUSIEURS)), 'GET /api/map/places': () => (++essais === 1 ? occupe() : POINTS_HOTELS) })
    window.location.hash = '#console-ia'
    render(<App />)
    const user = userEvent.setup()
    await poser()
    const message = await screen.findByText(/OpenStreetMap \(Overpass\) est occupé/)
    expect(message.closest('.message')).toHaveAttribute('data-issue', 'echec')
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByRole('region', { name: 'Carte : hôtels dans Paris' })).toBeInTheDocument()
    expect(screen.queryByText(/est occupé/)).toBeNull()
    const lectures = calls.filter((c) => c.path === '/api/map/places')
    expect(lectures).toHaveLength(2)
    expect(lectures[0]?.headers['x-promethee-token']).toBe(JETON)
    const q = new URLSearchParams(lectures[0]?.query)
    expect(q.get('category')).toBe('hôtels')
    expect(JSON.parse(q.get('where') ?? 'null')).toEqual(HOTELS.request.where)
  })

  it('aucun lieu trouvé : une phrase, sans carte ni tuile', async () => {
    const { calls } = fakeApi({ ...routesDuCerveau(tourAvec(PLUSIEURS)), 'GET /api/map/places': { total: 0, points: [] } })
    window.location.hash = '#console-ia'
    render(<App />)
    await poser()
    expect(lu(await screen.findByText(/^Aucun lieu trouvé/))).toBe('Aucun lieu trouvé pour « hôtels » dans Paris.')
    expect(screen.queryByRole('region', { name: 'Carte : hôtels dans Paris' })).toBeNull()
    expect(calls.filter((c) => c.path.startsWith('/api/map/tile/'))).toEqual([])
  })

  it('autour d’un lieu, un seul trouvé : la phrase au singulier, avec le rayon', async () => {
    const autour: PlaceSet = { label: 'pharmacies', zone: 'Cathédrale Saint-Jean', mode: 'around', radius: 1000, request: { category: 'pharmacies', where: { kind: 'around', lat: 45.7606, lon: 4.8275, radius: 1000 } } }
    const une: PlacesResult = { total: 1, points: [{ name: 'Pharmacie du Vieux Lyon', lat: 45.7609, lon: 4.8272, address: null, osm: 'node/42' }] }
    fakeApi({ ...routesDuCerveau(tourAvec({ ...PLUSIEURS, query: 'pharmacie cathédrale Lyon', places: autour })), 'GET /api/map/places': une })
    window.location.hash = '#console-ia'
    render(<App />)
    await poser()
    const carte = await screen.findByRole('region', { name: 'Carte : pharmacies à moins de 1 000 m de Cathédrale Saint-Jean' })
    const legende = carte.closest('figure')?.querySelector('figcaption') as HTMLElement
    expect(legende.textContent?.replace(/\s+/g, ' ')).toContain('1 pharmacie à moins de 1 000 m de Cathédrale Saint-Jean, d’après OpenStreetMap')
    expect(legende).not.toHaveTextContent('Seuls les')
    expect(within(legende).getByRole('button', { name: 'Voir la liste' })).toBeInTheDocument()
  })

  it('la carte des lieux manque : la note du serveur, sans carte ni tuile', async () => {
    const note = 'Aucun hôtel trouvé dans « Brest » sur OpenStreetMap.'
    const { calls } = fakeApi(routesDuCerveau(tourAvec({ ...PLUSIEURS, places: null, placesNote: note, placeQuery: 'Brest' })))
    window.location.hash = '#console-ia'
    render(<App />)
    await poser()
    const titre = await screen.findByRole('heading', { name: fr('Recherche web : « hôtels Paris »'), level: 2 })
    const recherche = titre.closest('section') as HTMLElement
    expect(lu(await within(recherche).findByText(/Aucun hôtel trouvé/))).toBe(note)
    expect(within(recherche).queryByText(/Lieu introuvable/)).toBeNull()
    expect(within(recherche).queryByRole('region')).toBeNull()
    expect(calls.filter((c) => c.path.startsWith('/api/map/'))).toEqual([])
  })
})

describe('Réglages : la recherche web', () => {
  const routes = { 'GET /api/policy': { items: [] }, 'GET /api/models': { installed: STATUS.models.installed, selected: MODELE } }

  it('dit ce qu’elle fait, montre l’état de SearXNG, et la coupe sur demande', async () => {
    const { calls } = fakeApi({ ...routes, 'PUT /api/settings': (call: Call) => ({ ...SETTINGS, search: { ...SETTINGS.search, ...(call.body as { search: object }).search } }) })
    window.location.hash = '#console-reglages-recherche'
    render(<App />)
    const user = userEvent.setup()
    const titre = await screen.findByRole('heading', { name: 'Recherche web', level: 2 })
    const partie = titre.closest('section') as HTMLElement
    expect(partie).toHaveTextContent('La requête part vers SearXNG, sur cette machine, qui interroge Google, Bing, DuckDuckGo et Brave. La carte d’un lieu vient d’OpenStreetMap.')
    expect(partie).toHaveTextContent('Répond en 9 ms')
    expect(screen.getByRole('navigation', { name: 'Parties des réglages' })).toHaveTextContent('Recherche web')

    const bascule = within(partie).getByRole('switch', { name: 'Chercher sur internet quand une question le demande' })
    expect(bascule).toBeChecked()
    await user.click(bascule)
    await waitFor(() => expect(bascule).not.toBeChecked())
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.body)).toEqual([{ search: { enabled: false } }])
    expect(await screen.findByText('Recherche web désactivée')).toBeInTheDocument()
    expect(partie).toHaveTextContent('Désactivée')
  })

  it('une adresse hors de cette machine : le message du serveur sous le champ', async () => {
    fakeApi({
      ...routes,
      'PUT /api/settings': () => new Response(JSON.stringify({ error: { code: 'invalid_input', message: 'search.url : Adresse locale attendue, par exemple http://127.0.0.1:8888.' } }), { status: 400, headers: { 'Content-Type': 'application/json' } }),
    })
    window.location.hash = '#console-reglages-recherche'
    render(<App />)
    const user = userEvent.setup()
    const champ = await screen.findByRole('textbox', { name: 'Adresse de SearXNG' })
    expect(champ).toHaveValue('http://127.0.0.1:8888')
    await user.clear(champ)
    await user.type(champ, 'http://192.168.1.20:8888')
    const partie = champ.closest('section') as HTMLElement
    await user.click(within(partie).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(champ).toHaveAttribute('aria-invalid', 'true'))
    expect(champ).toHaveAccessibleDescription(expect.stringContaining('Adresse locale attendue, par exemple http://127.0.0.1:8888.'))
    expect(within(partie).getByText('Adresse locale attendue, par exemple http://127.0.0.1:8888.')).toBeInTheDocument()
    // Ce que tu as tapé reste dans le champ, pour le corriger.
    expect(champ).toHaveValue('http://192.168.1.20:8888')
  })

  it('SearXNG injoignable : l’erreur du serveur, qui dit quoi lancer', async () => {
    fakeApi({ ...routes, 'GET /api/status': { ...STATUS, search: { ...STATUS.search, available: false, latencyMs: null, error: 'SearXNG ne répond pas sur http://127.0.0.1:8888. Lance « npm run searxng ».' } } })
    window.location.hash = '#console-reglages-recherche'
    render(<App />)
    const titre = await screen.findByRole('heading', { name: 'Recherche web', level: 2 })
    const partie = titre.closest('section') as HTMLElement
    const message = await within(partie).findByText(/SearXNG ne répond pas/)
    expect(message.closest('.message')).toHaveAttribute('data-issue', 'echec')
    expect(message.closest('.message')).toHaveTextContent('Injoignable. SearXNG ne répond pas sur http://127.0.0.1:8888. Lance « npm run searxng ».')
  })
})

describe('Journal et tableau de bord', () => {
  const ENTREE: JournalEntry = {
    id: 'j1',
    at: AT,
    kind: 'search',
    outcome: 'ok',
    title: 'Recherche web : tour Eiffel adresse',
    detail: '2 sources, lieu : Tour Eiffel',
    data: { query: 'tour Eiffel adresse', place: 'Tour Eiffel', sources: SOURCES.map((s) => s.url), conversation: 'c1', origin: 'console' },
  }

  it('le type « Recherche » : son filtre, son libellé et ses faits', async () => {
    const { calls } = fakeApi({ 'GET /api/journal': { entries: [ENTREE], total: 1 } })
    window.location.hash = '#console-journal'
    render(<App />)
    const user = userEvent.setup()
    const ligne = (await screen.findByRole('button', { name: /^Recherche web.: tour Eiffel adresse$/ })).closest('tr') as HTMLElement
    expect(within(ligne).getByText('Recherche')).toBeInTheDocument()
    expect(within(ligne).getByText('Réussie')).toBeInTheDocument()

    await user.click(within(ligne).getByRole('button'))
    const fiche = document.querySelector('.journal-fiche') as HTMLElement
    expect(within(fiche).getByText('2 sources, lieu : Tour Eiffel')).toBeInTheDocument()
    expect(within(fiche).getByText('Requête').nextElementSibling).toHaveTextContent('tour Eiffel adresse')
    expect(within(fiche).getByText('Lieu').nextElementSibling).toHaveTextContent('Tour Eiffel')
    expect(within(fiche).getByText('Sources').nextElementSibling).toHaveTextContent('toureiffel.paris, fr.wikipedia.org')
    expect(within(fiche).getByText('Origine').nextElementSibling).toHaveTextContent('Console')

    await user.click(within(screen.getByRole('group', { name: 'Type d’entrée' })).getByRole('button', { name: 'Recherche' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/journal' && new URLSearchParams(c.query).get('kind') === 'search')).toBe(true))
  })

  it('le tableau de bord : SearXNG à côté d’Ollama et de PowerShell dans les connexions', async () => {
    fakeApi()
    window.location.hash = '#console'
    const { unmount } = render(<App />)
    await screen.findByRole('group', { name: 'Cerveau' })
    const connexions = screen.getByText('Serveur ↔ SearXNG').closest('dl') as HTMLElement
    expect(within(connexions).getByText('Serveur ↔ Ollama')).toBeInTheDocument()
    expect(screen.getByText('Serveur ↔ SearXNG').nextElementSibling).toHaveTextContent('9 ms')
    unmount()

    fakeApi({ 'GET /api/status': { ...STATUS, search: { enabled: false, url: 'http://127.0.0.1:8888', available: false, latencyMs: null, error: null } } })
    render(<App />)
    await screen.findByRole('group', { name: 'Cerveau' })
    expect(screen.getByText('Serveur ↔ SearXNG').nextElementSibling).toHaveTextContent('recherche désactivée')
  })
})

describe('ronds des lieux', () => {
  it('rapetissent quand les lieux sont nombreux (essai réel : 1 744 hôtels faisaient une tache sur Paris)', () => {
    expect([1, 100, 101, 500, 501, 1744].map(rayonDesLieux)).toEqual([5, 5, 4, 4, 3, 3])
  })
})
