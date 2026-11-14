/**
 * Les séquences de la présentation (P8, note du Motion C-P8 §7.2) : un test par séquence. Minuterie simulée, faux
 * IntersectionObserver qui déclare le cadre visible à 60 %, mouvement réduit faux. Puis, sous `reduce`, l'état final au premier
 * rendu pour les quatre démos.
 * Chaque test lit ce que montre la démo à chaque pas de feu et compare la suite entière à celle attendue : un pas déplacé,
 * retiré ou ajouté, un état sauté ou un ordre changé la casse.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DemoTerminal } from '@/landing/DemoTerminal.tsx'
import { CommandPalette } from '@/landing/widgets/CommandPalette.tsx'
import { ModeSwitcher } from '@/landing/widgets/ModeSwitcher.tsx'
import { PermissionDemo } from '@/landing/widgets/PermissionDemo.tsx'
import { PAS_FEU } from '@/lib/mouvement.ts'
import { oublierLesEntrees } from '@/lib/useEntree.ts'
import { avecObservateur, mouvementReduit, voir } from './fauxObservateur.ts'

beforeEach(() => {
  // Un nouveau chargement : aucune entrée déjà jouée.
  oublierLesEntrees()
  avecObservateur()
  vi.useFakeTimers()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** Avance l'horloge, puis passe l'état de 0 ms qui clôt une séquence : il n'est jamais tenu, il ne se lit pas. */
function avancer(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
  act(() => {
    vi.advanceTimersByTime(0)
  })
}

/**
 * Ce que montre la démo maintenant, puis après chaque pas de feu, jusqu'à ce qu'il ne reste aucune minuterie : la séquence est
 * finie. Au-delà de `max` pas, le test échoue au lieu de tourner sans fin.
 */
function parPas(lire: () => string, max = 600): string[] {
  const vus = [lire()]
  for (let n = 0; n < max; n++) {
    if (vi.getTimerCount() === 0) return vus
    avancer(PAS_FEU)
    vus.push(lire())
  }
  throw new Error(`séquence encore en cours après ${max} pas : ${vus.at(-1)}`)
}

/** Avance pas à pas jusqu'à ce que la démo montre `valeur`. */
function jusqua(lire: () => string, valeur: string, max = 600): void {
  for (let n = 0; n < max && lire() !== valeur; n++) avancer(PAS_FEU)
  expect(lire()).toBe(valeur)
}

/** Une suite d'états sans ses répétitions : l'ordre dans lequel ils passent. */
const ordre = (vus: readonly string[]): string[] => vus.filter((v, i) => v !== vus[i - 1])

const fois = (n: number, etat: string): string[] => Array.from({ length: n }, () => etat)

// ------------------------------------------------------------------ β, la validation d'une commande

/** β : la ligne d'appel (son texte, ou le nombre de lignes de la sortie), l'invite, l'option enfoncée. */
function beta(c: HTMLElement): string {
  const appel = c.querySelector<HTMLElement>('.validation-cadre .tui-appel')
  const bloc = appel?.querySelector('.tui-appel-sortie .tui-bloc')?.textContent ?? ''
  const options = [...c.querySelectorAll('.validation-cadre [role="option"]')]
  const appui = options.findIndex((o) => o.hasAttribute('data-appui'))
  return [
    appel?.dataset.etat === 'ok' ? `sortie de ${bloc.split('\n').length} lignes` : bloc,
    c.querySelector('.validation-cadre [role="listbox"]') ? 'invite' : null,
    appui >= 0 ? `appui sur ${appui + 1}` : null,
  ]
    .filter(Boolean)
    .join(' | ')
}

const CONTROLE = 'Contrôle de la politique…'
const ATTENTE = 'En attente de ta validation… | invite'
const SORTIE = 'sortie de 6 lignes'
const POUR_LA_SESSION = 'Exécution…  (autorisée pour la session)'

describe('β, la validation d’une commande', () => {
  it('le verdict : « Contrôle de la politique… » au rendu, tenu 4 pas après l’entrée, puis l’invite, et plus aucune minuterie', () => {
    const { container } = render(<PermissionDemo />)
    expect(beta(container)).toBe(CONTROLE)
    // Sans entrée, rien ne joue : le contrôle attend, aucune minuterie ne tourne.
    avancer(10 * PAS_FEU)
    expect(beta(container)).toBe(CONTROLE)
    expect(vi.getTimerCount()).toBe(0)
    voir(0.6)
    expect(parPas(() => beta(container))).toEqual([...fois(4, CONTROLE), ATTENTE])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('« Oui » : l’option enfoncée 2 pas, « Exécution… » 6 pas, puis la sortie d’un bloc', () => {
    const { container } = render(<PermissionDemo />)
    voir(0.6)
    jusqua(() => beta(container), ATTENTE)
    fireEvent.click(screen.getByRole('option', { name: /1\. Oui$/ }))
    expect(parPas(() => beta(container))).toEqual([...fois(2, `${ATTENTE} | appui sur 1`), ...fois(6, 'Exécution…'), SORTIE])
  })

  it('« Non » : l’option enfoncée 2 pas, puis « Refusée »', () => {
    const { container } = render(<PermissionDemo />)
    voir(0.6)
    jusqua(() => beta(container), ATTENTE)
    fireEvent.click(screen.getByRole('option', { name: /3\. Non/ }))
    expect(parPas(() => beta(container))).toEqual([...fois(2, `${ATTENTE} | appui sur 3`), 'Refusée'])
    expect(screen.getByText('Prométhée attend que tu lui dises quoi faire autrement.')).toBeInTheDocument()
  })

  it('« Rejouer la commande » : « Exécution…  (autorisée pour la session) » sans invite, puis la sortie après 6 pas', () => {
    const { container } = render(<PermissionDemo />)
    voir(0.6)
    jusqua(() => beta(container), ATTENTE)
    fireEvent.click(screen.getByRole('option', { name: /2\. Oui, et ne plus demander/ }))
    expect(parPas(() => beta(container))).toEqual([...fois(2, `${ATTENTE} | appui sur 2`), ...fois(6, POUR_LA_SESSION), SORTIE])
    fireEvent.click(screen.getByRole('button', { name: 'Rejouer la commande' }))
    expect(parPas(() => beta(container))).toEqual([...fois(6, POUR_LA_SESSION), SORTIE])
  })
})

// ------------------------------------------------------------------ γ, la TUI en démo

/** γ : la phase en cours dans le fil (« accueil » avant la première demande), et les phases non atteintes. */
function gamma(c: HTMLElement): string {
  const fil = c.querySelector('.demo-fil')
  const courante = fil?.querySelector('[aria-current="step"]')?.textContent ?? 'accueil'
  const sautees = [...(fil?.querySelectorAll('[data-etat="non-atteinte"]') ?? [])].map((li) => li.textContent)
  return sautees.length > 0 ? `${courante} (${sautees.join(', ')})` : courante
}

/** Les deux phases qu'un refus de la politique saute. Le fil met une espace insécable avant le deux-points. */
const SAUTEES = '(Ta validation\u00a0: non atteinte, Exécution\u00a0: non atteinte)'

describe('γ, la TUI en démo', () => {
  it('« Observer la machine » : l’accueil 4 pas après l’entrée, puis les cinq phases dans l’ordre, chacune une fois', () => {
    const { container } = render(<DemoTerminal />)
    expect(gamma(container)).toBe('accueil')
    avancer(10 * PAS_FEU)
    expect(gamma(container)).toBe('accueil')
    expect(vi.getTimerCount()).toBe(0)
    voir(0.6)
    const vus = parPas(() => gamma(container))
    expect(vus.indexOf('Demande')).toBe(4)
    expect(ordre(vus)).toEqual(['accueil', 'Demande', 'Politique', 'Ta validation', 'Exécution', 'Réponse'])
    expect(screen.getByText(/Trois ports écoutent sur ta machine/)).toBeInTheDocument()
  })

  it('« Pause » fige l’écran du moment, « Reprendre » repart de là', () => {
    const { container } = render(<DemoTerminal />)
    voir(0.6)
    jusqua(() => gamma(container), 'Ta validation')
    const cadre = container.querySelector('.demo-cadre')
    const avant = cadre?.textContent
    // Le premier bouton des commandes de la séquence. Son nom porte les deux libellés, un seul est visible.
    const bascule = container.querySelector('.demo-commandes [data-commande-sequence]')
    if (!bascule) throw new Error('pas de bouton Pause')
    fireEvent.pointerDown(bascule)
    fireEvent.click(bascule)
    expect(container.querySelector('.demo-bascule')).toHaveAttribute('data-etat', 'reprendre')
    expect(vi.getTimerCount()).toBe(0)
    avancer(100 * PAS_FEU)
    expect(cadre?.textContent).toBe(avant)
    expect(gamma(container)).toBe('Ta validation')
    fireEvent.pointerDown(bascule)
    fireEvent.click(bascule)
    expect(container.querySelector('.demo-bascule')).not.toHaveAttribute('data-etat')
    expect(ordre(parPas(() => gamma(container)))).toEqual(['Ta validation', 'Exécution', 'Réponse'])
  })

  it('« Refus de la politique » : ta validation et l’exécution restent non atteintes, et la légende le dit', () => {
    const { container } = render(<DemoTerminal />)
    fireEvent.click(screen.getByRole('tab', { name: 'Refus de la politique' }))
    expect(ordre(parPas(() => gamma(container)))).toEqual(['accueil', 'Demande', 'Politique', `Réponse ${SAUTEES}`])
    expect(container.querySelectorAll('.demo-phase[data-etat="non-atteinte"]')).toHaveLength(2)
    expect(container.querySelector('.demo > p.sr')).toHaveTextContent('Réponse. Ta validation et Exécution : non atteintes.')
  })
})

// ------------------------------------------------------------------ η, les modes de la zone de saisie

/**
 * η : le segment choisi, l'invite (son glyphe et son mode), le texte d'explication montré et la saisie. Les quatre doivent dire
 * le même mode à chaque pas.
 */
function eta(c: HTMLElement): string {
  const segment = c.querySelector('.modes-choix [aria-pressed="true"]')?.textContent
  const car = c.querySelector<HTMLElement>('.modes-cadre .tui-car')
  const saisie = c.querySelector('.modes-cadre .tui-boite > span')?.textContent
  const montre = [...c.querySelectorAll('.modes-texte')].findIndex((p) => p.getAttribute('data-etat') === 'montre')
  const segments = [...c.querySelectorAll('.modes-choix .segment')].map((b) => b.textContent)
  return `${segment} | ${car?.textContent} ${car?.dataset.mode} | texte de ${segments[montre]} | « ${saisie} »`
}

const demande = (saisie: string): string => `Demande | ❯ demande | texte de Demande | « ${saisie} »`
const direct = (saisie: string): string => `Commande directe | ! direct | texte de Commande directe | « ${saisie} »`

describe('η, les modes de la zone de saisie', () => {
  it('à l’entrée : « Demande » 4 pas, « Commande directe » vide 2 pas, puis ipconfig /all tapé en 5 pas, à 1 200 ms', () => {
    const { container } = render(<ModeSwitcher />)
    expect(eta(container)).toBe(demande(''))
    avancer(10 * PAS_FEU)
    expect(vi.getTimerCount()).toBe(0)
    voir(0.6)
    const vus = parPas(() => eta(container))
    expect(vus).toEqual([...fois(4, demande('')), ...fois(2, direct('')), direct('ipc'), direct('ipconf'), direct('ipconfig'), direct('ipconfig /a'), direct('ipconfig /all')])
    expect(vus.indexOf(direct('ipconfig /all')) * PAS_FEU).toBe(1200)
  })
})

// ------------------------------------------------------------------ θ, la palette des commandes

const champ = (c: HTMLElement): string => c.querySelector<HTMLInputElement>('.palette-champ')?.value ?? ''

describe('θ, la palette des commandes', () => {
  it('« scope » : la valeur grandit d’un caractère par pas, puis une seule option, /perimetre. Sans geste, le champ reste vide', () => {
    const { container } = render(<CommandPalette />)
    voir(1)
    avancer(20 * PAS_FEU)
    expect(champ(container)).toBe('/')
    expect(vi.getTimerCount()).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'scope' }))
    // Le premier caractère part avec le clic, puis un par pas : /scope à 480 ms (la note du Motion dit 600 ms, écart signalé).
    expect(parPas(() => champ(container))).toEqual(['/s', '/sc', '/sco', '/scop', '/scope'])
    const options = within(screen.getByRole('listbox', { name: 'Commandes de la TUI' })).getAllByRole('option')
    expect(options.map((o) => o.querySelector('.palette-nom')?.textContent)).toEqual(['/perimetre'])
    expect(container.querySelector('.palette-bloc > p.sr')).toHaveTextContent('1 commande')
  })
})

// ------------------------------------------------------------------ Sous mouvement réduit

describe('sous mouvement réduit, chaque démo montre son état final au premier rendu, sans minuterie', () => {
  beforeEach(() => mouvementReduit(true))

  it('β : l’invite tout de suite, la sortie dès la réponse', () => {
    const { container } = render(<PermissionDemo />)
    expect(beta(container)).toBe(ATTENTE)
    voir(1)
    fireEvent.click(screen.getByRole('option', { name: /1\. Oui$/ }))
    expect(beta(container)).toBe(SORTIE)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('γ : la session entière, sans « Pause » ni « Rejouer », et un scénario choisi montré fini', () => {
    const { container } = render(<DemoTerminal />)
    expect(gamma(container)).toBe('Réponse')
    expect(screen.getByText(/Trois ports écoutent sur ta machine/)).toBeInTheDocument()
    expect(container.querySelector('[data-commande-sequence]')).toBeNull()
    voir(1)
    fireEvent.click(screen.getByRole('tab', { name: 'Refus de la politique' }))
    expect(gamma(container)).toBe(`Réponse ${SAUTEES}`)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('η : « Demande » et son exemple, et un mode choisi montré entier', () => {
    const { container } = render(<ModeSwitcher />)
    expect(eta(container)).toBe(demande('analyse @auth.log'))
    voir(1)
    fireEvent.click(screen.getByRole('button', { name: 'Commande directe' }))
    expect(eta(container)).toBe(direct('ipconfig /all'))
    expect(vi.getTimerCount()).toBe(0)
  })

  it('θ : le champ vide, et l’alias posé d’un coup', () => {
    const { container } = render(<CommandPalette />)
    expect(champ(container)).toBe('/')
    voir(1)
    fireEvent.click(screen.getByRole('button', { name: 'scope' }))
    expect(champ(container)).toBe('/scope')
    expect(vi.getTimerCount()).toBe(0)
  })
})
