/**
 * Le savoir local dans la console (shared/types.ts, PageRead, KnowledgeExtract, Recall, KnowledgePage) : la lecture des pages sous
 * une recherche du Cerveau, les pages retenues avant et relues, numérotées après les sources, le tour qui relit le savoir sans
 * chercher, la page Savoir (liste, recherche, lecture, oubli d'une page, oubli de tout, état vide), l'interrupteur des Réglages et
 * l'entrée du journal. Aucune requête ne quitte le faux serveur.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrainEvent, ChatMessage, Conversation, JournalEntry, KnowledgeExtract, KnowledgePage, PageRead, Settings, WebSearch, WebSource } from '@shared/types.ts'
import App from '@/App.tsx'
import { fr } from '@/lib/format.ts'
import { SETTINGS, fakeApi, ndjson, savoirFactice } from './fakeApi.ts'

const AT = '2026-11-15T10:00:00.000Z'
const MODELE = 'promethee:latest'
const CONVERSATION: Conversation = { id: 'c1', title: '', model: MODELE, createdAt: AT, updatedAt: AT, messages: [] }
const QUESTION: ChatMessage = { id: 'u1', role: 'user', content: 'Quelle est la hauteur de la tour Eiffel ?', at: AT }

const SOURCES: WebSource[] = [
  { n: 1, title: 'La tour Eiffel, site officiel', url: 'https://www.toureiffel.paris/fr', snippet: 'Monument de Paris.', engines: ['google'], publishedDate: null },
  { n: 2, title: 'Tour Eiffel, Wikipédia', url: 'https://fr.wikipedia.org/wiki/Tour_Eiffel', snippet: 'Tour de fer puddlé de 330 mètres.', engines: ['brave'], publishedDate: null },
  { n: 3, title: 'Visiter la tour Eiffel', url: 'https://www.sortiraparis.com/tour-eiffel', snippet: 'Horaires et tarifs.', engines: ['bing'], publishedDate: null },
]
const RECHERCHE: WebSearch = { query: 'hauteur tour Eiffel', state: 'done', sources: SOURCES, placeQuery: null, place: null, error: null, durationMs: 900 }
const EN_LECTURE: PageRead[] = SOURCES.map((s) => ({ n: s.n, url: s.url, state: 'reading', title: null, chars: 0, error: null }))
const LUES: PageRead[] = [
  { n: 1, url: SOURCES[0]!.url, state: 'learned', title: 'La tour Eiffel', chars: 12_400, error: null },
  { n: 2, url: SOURCES[1]!.url, state: 'known', title: 'Tour Eiffel', chars: 48_000, error: null },
  { n: 3, url: SOURCES[2]!.url, state: 'failed', title: null, chars: 0, error: 'La page dépasse 2 Mo.' },
]
const extrait = (over: Partial<KnowledgeExtract> & Pick<KnowledgeExtract, 'n' | 'pageId' | 'url' | 'title' | 'host'>): KnowledgeExtract => ({
  learnedAt: '2026-11-03T09:00:00.000Z',
  fresh: false,
  text: 'La tour mesure 330 mètres avec ses antennes.',
  ...over,
})
const FRAIS = extrait({ n: 1, pageId: 'p1', url: SOURCES[0]!.url, title: 'La tour Eiffel', host: 'toureiffel.paris', fresh: true, learnedAt: AT })
const MEMOIRE = extrait({ n: 4, pageId: 'p9', url: 'https://www.paris.fr/pages/la-tour-eiffel', title: 'La tour Eiffel, Ville de Paris', host: 'paris.fr' })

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

const routesDuCerveau = (send: () => Response) => ({
  'GET /api/brain/conversations': { conversations: [] },
  'GET /api/tui/sessions': { sessions: [] },
  'POST /api/brain/conversations': CONVERSATION,
  'POST /api/brain/conversations/c1/send': send,
})

/** Ouvre le Cerveau et envoie la question. */
async function poser(): Promise<void> {
  const user = userEvent.setup()
  const champ = await screen.findByRole('textbox', { name: 'Message pour Prométhée' })
  await waitFor(() => expect(champ).toBeEnabled())
  await user.type(champ, `${QUESTION.content}{Enter}`)
}

/** Le bouton qui confirme ne répond qu'une fois armé, à la fin de l'entrée du dialogue (240 ms). */
const arme = async (button: HTMLElement): Promise<HTMLElement> => {
  await waitFor(() => expect(button).toHaveAttribute('data-arme'))
  return button
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Cerveau : les pages lues après une recherche', () => {
  it('« Lecture de 3 pages… », puis retenue, déjà dans le savoir, non lue avec sa raison ; la page retenue avant suit les sources et la réponse la cite', async () => {
    const f = flux()
    fakeApi(routesDuCerveau(() => f.response))
    window.location.hash = '#console-ia'
    render(<App />)
    await poser()

    f.envoyer({ type: 'message', message: QUESTION })
    f.envoyer({ type: 'message', message: porteur({ ...RECHERCHE, state: 'running', sources: [], durationMs: null }) })
    const titre = await screen.findByRole('heading', { name: fr('Recherche web : « hauteur tour Eiffel »'), level: 2 })
    const recherche = titre.closest('section') as HTMLElement

    f.envoyer({ type: 'search', messageId: 's1', search: { ...RECHERCHE, pages: EN_LECTURE } })
    const lecture = await within(recherche).findByText('Lecture de 3 pages…')
    expect(lecture.closest('[role="status"]')).not.toBeNull()
    expect(within(recherche).queryByRole('list', { name: 'Pages lues pour le savoir' })).toBeNull()
    expect(within(recherche).getByText('3 sources')).toBeInTheDocument()

    f.envoyer({ type: 'search', messageId: 's1', search: { ...RECHERCHE, pages: LUES, extracts: [FRAIS, MEMOIRE] } })
    const pages = await within(recherche).findByRole('list', { name: 'Pages lues pour le savoir' })
    expect(within(recherche).queryByText('Lecture de 3 pages…')).toBeNull()
    const rangees = within(pages).getAllByRole('listitem')
    expect(rangees.map((li) => li.getAttribute('data-etat'))).toEqual(['learned', 'known', 'failed'])
    expect(rangees[0]).toHaveTextContent(/toureiffel\.paris.*Retenue, 12.400 caractères/)
    expect(rangees[1]).toHaveTextContent('fr.wikipedia.orgDéjà dans le savoir')
    expect(rangees[2]).toHaveTextContent('Non lue : La page dépasse 2 Mo.')
    expect(rangees[2]?.querySelector('[data-issue="echec"]')).not.toBeNull()
    expect(within(recherche).getByRole('link', { name: 'Voir le savoir' })).toHaveAttribute('href', '#console-savoir')

    // La page retenue lors d'une recherche précédente suit les trois sources, avec son numéro ; la page lue à l'instant n'est pas
    // ajoutée une seconde fois.
    expect(within(recherche).getByText('1 page relue dans le savoir')).toBeInTheDocument()
    const sources = within(recherche).getByRole('list', { name: 'Sources' })
    const lignes = within(sources).getAllByRole('listitem')
    expect(lignes.map((li) => li.getAttribute('value'))).toEqual(['1', '2', '3', '4'])
    const memoire = lignes[3] as HTMLElement
    expect(memoire).toHaveTextContent('paris.fr')
    expect(memoire).toHaveTextContent('déjà lue le 3 nov. 2026')
    expect(memoire).toHaveTextContent('La tour mesure 330 mètres avec ses antennes.')
    const lien = within(memoire).getByRole('link', { name: 'La tour Eiffel, Ville de Paris' })
    expect(lien).toHaveAttribute('href', MEMOIRE.url)
    expect(lien).toHaveAttribute('target', '_blank')
    expect(lien).toHaveAttribute('rel', 'noopener noreferrer')

    f.envoyer({ type: 'message', message: reponse('Elle mesure 330 m [2], antennes comprises [4].') })
    f.envoyer({ type: 'done' })
    f.fermer()
    const renvoi = await screen.findByRole('link', { name: /^4, source paris\.fr/ })
    expect(renvoi).toHaveAttribute('href', MEMOIRE.url)
    expect(screen.getByRole('link', { name: /^2, source fr\.wikipedia\.org/ })).toHaveAttribute('href', SOURCES[1]!.url)
  })

  it('le tour coupé pendant la lecture : « Lecture des pages interrompue. », sans marque en cours', async () => {
    fakeApi(
      routesDuCerveau(() =>
        ndjson([
          { type: 'message', message: QUESTION },
          { type: 'message', message: porteur(RECHERCHE) },
          { type: 'search', messageId: 's1', search: { ...RECHERCHE, pages: EN_LECTURE } },
          { type: 'done' },
        ]),
      ),
    )
    window.location.hash = '#console-ia'
    render(<App />)
    await poser()
    const ligne = await screen.findByText('Lecture des pages interrompue.')
    expect(ligne.parentElement?.querySelector('[data-issue="neutre"]')).not.toBeNull()
    expect(ligne.parentElement?.querySelector('[data-issue="en-cours"]')).toBeNull()
  })

  it('l’apprentissage coupé : ni lecture ni pages, la recherche reste comme avant', async () => {
    fakeApi(
      routesDuCerveau(() =>
        ndjson([
          { type: 'message', message: QUESTION },
          { type: 'message', message: porteur(RECHERCHE) },
          { type: 'message', message: reponse('Elle mesure 330 m [2].') },
          { type: 'done' },
        ]),
      ),
    )
    window.location.hash = '#console-ia'
    render(<App />)
    await poser()
    const titre = await screen.findByRole('heading', { name: fr('Recherche web : « hauteur tour Eiffel »'), level: 2 })
    const recherche = titre.closest('section') as HTMLElement
    expect(within(within(recherche).getByRole('list', { name: 'Sources' })).getAllByRole('listitem')).toHaveLength(3)
    expect(within(recherche).queryByRole('list', { name: 'Pages lues pour le savoir' })).toBeNull()
    expect(within(recherche).queryByText(/Lecture de/)).toBeNull()
    expect(within(recherche).queryByText(/relue dans le savoir/)).toBeNull()
  })
})

describe('Cerveau : un tour qui relit le savoir sans chercher', () => {
  const PASSAGES: KnowledgeExtract[] = [
    extrait({ n: 1, pageId: 'p1', url: SOURCES[0]!.url, title: 'La tour Eiffel', host: 'toureiffel.paris' }),
    extrait({ n: 2, pageId: 'p2', url: SOURCES[1]!.url, title: 'Tour Eiffel, Wikipédia', host: 'fr.wikipedia.org', learnedAt: '2026-11-10T08:00:00.000Z', text: 'Construite pour l’Exposition universelle de 1889.' }),
    // Un second passage de la même page, même numéro : une seule rangée.
    extrait({ n: 2, pageId: 'p2', url: SOURCES[1]!.url, title: 'Tour Eiffel, Wikipédia', host: 'fr.wikipedia.org', text: 'Gustave Eiffel en a dirigé la construction.' }),
  ]

  it('« Relu dans le savoir de Prométhée » : les pages relues, numérotées, et les renvois de la réponse', async () => {
    const porteurDuRappel: ChatMessage = { id: 'r1', role: 'assistant', content: '', at: AT, model: MODELE }
    fakeApi(
      routesDuCerveau(() =>
        ndjson([
          { type: 'message', message: QUESTION },
          { type: 'message', message: porteurDuRappel },
          { type: 'recall', messageId: 'r1', recall: { query: 'hauteur tour Eiffel', extracts: PASSAGES } },
          { type: 'message', message: reponse('Elle mesure 330 m [1] et date de 1889 [2].') },
          { type: 'done' },
        ]),
      ),
    )
    window.location.hash = '#console-ia'
    render(<App />)
    await poser()
    const titre = await screen.findByRole('heading', { name: 'Relu dans le savoir de Prométhée', level: 2 })
    const rappel = titre.closest('section') as HTMLElement
    expect(within(rappel).getByText('2 pages relues')).toBeInTheDocument()
    expect(within(rappel).getByRole('link', { name: 'Voir le savoir' })).toHaveAttribute('href', '#console-savoir')
    const lignes = within(within(rappel).getByRole('list', { name: 'Pages relues' })).getAllByRole('listitem')
    expect(lignes.map((li) => li.getAttribute('value'))).toEqual(['1', '2'])
    expect(lignes[1]).toHaveTextContent('fr.wikipedia.org')
    expect(lignes[1]).toHaveTextContent('lue le 10 nov. 2026')
    expect(lignes[1]).toHaveTextContent('Construite pour l’Exposition universelle de 1889.')
    const lien = within(lignes[1] as HTMLElement).getByRole('link', { name: 'Tour Eiffel, Wikipédia' })
    expect(lien).toHaveAttribute('href', SOURCES[1]!.url)
    expect(lien).toHaveAttribute('rel', 'noopener noreferrer')

    expect(await screen.findByRole('link', { name: /^1, source toureiffel\.paris/ })).toHaveAttribute('href', SOURCES[0]!.url)
    expect(screen.getByRole('link', { name: /^2, source fr\.wikipedia\.org/ })).toHaveAttribute('href', SOURCES[1]!.url)
    // Le message qui porte le rappel n'a pas de texte : ce n'est pas « Réflexion du modèle ».
    expect(screen.queryByText('Réflexion du modèle')).toBeNull()
  })
})

// ------------------------------------------------------------------ La page Savoir

const page = (over: Partial<KnowledgePage> & Pick<KnowledgePage, 'id' | 'url' | 'host' | 'title'>): KnowledgePage => ({
  learnedAt: '2026-11-12T10:00:00.000Z',
  usedAt: null,
  uses: 0,
  chars: 9_200,
  query: 'hauteur tour Eiffel',
  ...over,
})
const RETENUES = [
  { page: page({ id: 'p1', url: SOURCES[0]!.url, host: 'toureiffel.paris', title: 'La tour Eiffel', uses: 3, usedAt: AT }), text: 'La tour Eiffel mesure 330 mètres.\n\nElle a été construite par Gustave Eiffel.' },
  { page: page({ id: 'p2', url: SOURCES[1]!.url, host: 'fr.wikipedia.org', title: 'Tour Eiffel, Wikipédia', uses: 1 }), text: 'Tour de fer puddlé de 330 mètres de hauteur.' },
  { page: page({ id: 'p3', url: 'https://www.service-public.fr/particuliers/vosdroits/F1234', host: 'service-public.fr', title: 'Carte d’identité', query: 'renouveler carte identité' }), text: 'La carte nationale d’identité est valable 15 ans.' },
]

describe('La page Savoir', () => {
  it('son titre, ce qu’elle est, la taille du savoir et la liste des pages', async () => {
    fakeApi(savoirFactice(RETENUES))
    window.location.hash = '#console-savoir'
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Savoir', level: 1 })).toBeInTheDocument()
    // La place dans le menu est vérifiée par ossature.test.tsx, qui ouvre la barre latérale.
    await waitFor(() => expect(document.title).toBe('Savoir · Prométhée'))
    expect(screen.getByText(/Le modèle lui-même ne change pas/)).toHaveTextContent('avant de répondre, il relit les passages de ces pages qui collent à ta question')
    expect(screen.getByRole('link', { name: 'Régler l’apprentissage' })).toHaveAttribute('href', '#console-reglages-recherche')

    const liste = await screen.findByRole('list', { name: 'Pages retenues' })
    expect(screen.getByText(/^3 pages, /)).toHaveTextContent(/^3 pages, 27.600 caractères de texte, .+ sur le disque$/)
    const lignes = within(liste).getAllByRole('listitem')
    expect(lignes).toHaveLength(3)
    const premiere = lignes[0] as HTMLElement
    expect(within(premiere).getByRole('button', { name: 'La tour Eiffel' })).toHaveAttribute('aria-haspopup', 'dialog')
    expect(premiere).toHaveTextContent('toureiffel.paris')
    expect(premiere).toHaveTextContent('lue le 12 nov. 2026')
    expect(premiere).toHaveTextContent('relue 3 fois')
    expect(premiere).toHaveTextContent('Recherche : « hauteur tour Eiffel »')
    expect(lignes[1]).toHaveTextContent('relue une fois')
    expect(lignes[2]).toHaveTextContent('jamais relue')
    const ouvrir = within(premiere).getByRole('link', { name: 'Ouvrir La tour Eiffel' })
    expect(ouvrir).toHaveAttribute('href', SOURCES[0]!.url)
    expect(ouvrir).toHaveAttribute('target', '_blank')
    expect(ouvrir).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('la recherche passe au serveur, dit combien de pages sur combien, et « Effacer la recherche » quand rien ne correspond', async () => {
    const { calls } = fakeApi(savoirFactice(RETENUES))
    window.location.hash = '#console-savoir'
    render(<App />)
    const user = userEvent.setup()
    const liste = await screen.findByRole('list', { name: 'Pages retenues' })
    const champ = screen.getByRole('searchbox', { name: 'Chercher dans le savoir' })

    await user.type(champ, 'identité')
    await waitFor(() => expect(within(liste).getAllByRole('listitem')).toHaveLength(1))
    expect(within(liste).getByRole('button', { name: 'Carte d’identité' })).toBeInTheDocument()
    expect(screen.getByText('1 page sur 3')).toHaveAttribute('role', 'status')
    expect(calls.some((c) => c.path === '/api/savoir' && new URLSearchParams(c.query).get('q') === 'identité')).toBe(true)
    // Le savoir garde sa taille entière pendant la recherche.
    expect(screen.getByText(/^3 pages, /)).toBeInTheDocument()

    await user.clear(champ)
    await user.type(champ, 'zeppelin')
    expect(await screen.findByText(/Aucune page retenue ne contient/)).toHaveTextContent('Aucune page retenue ne contient « zeppelin ».')
    await user.click(screen.getByRole('button', { name: 'Effacer la recherche' }))
    expect(champ).toHaveValue('')
    expect(champ).toHaveFocus()
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Pages retenues' })).getAllByRole('listitem')).toHaveLength(3))
  })

  it('le titre ouvre le texte retenu, en paragraphes, avec le lien vers la page d’origine', async () => {
    const { calls } = fakeApi(savoirFactice(RETENUES))
    window.location.hash = '#console-savoir'
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'La tour Eiffel' }))
    const fenetre = await screen.findByRole('dialog', { name: 'La tour Eiffel' })
    expect(await within(fenetre).findByText('La tour Eiffel mesure 330 mètres.')).toBeInTheDocument()
    expect(within(fenetre).getByText('Elle a été construite par Gustave Eiffel.').tagName).toBe('P')
    expect(fenetre).toHaveTextContent('toureiffel.paris · lue le 12 nov. 2026')
    const origine = within(fenetre).getByRole('link', { name: 'Ouvrir la page d’origine' })
    expect(origine).toHaveAttribute('href', SOURCES[0]!.url)
    expect(origine).toHaveAttribute('rel', 'noopener noreferrer')
    expect(calls.some((c) => c.method === 'GET' && c.path === '/api/savoir/p1')).toBe(true)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('« Oublier » une page, après confirmation : elle part de la liste et le focus revient au champ de recherche', async () => {
    const { calls } = fakeApi(savoirFactice(RETENUES))
    window.location.hash = '#console-savoir'
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Oublier Tour Eiffel, Wikipédia' }))
    const dialogue = await screen.findByRole('alertdialog', { name: fr('Oublier cette page ?') })
    expect(dialogue).toHaveTextContent('Tour Eiffel, Wikipédia')
    expect(dialogue).toHaveTextContent('Prométhée ne la relira plus')
    await user.click(await arme(within(dialogue).getByRole('button', { name: 'Oublier' })))

    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Pages retenues' })).getAllByRole('listitem')).toHaveLength(2))
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual(['/api/savoir/p2'])
    expect(screen.queryByRole('button', { name: 'Tour Eiffel, Wikipédia' })).toBeNull()
    expect(screen.getByText(/^2 pages, /)).toBeInTheDocument()
    expect(await screen.findByText('Page oubliée')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('searchbox', { name: 'Chercher dans le savoir' })).toHaveFocus())
  })

  it('« Tout oublier » dit combien de pages partent, puis l’état vide, le focus sur le titre', async () => {
    const { calls } = fakeApi(savoirFactice(RETENUES))
    window.location.hash = '#console-savoir'
    render(<App />)
    const user = userEvent.setup()
    await screen.findByRole('list', { name: 'Pages retenues' })
    await user.click(screen.getByRole('button', { name: 'Tout oublier' }))
    const dialogue = await screen.findByRole('alertdialog', { name: fr('Tout oublier ?') })
    expect(dialogue).toHaveTextContent('Les 3 pages retenues')
    await user.click(await arme(within(dialogue).getByRole('button', { name: 'Tout oublier' })))

    expect(await screen.findByText(/^Rien de retenu pour l’instant/)).toHaveTextContent('Rien de retenu pour l’instant. Les pages lues après une recherche web arrivent ici.')
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual(['/api/savoir'])
    expect(screen.queryByRole('button', { name: 'Tout oublier' })).toBeNull()
    expect(screen.queryByRole('searchbox')).toBeNull()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Savoir', level: 1 })).toHaveFocus())
  })

  it('vide : la phrase de l’état vide, ni champ ni « Tout oublier »', async () => {
    fakeApi()
    window.location.hash = '#console-savoir'
    render(<App />)
    expect(await screen.findByText(/^Rien de retenu pour l’instant/)).toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Tout oublier' })).toBeNull()
    expect(screen.queryByRole('list', { name: 'Pages retenues' })).toBeNull()
  })

  it('l’apprentissage coupé : la page le dit, et le savoir reste lisible', async () => {
    fakeApi({ ...savoirFactice(RETENUES), 'GET /api/settings': { ...SETTINGS, search: { ...SETTINGS.search, learn: false } } })
    window.location.hash = '#console-savoir'
    render(<App />)
    expect(await screen.findByText(/^L’apprentissage est coupé/)).toHaveTextContent('aucune page n’est plus retenue, et ce savoir n’est plus relu')
    expect(await screen.findByRole('list', { name: 'Pages retenues' })).toBeInTheDocument()
  })
})

describe('Réglages et journal', () => {
  it('« Apprendre des pages lues » : ce qu’il fait, ce que voient les sites, son enregistrement et le lien vers le savoir', async () => {
    let reglages: Settings = SETTINGS
    const { calls } = fakeApi({
      'GET /api/settings': () => reglages,
      'PUT /api/settings': (call) => {
        const patch = call.body as { search?: Partial<Settings['search']> }
        reglages = { ...reglages, search: { ...reglages.search, ...patch.search } }
        return reglages
      },
    })
    window.location.hash = '#console-reglages-recherche'
    render(<App />)
    const user = userEvent.setup()
    const bascule = await screen.findByRole('switch', { name: 'Apprendre des pages lues' })
    expect(bascule).toBeChecked()
    expect(bascule).toHaveAccessibleDescription(/lit en entier les 3 premières pages et garde leur texte dans data\/savoir\.db/)
    expect(bascule).toHaveAccessibleDescription(/Ces sites voient ton adresse IP, comme quand tu les ouvres\./)
    const partie = bascule.closest('section') as HTMLElement
    expect(within(partie).getByRole('link', { name: 'Voir le savoir' })).toHaveAttribute('href', '#console-savoir')

    await user.click(bascule)
    await waitFor(() => expect(bascule).not.toBeChecked())
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.body)).toEqual([{ search: { learn: false } }])
    expect(await screen.findByText('Apprentissage coupé')).toBeInTheDocument()
  })

  it('le journal : une entrée « Pages lues » de type Recherche, avec sa requête', async () => {
    const entree: JournalEntry = {
      id: 'j2',
      at: AT,
      kind: 'search',
      outcome: 'ok',
      title: 'Pages lues : toureiffel.paris, fr.wikipedia.org',
      detail: '1 page retenue, 1 déjà dans le savoir, 1 non lue',
      data: { query: 'hauteur tour Eiffel', sources: SOURCES.map((s) => s.url), conversation: 'c1', origin: 'console' },
    }
    fakeApi({ 'GET /api/journal': { entries: [entree], total: 1 } })
    window.location.hash = '#console-journal'
    render(<App />)
    const user = userEvent.setup()
    const bouton = await screen.findByRole('button', { name: /^Pages lues.: toureiffel\.paris, fr\.wikipedia\.org$/ })
    const ligne = bouton.closest('tr') as HTMLElement
    expect(within(ligne).getByText('Recherche')).toBeInTheDocument()
    expect(within(ligne).getByText('Réussie')).toBeInTheDocument()
    await user.click(bouton)
    const fiche = document.querySelector('.journal-fiche') as HTMLElement
    expect(within(fiche).getByText('1 page retenue, 1 déjà dans le savoir, 1 non lue')).toBeInTheDocument()
    expect(within(fiche).getByText('Requête').nextElementSibling).toHaveTextContent('hauteur tour Eiffel')
    expect(within(fiche).getByText('Sources').nextElementSibling).toHaveTextContent('toureiffel.paris, fr.wikipedia.org, sortiraparis.com')
  })
})
