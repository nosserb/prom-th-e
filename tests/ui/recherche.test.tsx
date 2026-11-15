/**
 * Recherche web et carte dans la console (.equipe/recherche/CONTRAT.md, §4 et §5) : un tour du Cerveau avec recherche, ses trois
 * états, ses sources et leurs renvois dans la réponse, la carte et ses tuiles lues avec le jeton, puis les Réglages, le journal
 * et le tableau de bord. Aucune requête ne quitte le faux serveur : les tuiles sont des réponses de test.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrainEvent, ChatMessage, Conversation, JournalEntry, Place, WebSearch, WebSource } from '@shared/types.ts'
import App from '@/App.tsx'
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
