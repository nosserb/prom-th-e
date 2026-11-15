/**
 * Ossature de la console (P1) : barre latérale à partir de 56,25 rem, barre haute et tiroir en dessous, évitement, focus au
 * changement de page, état des systèmes, écrans de connexion. Le navigateur simulé n'a pas de feuille de style : on lit la
 * structure, les noms et le focus. Les tailles se mesurent dans Chrome (notes/C-P1.md).
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '@/App.tsx'
import { hauteurDeLHabillage } from '@/console/habillage.ts'
import { apiStream } from '@/services/api.ts'
import { commencerActivite } from '@/services/stores.tsx'
import { STATUS, fakeApi, offlineApi } from './fakeApi.ts'

const open = (hash: string): void => {
  window.location.hash = hash
  render(<App />)
}

/** Fenêtre large : la requête du seuil du tiroir répond vrai. */
const large = (): void => {
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
    matches: query === '(width >= 56.25rem)',
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }))
}

/** Un geste a eu lieu dans la page : un appui (lib/geste.ts). setup.ts l'oublie après chaque test. */
const apresUnGeste = (): void => {
  fireEvent.pointerDown(document.body)
}

/** Ce que fait un outil d'automatisation : navigator.userActivation actif sans aucune entrée (chaque évaluation de Playwright). */
const activationSansEntree = (): void => {
  Object.defineProperty(navigator, 'userActivation', { value: { hasBeenActive: true, isActive: false }, configurable: true })
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'userActivation')
})

describe('ossature large', () => {
  it('une seule navigation, sans intitulé de groupe, le lien courant marqué, aucun bouton de menu', async () => {
    large()
    fakeApi()
    open('#console-journal')
    const nav = await screen.findByRole('navigation', { name: 'Navigation de la console' })
    expect(screen.getAllByRole('navigation')).toHaveLength(1)
    const liens = within(nav).getAllByRole('link')
    expect(liens.map((l) => l.textContent)).toEqual(['Tableau de bord', 'Terminal', 'Cerveau', 'Savoir', 'Audits', 'Rapports', 'Journal', 'Réglages'])
    expect(within(nav).getByRole('link', { name: 'Journal' })).toHaveAttribute('aria-current', 'page')
    expect(liens.filter((l) => l.hasAttribute('aria-current'))).toHaveLength(1)
    // Les pages héritées gardent leur surtitre jusqu'à leur périmètre : on lit la barre latérale seule.
    const barre = nav.parentElement as HTMLElement
    for (const groupe of ['Piloter', 'Agir', 'Auditer', 'Tracer', 'Régler']) expect(within(barre).queryByText(groupe)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ouvrir le menu' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Présentation' })).toHaveAttribute('href', '#accueil')
    // Le titre est posé par un effet, après l'affichage de la navigation : sous charge, il arrive un instant plus tard.
    await waitFor(() => expect(document.title).toBe('Journal · Prométhée'))
  })

  it('le module d’audit garde « Audits » comme page courante', async () => {
    large()
    fakeApi()
    open('#console-audit-tls')
    const nav = await screen.findByRole('navigation', { name: 'Navigation de la console' })
    expect(within(nav).getByRole('link', { name: 'Audits' })).toHaveAttribute('aria-current', 'page')
  })

  it('le Savoir, après le Cerveau : son lien mène à #console-savoir et devient courant', async () => {
    large()
    fakeApi()
    open('#console-savoir')
    const nav = await screen.findByRole('navigation', { name: 'Navigation de la console' })
    const lien = within(nav).getByRole('link', { name: 'Savoir' })
    expect(lien).toHaveAttribute('href', '#console-savoir')
    expect(lien).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByRole('heading', { name: 'Savoir', level: 1 })).toBeInTheDocument()
  })

  it('l’état des systèmes : Ollama et le moteur sur deux lignes, puis l’activité tant qu’elle dure', async () => {
    large()
    fakeApi()
    open('#console-journal')
    await screen.findByRole('navigation', { name: 'Navigation de la console' })
    const ligne = async (nom: string): Promise<HTMLElement> => (await screen.findByText(nom, { selector: 'dt' })).parentElement as HTMLElement
    await waitFor(async () => expect(within(await ligne('Ollama')).getByRole('definition')).toHaveTextContent('promethee:latest'))
    expect(within(await ligne('Moteur')).getByRole('definition')).toHaveTextContent('PowerShell 5.1')
    expect(screen.getByText('Prométhée 2.0.0')).toBeInTheDocument()
    expect(screen.queryByText('Activité', { selector: 'dt' })).not.toBeInTheDocument()
    let fin = (): void => undefined
    act(() => {
      fin = commencerActivite()
    })
    expect(within(await ligne('Activité')).getByRole('definition')).toHaveTextContent('en cours')
    act(() => fin())
    expect(screen.queryByText('Activité', { selector: 'dt' })).not.toBeInTheDocument()
  })

  it('une activité qui finit fait relire l’état : « Moteur, 1 en cours » ne reste pas après la commande', async () => {
    large()
    const api = fakeApi({ 'GET /api/status': { ...STATUS, engine: { ...STATUS.engine, running: 1 } } })
    open('#console-journal')
    const moteur = async (): Promise<HTMLElement> => within((await screen.findByText('Moteur', { selector: 'dt' })).parentElement as HTMLElement).getByRole('definition')
    await waitFor(async () => expect(await moteur()).toHaveTextContent('1 en cours'))
    let fin = (): void => undefined
    act(() => {
      fin = commencerActivite()
    })
    // La commande se termine (ou est annulée) : le serveur l'a retirée, le relevé suivant est dans 5 s.
    api.set('GET /api/status', STATUS)
    const lectures = api.calls.filter((c) => c.path === '/api/status').length
    act(() => fin())
    // Sans attendre le relevé : waitFor abandonne après 1 s.
    await waitFor(async () => expect(await moteur()).toHaveTextContent('PowerShell 5.1'))
    expect(api.calls.filter((c) => c.path === '/api/status').length).toBe(lectures + 1)
  })

  it('une exécution lancée d’ici : le moteur est « en cours » tout de suite, et rien d’autre ne le dit (un seul état, recette du QA)', async () => {
    large()
    // Le serveur, relu toutes les 5 s, ne compte pas encore l'exécution : son relevé dit le moteur au repos.
    let fermer = (): void => undefined
    fakeApi({
      'POST /api/engine/run': () =>
        new Response(
          new ReadableStream({
            start(flux) {
              fermer = () => flux.close()
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } },
        ),
    })
    open('#console-journal')
    const ligne = async (nom: string): Promise<HTMLElement> => within((await screen.findByText(nom, { selector: 'dt' })).parentElement as HTMLElement).getByRole('definition')
    await waitFor(async () => expect(await ligne('Moteur')).toHaveTextContent('PowerShell 5.1'))

    // Comme le terminal : l'activité (la flamme), puis le flux de l'exécution.
    let fin = (): void => undefined
    let flux: Promise<void> = Promise.resolve()
    act(() => {
      fin = commencerActivite()
      flux = apiStream('/api/engine/run', { ticket: 't' }, () => undefined)
    })
    expect(await ligne('Moteur')).toHaveTextContent('1 en cours')
    expect(screen.queryByText('PowerShell 5.1')).not.toBeInTheDocument()
    expect(screen.queryByText('Activité', { selector: 'dt' })).not.toBeInTheDocument()

    await act(async () => {
      fermer()
      await flux
      fin()
    })
    await waitFor(async () => expect(await ligne('Moteur')).toHaveTextContent('PowerShell 5.1'))
    expect(screen.queryByText('Activité', { selector: 'dt' })).not.toBeInTheDocument()

    // Une activité qui n'est pas une exécution (un audit) garde sa ligne : le moteur, lui, est au repos.
    act(() => {
      fin = commencerActivite()
    })
    expect(await ligne('Activité')).toHaveTextContent('en cours')
    expect(await ligne('Moteur')).toHaveTextContent('PowerShell 5.1')
    act(() => fin())
  })

  /** Le pied de l'état : la version, puis l'écoute du serveur. */
  const piedDeLEtat = async (): Promise<HTMLElement> => (await screen.findByText('Prométhée 2.0.0')).parentElement as HTMLElement
  const lignes = (pied: HTMLElement): string[] => [...pied.children].map((l) => l.textContent ?? '')

  it('le pied dit l’écoute lue dans l’état : « Cette machine seulement » en boucle locale, [::1] compris, sans marque ni adresse (B-decisions §34)', async () => {
    for (const listen of ['127.0.0.1:4317', '[::1]:4317']) {
      large()
      fakeApi({ 'GET /api/status': { ...STATUS, server: { ...STATUS.server, listen } } })
      window.location.hash = '#console-journal'
      const vue = render(<App />)
      const pied = await piedDeLEtat()
      await waitFor(() => expect(lignes(pied), listen).toEqual(['Prométhée 2.0.0', 'Cette machine seulement']))
      expect(pied.querySelector('[data-issue]'), listen).toBeNull()
      expect(pied.textContent, listen).not.toContain(listen.replace(/:\d+$/, ''))
      vue.unmount()
    }
  })

  it('exposée : le demi-carré « à toi », « Console ouverte au réseau » puis l’adresse, sans rouge ni lien (B-decisions §34)', async () => {
    large()
    fakeApi({ 'GET /api/status': { ...STATUS, server: { ...STATUS.server, listen: '0.0.0.0:4317' } } })
    open('#console-journal')
    const pied = await piedDeLEtat()
    await waitFor(() => expect(lignes(pied)).toEqual(['Prométhée 2.0.0', 'Console ouverte au\u00a0réseau', '0.0.0.0:4317']))
    const marques = [...pied.querySelectorAll('[data-issue]')]
    expect(marques.map((m) => m.getAttribute('data-issue'))).toEqual(['a-toi'])
    // La marque ne se lit pas, les mots suffisent.
    expect(marques[0]).toHaveAttribute('aria-hidden', 'true')
    expect(within(pied).queryByRole('link')).toBeNull()
    expect(pied.textContent).not.toContain('127.0.0.1')
  })

  it('les grilles du pied ont une colonne bornée : un squelette ne l’élargit pas au-delà de la barre (Visual, P2)', () => {
    const fs = (globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): { readFileSync(p: URL, e: 'utf8'): string } } }).process.getBuiltinModule('node:fs')
    const ici = import.meta.url
    const css = fs.readFileSync(new URL('../../src/styles/console/ossature.css', ici), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const grille of ['ossature-pied', 'ossature-etat', 'ossature-systemes', 'ossature-instance'])
      expect(css, grille).toMatch(new RegExp(`\\.${grille} \\{\\s*display: grid;\\s*grid-template-columns: minmax\\(0, 1fr\\);`))
    // Le squelette se borne à sa ligne.
    const etats = fs.readFileSync(new URL('../../src/styles/composants/etats.css', ici), 'utf8')
    expect(etats).toMatch(/\.squelette \{[^}]*max-inline-size: 100%;/)
  })

  it('pas encore lu : la version seule, un squelette et aucun mot sur l’écoute (B-decisions §34)', async () => {
    large()
    // Un état qui n'arrive jamais : la réponse s'ouvre et son corps ne finit pas.
    fakeApi({ 'GET /api/status': () => new Response(new ReadableStream(), { status: 200, headers: { 'Content-Type': 'application/json' } }) })
    open('#console-journal')
    const pied = await piedDeLEtat()
    expect(lignes(pied)).toEqual(['Prométhée 2.0.0', ''])
    expect(pied.querySelector('.squelette')).toHaveAttribute('aria-hidden', 'true')
    // La longueur du mot attendu, « Cette machine seulement » (Visual) : 18 signes.
    expect((pied.querySelector('.squelette') as HTMLElement).style.inlineSize).toBe('18ch')
    expect(pied.querySelector('[data-issue]')).toBeNull()
    for (const mot of ['Cette machine seulement', 'Console ouverte au\u00a0réseau', 'Console ouverte', '127.0.0.1']) expect(pied.textContent).not.toContain(mot)
  })

  it('Ollama injoignable et moteur indisponible se lisent sans la marque', async () => {
    large()
    fakeApi({
      'GET /api/status': {
        ...STATUS,
        ollama: { ...STATUS.ollama, available: false },
        models: { installed: [], loaded: [], selected: null },
        engine: { ...STATUS.engine, available: false, version: null },
      },
    })
    open('#console-journal')
    const ollama = (await screen.findByText('Ollama', { selector: 'dt' })).parentElement as HTMLElement
    await waitFor(() => expect(within(ollama).getByRole('definition')).toHaveTextContent('injoignable'))
    expect(within((screen.getByText('Moteur', { selector: 'dt' }).parentElement as HTMLElement)).getByRole('definition')).toHaveTextContent('indisponible')
  })

  it('« Aller au contenu » est le premier arrêt et pose le focus sur le titre de la page', async () => {
    large()
    fakeApi()
    open('#console-journal')
    const titre = await screen.findByRole('heading', { level: 1, name: 'Journal' })
    const user = userEvent.setup()
    await user.tab()
    const evitement = screen.getByRole('button', { name: 'Aller au contenu' })
    expect(evitement).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(titre).toHaveFocus()
    expect(titre).toHaveAttribute('tabindex', '-1')
  })
})

describe('ossature étroite', () => {
  it('barre haute : le menu, la flamme et le nom de la page, qui n’est pas un titre', async () => {
    fakeApi()
    open('#console-journal')
    const barre = await screen.findByRole('banner')
    const menu = within(barre).getByRole('button', { name: 'Ouvrir le menu' })
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    expect(menu).toHaveAttribute('aria-haspopup', 'dialog')
    expect(within(barre).getByText('Journal')).toBeInTheDocument()
    expect(within(barre).queryByRole('heading')).not.toBeInTheDocument()
    // Fermé, le tiroir est hors de l'arbre d'accessibilité : aucun dialogue, aucune navigation lisible.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  })

  it('tiroir : focus sur la page courante, Échap le ferme et rend le focus au bouton', async () => {
    fakeApi()
    open('#console-journal')
    const user = userEvent.setup()
    const menu = await screen.findByRole('button', { name: 'Ouvrir le menu' })
    await user.click(menu)
    const tiroir = screen.getByRole('dialog', { name: 'Menu' })
    expect(menu).toHaveAttribute('aria-expanded', 'true')
    const nav = within(tiroir).getByRole('navigation', { name: 'Navigation de la console' })
    expect(within(nav).getByRole('link', { name: 'Journal' })).toHaveFocus()
    expect(within(tiroir).getByRole('button', { name: 'Fermer le menu' })).toBeInTheDocument()
    expect(within(tiroir).getByRole('link', { name: 'Présentation' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(menu).toHaveFocus()
  })

  it('un choix dans le tiroir le ferme sans transition et pose le focus sur le titre de la nouvelle page', async () => {
    apresUnGeste()
    fakeApi()
    open('#console-journal')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Ouvrir le menu' }))
    const tiroir = screen.getByRole('dialog', { name: 'Menu' })
    const calque = tiroir.closest('.volet-calque')
    // jsdom ne suit pas les liens d'ancre : le clic ferme le tiroir, l'ancre change comme le ferait le navigateur.
    await user.click(within(tiroir).getByRole('link', { name: 'Réglages' }))
    act(() => {
      window.location.hash = '#console-reglages'
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(calque).toHaveAttribute('data-instant')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Réglages' })).toHaveFocus())
  })
})

describe('changement de page', () => {
  const aller = (hash: string): void =>
    act(() => {
      window.location.hash = hash
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })

  it('après un geste, le focus va sur le h1 de la page qui arrive', async () => {
    apresUnGeste()
    large()
    fakeApi()
    open('#console-journal')
    await screen.findByRole('heading', { level: 1, name: 'Journal' })
    aller('#console-audits')
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Audits de sécurité' })).toHaveFocus())
    expect(document.title).toBe('Audits · Prométhée')
  })

  it('au premier chargement, sans geste, le focus ne bouge pas', async () => {
    large()
    fakeApi()
    open('#console-journal')
    await screen.findByRole('heading', { level: 1, name: 'Journal' })
    await new Promise((r) => setTimeout(r, 50))
    expect(document.body).toHaveFocus()
  })

  it('une activation sans entrée (outil d’automatisation) ne compte pas : à la connexion puis à l’arrivée des données, le focus ne bouge pas', async () => {
    // Le relevé du Visuel (P2 §10) : chaque évaluation de Playwright active navigator.userActivation, et le h1 du tableau de
    // bord prenait le focus et son anneau à la connexion, sans aucune touche pressée.
    activationSansEntree()
    large()
    fakeApi()
    const vrai = globalThis.fetch
    let donnees = (): void => undefined
    const porte = new Promise<void>((r) => (donnees = r))
    vi.stubGlobal('fetch', async (entree: string, init?: RequestInit) => {
      if (String(entree).includes('/api/status')) await porte
      return vrai(entree, init)
    })
    open('#console')
    const titre = await screen.findByRole('heading', { level: 1, name: 'Tableau de bord' })
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(document.body).toHaveFocus()
    await act(async () => {
      donnees()
      await new Promise((r) => setTimeout(r, 50))
    })
    expect(await screen.findByRole('heading', { level: 2, name: /À traiter/ })).toBeInTheDocument()
    expect(titre).toBeInTheDocument()
    expect(document.body).toHaveFocus()
    // Un vrai geste, puis un changement de page : là, le focus va sur le h1.
    apresUnGeste()
    aller('#console-journal')
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Journal' })).toHaveFocus())
  })
})

describe('écrans de connexion', () => {
  it('hors ligne : ni navigation ni bouton de menu, la commande à lancer, réessayer et le retour', async () => {
    offlineApi()
    open('#console-terminal')
    await screen.findByRole('heading', { level: 1, name: 'Le serveur local ne répond pas' })
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ouvrir le menu' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Retour à la présentation' })).toHaveAttribute('href', '#accueil')
    expect(screen.getByText('Nouvelles tentatives automatiques, de plus en plus espacées.')).toBeInTheDocument()
  })

  it('hors ligne, en large : la marque et le retour restent, la navigation part', async () => {
    large()
    offlineApi()
    open('#console')
    await screen.findByRole('heading', { level: 1, name: 'Le serveur local ne répond pas' })
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Présentation' })).toBeInTheDocument()
    expect(screen.queryByText('Ollama', { selector: 'dt' })).not.toBeInTheDocument()
  })
})

describe('habillage du haut, lu par le budget de ce qui colle', () => {
  it('la barre haute et la marge du contenu (les erreurs), jamais la marge de défilement qui compte les passagères (CD, arbitrage P6-2 §1)', () => {
    document.body.insertAdjacentHTML('beforeend', '<header class="ossature-barre"></header><main class="ossature-contenu"></main>')
    const barre = document.querySelector('.ossature-barre') as HTMLElement
    const contenu = document.querySelector('.ossature-contenu') as HTMLElement
    const vraie = window.getComputedStyle.bind(window)
    // Pas de mise en page simulée : la barre fait 56 px, les erreurs posent 72 px de marge au contenu, et la marge de défilement
    // de la racine, qui compte une passagère de plus, en fait 300.
    vi.spyOn(barre, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 390, 56))
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => (el === contenu ? ({ paddingBlockStart: '72px' } as CSSStyleDeclaration) : vraie(el)))
    document.documentElement.style.scrollPaddingBlockStart = '300px'
    expect(hauteurDeLHabillage()).toBe(128)
    // En large, pas de barre haute : la marge du contenu seule.
    barre.remove()
    expect(hauteurDeLHabillage()).toBe(72)
    contenu.remove()
    document.documentElement.style.removeProperty('scroll-padding-block-start')
    expect(hauteurDeLHabillage()).toBe(0)
  })
})
