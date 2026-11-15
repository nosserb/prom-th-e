/**
 * Un tour du Cerveau avec recherche web et carte, dans le vrai navigateur, contre le vrai serveur de test (port 4399).
 * Le modèle, SearXNG et OpenStreetMap sont simulés par page.route : l'état de la plateforme, la conversation, le flux NDJSON
 * du tour et les tuiles de la carte. Aucune requête ne part vers SearXNG ni vers OpenStreetMap, et /api/status ne passe pas
 * au serveur (il interrogerait SearXNG pour en donner l'état).
 * Vérifié : la requête, l'issue, les sources et leurs renvois, la carte (tuiles demandées avec le jeton, posées en URL blob:
 * sous la CSP de la console), l'attribution, la molette qui ne zoome qu'après un clic dans la carte, et rien qui déborde à
 * 390 px. Aucune erreur dans la console du navigateur.
 */
import { expect, test, type Page, type Request, type Route } from '@playwright/test'
import type { BrainEvent, ChatMessage, Conversation, PlatformStatus, Place, WebSearch, WebSource } from '../../shared/types.ts'

const AT = '2026-11-15T10:00:00.000Z'
const MODELE = 'promethee:latest'
const ID = 'c-e2e-recherche'

const STATUS: PlatformStatus = {
  server: { version: '2.0.0', startedAt: AT, listen: '127.0.0.1:4399', dataDir: 'test-results/donnees-e2e' },
  tui: { linked: false, lastAt: null, actions: 0 },
  ollama: { available: true, version: '0.40.16', latencyMs: 12, error: null, baseUrl: 'http://127.0.0.1:11434' },
  models: {
    installed: [{ name: MODELE, family: 'qwen3', parameterSize: '8.19B', quantization: 'Q4_K_M', contextLength: 32768, sizeBytes: 5_027_785_798, capabilities: ['completion', 'tools'], modifiedAt: AT }],
    loaded: [],
    selected: MODELE,
  },
  search: { enabled: true, url: 'http://127.0.0.1:8888', available: true, latencyMs: 9, error: null },
  engine: { available: true, version: '5.1.26100.9818', codePage: 850, constrained: true, running: 0, timeoutSec: 120, error: null },
  policy: { read: 131, sensitive: 21, destructive: 40, forbidden: 63, custom: 0, targets: 0 },
  stats: { days: [], executed: 0, refused: 0, failed: 0, audits: 0, aiReplies: 0, speeds: [], findings: { critical: 0, high: 0, medium: 0, low: 0, info: 0 } },
  recent: [],
  alerts: [],
  audits: [],
}

const LIEU: Place = {
  name: 'Tour Eiffel',
  address: '5 Avenue Anatole France, 75007 Paris, France',
  lat: 48.8582599,
  lon: 2.2945006,
  bbox: [48.8574753, 48.8590453, 2.2933119, 2.2956897],
  osmUrl: 'https://www.openstreetmap.org/way/5013364',
}
const SOURCES: WebSource[] = [
  { n: 1, title: 'La tour Eiffel, site officiel', url: 'https://www.toureiffel.paris/fr', snippet: 'Monument de Paris, au bord de la Seine, dans le 7e arrondissement.', engines: ['google', 'bing'], publishedDate: null },
  { n: 2, title: 'Tour Eiffel, Wikipédia', url: 'https://fr.wikipedia.org/wiki/Tour_Eiffel', snippet: 'Tour de fer puddlé de 330 mètres de hauteur, située à l’extrémité nord-ouest du parc du Champ-de-Mars.', engines: ['brave'], publishedDate: '2026-10-02T00:00:00Z' },
]
const RECHERCHE: WebSearch = { query: 'tour Eiffel adresse', state: 'running', sources: [], placeQuery: 'Tour Eiffel, Paris', place: null, error: null, durationMs: null }
const QUESTION = 'Où se trouve la tour Eiffel ?'
const REPONSE = 'La tour Eiffel est au 5 avenue Anatole France, dans le 7e arrondissement de Paris [1], au bord du Champ-de-Mars [2].'

const question: ChatMessage = { id: 'u1', role: 'user', content: QUESTION, at: AT }
const porteur = (search: WebSearch): ChatMessage => ({ id: 's1', role: 'assistant', content: '', at: AT, model: MODELE, search })
const reponse: ChatMessage = { id: 'a1', role: 'assistant', content: REPONSE, at: AT, model: MODELE }
const TERMINEE: WebSearch = { ...RECHERCHE, state: 'done', sources: SOURCES, place: LIEU, durationMs: 1240 }

/** Le tour tel que le serveur l'enverrait (CONTRAT.md §4) : ta question, le message de la recherche, son issue, la réponse. */
const TOUR: BrainEvent[] = [
  { type: 'message', message: question },
  { type: 'message', message: porteur(RECHERCHE) },
  { type: 'search', messageId: 's1', search: TERMINEE },
  { type: 'message', message: { ...reponse, content: '' } },
  { type: 'token', messageId: 'a1', text: REPONSE },
  { type: 'message', message: reponse },
  { type: 'done' },
]

/** Une tuile : une image PNG de 1 × 1, étirée par Leaflet. */
const TUILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

interface Tuile {
  z: number
  jeton: string | undefined
}

/** Simule le modèle, SearXNG et OpenStreetMap. Le reste (session, dossier du moteur, sessions de la TUI) va au serveur de test. */
async function simuler(page: Page): Promise<{ tuiles: Tuile[]; envois: unknown[] }> {
  const tuiles: Tuile[] = []
  const envois: unknown[] = []
  let creee = false
  const conversation = (): Conversation => ({ id: ID, title: QUESTION, model: MODELE, createdAt: AT, updatedAt: AT, messages: creee ? [question, porteur(TERMINEE), reponse] : [] })
  const json = (route: Route, body: unknown): Promise<void> => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })

  await page.route('**/api/**', async (route) => {
    const req = route.request()
    const { pathname } = new URL(req.url())
    const cle = `${req.method()} ${pathname}`
    if (cle === 'GET /api/status') return json(route, STATUS)
    if (cle === 'GET /api/brain/conversations') return json(route, { conversations: creee ? [{ id: ID, title: QUESTION, model: MODELE, updatedAt: AT, count: 3 }] : [] })
    if (cle === 'POST /api/brain/conversations') return json(route, conversation())
    if (cle === `GET /api/brain/conversations/${ID}`) return json(route, conversation())
    if (cle === `POST /api/brain/conversations/${ID}/send`) {
      envois.push(req.postDataJSON())
      creee = true
      return route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: TOUR.map((e) => JSON.stringify(e)).join('\n') + '\n' })
    }
    const tuile = /^GET \/api\/map\/tile\/(\d+)\/(\d+)\/(\d+)$/.exec(cle)
    if (tuile) {
      tuiles.push({ z: Number(tuile[1]), jeton: req.headers()['x-promethee-token'] })
      return route.fulfill({ status: 200, contentType: 'image/png', body: TUILE })
    }
    if (pathname.startsWith('/api/brain/') || pathname.startsWith('/api/map/') || pathname.startsWith('/api/search')) return route.abort()
    return route.fallback()
  })
  return { tuiles, envois }
}

/** Les erreurs de la console du navigateur (une violation de la CSP en est une), et toute requête qui quitte la machine. */
function surveiller(page: Page): { erreurs: string[]; dehors: string[] } {
  const erreurs: string[] = []
  const dehors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') erreurs.push(msg.text())
  })
  page.on('pageerror', (err) => erreurs.push(`exception : ${err.message}`))
  page.on('request', (req: Request) => {
    const url = new URL(req.url())
    if (url.protocol !== 'blob:' && url.protocol !== 'data:' && url.host !== '127.0.0.1:4399') dehors.push(req.url())
  })
  return { erreurs, dehors }
}

async function poser(page: Page): Promise<void> {
  await page.goto('/#console-ia')
  const champ = page.getByRole('textbox', { name: 'Message pour Prométhée' })
  await expect(champ).toBeEnabled()
  await champ.fill(QUESTION)
  await champ.press('Enter')
}

test('cerveau : un tour avec recherche web, ses sources et la carte du lieu', async ({ page, request }) => {
  const { token } = (await (await request.get('/api/session')).json()) as { token: string }
  const { erreurs, dehors } = surveiller(page)
  const { tuiles, envois } = await simuler(page)
  await poser(page)

  const recherche = page.locator('section.recherche')
  await expect(recherche.getByRole('heading', { level: 2 })).toHaveText('Recherche web : « tour Eiffel adresse »')
  await expect(recherche.locator('.recherche-etat')).toContainText('Réussie')
  await expect(recherche.locator('.recherche-etat')).toContainText('2 sources')
  await expect(recherche.locator('.recherche-etat')).toContainText('1,2 s')
  expect(envois).toEqual([{ text: QUESTION }])

  // Les sources, numérotées comme les renvois de la réponse.
  const sources = recherche.getByRole('list', { name: 'Sources' }).getByRole('listitem')
  await expect(sources).toHaveCount(2)
  const titre = sources.first().getByRole('link', { name: 'La tour Eiffel, site officiel' })
  await expect(titre).toHaveAttribute('href', 'https://www.toureiffel.paris/fr')
  await expect(titre).toHaveAttribute('target', '_blank')
  await expect(titre).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(sources.nth(1)).toContainText('fr.wikipedia.org')
  const renvoi = page.locator('.markdown-renvoi').first()
  await expect(renvoi).toHaveAttribute('href', 'https://www.toureiffel.paris/fr')
  await expect(page.locator('.markdown-renvoi')).toHaveCount(2)

  // La carte : les tuiles passent par le serveur local, avec le jeton, et sont posées en URL blob: (CSP : img-src blob:).
  const carte = recherche.getByRole('region', { name: 'Carte : Tour Eiffel' })
  await carte.scrollIntoViewIfNeeded()
  await expect(carte).toBeVisible()
  await expect(carte.locator('img.leaflet-tile-loaded').first()).toBeVisible()
  await expect(carte.locator('img.leaflet-tile-loaded').first()).toHaveAttribute('src', /^blob:/)
  await expect(carte.locator('.carte-repere')).toBeVisible()
  expect(tuiles.length).toBeGreaterThan(0)
  expect(tuiles.every((t) => t.jeton === token)).toBe(true)
  // Le cadre de la tour permettrait de zoomer plus près, le cadrage s'arrête à 16 pour garder les rues autour (Carte.tsx).
  const zoomInitial = tuiles[0]?.z ?? 0
  expect(zoomInitial).toBe(16)
  expect(new Set(tuiles.map((t) => t.z))).toEqual(new Set([zoomInitial]))

  const droits = recherche.getByRole('link', { name: 'les contributeurs d’OpenStreetMap' })
  await expect(droits).toBeVisible()
  await expect(droits).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright')
  await expect(recherche.locator('figcaption')).toContainText('5 Avenue Anatole France, 75007 Paris, France')
  await expect(recherche.getByRole('link', { name: 'Ouvrir dans OpenStreetMap' })).toHaveAttribute('href', LIEU.osmUrl)

  // La molette ne zoome pas tant que tu n'as pas cliqué dans la carte : elle fait défiler la page.
  const boite = await carte.boundingBox()
  if (!boite) throw new Error('La carte n’a pas de boîte.')
  await page.mouse.move(boite.x + boite.width / 2, boite.y + boite.height / 2)
  await page.mouse.wheel(0, -240)
  await page.waitForTimeout(600)
  expect(tuiles.filter((t) => t.z !== zoomInitial)).toEqual([])

  // Après un clic dans la carte, la molette zoome.
  const apres = await carte.boundingBox()
  if (!apres) throw new Error('La carte n’a pas de boîte.')
  await page.mouse.click(apres.x + apres.width / 4, apres.y + apres.height / 4)
  await expect(carte).toBeFocused()
  await page.mouse.wheel(0, -240)
  await expect.poll(() => tuiles.some((t) => t.z > zoomInitial)).toBe(true)
  expect(tuiles.every((t) => t.jeton === token)).toBe(true)

  // Au clavier : le bouton « Dézoomer » se prend au focus et agit (un appui par niveau, jusqu'à passer sous le cadrage).
  await recherche.getByRole('button', { name: 'Dézoomer' }).focus()
  await expect(async () => {
    await page.keyboard.press('Enter')
    expect(tuiles.some((t) => t.z < zoomInitial)).toBe(true)
  }).toPass({ intervals: [400], timeout: 8_000 })

  expect(dehors).toEqual([])
  expect(erreurs).toEqual([])
})

test.describe('390 × 844', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('la recherche et sa carte ne débordent pas', async ({ page }) => {
    const { erreurs, dehors } = surveiller(page)
    await simuler(page)
    await poser(page)
    const recherche = page.locator('section.recherche')
    const carte = recherche.getByRole('region', { name: 'Carte : Tour Eiffel' })
    await carte.scrollIntoViewIfNeeded()
    await expect(carte.locator('img.leaflet-tile-loaded').first()).toBeVisible()
    await expect(recherche.getByRole('link', { name: 'les contributeurs d’OpenStreetMap' })).toBeVisible()

    const mesures = await page.evaluate(() => {
      const fil = document.querySelector('.cerveau-fil')
      const section = document.querySelector('section.recherche')
      const cadre = document.querySelector('.carte-cadre')
      const attribution = document.querySelector('.carte-attribution')
      return {
        page: document.documentElement.scrollWidth - window.innerWidth,
        fil: fil ? fil.scrollWidth - fil.clientWidth : -1,
        section: section ? section.scrollWidth - section.clientWidth : -1,
        droite: section ? section.getBoundingClientRect().right - window.innerWidth : 1,
        carte: cadre ? cadre.getBoundingClientRect().right - window.innerWidth : 1,
        attribution: attribution && cadre ? attribution.getBoundingClientRect().left - cadre.getBoundingClientRect().left : -1,
        hauteur: cadre ? cadre.getBoundingClientRect().height : 0,
      }
    })
    expect(mesures.page, 'débordement de la page').toBeLessThanOrEqual(1)
    expect(mesures.fil, 'débordement du fil').toBeLessThanOrEqual(1)
    expect(mesures.section, 'débordement de la recherche').toBeLessThanOrEqual(1)
    expect(mesures.droite, 'la recherche sort de l’écran').toBeLessThanOrEqual(0)
    expect(mesures.carte, 'la carte sort de l’écran').toBeLessThanOrEqual(0)
    expect(mesures.attribution, 'l’attribution sort du cadre de la carte').toBeGreaterThanOrEqual(0)
    expect(mesures.hauteur).toBeGreaterThan(150)

    // Les boutons de zoom ont la taille d'une cible au doigt (44 px).
    const zoom = await recherche.getByRole('button', { name: 'Zoomer', exact: true }).boundingBox()
    expect(zoom?.height ?? 0).toBeGreaterThanOrEqual(43.5)

    expect(dehors).toEqual([])
    expect(erreurs).toEqual([])
  })
})
