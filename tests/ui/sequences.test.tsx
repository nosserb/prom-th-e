/**
 * Les séquences de la présentation (P8 et P9, notes du Motion C-P8 §7.2 et C-P9 §7.2) : un test par séquence. Minuterie
 * simulée, faux IntersectionObserver qui déclare le cadre visible à 60 %, mouvement réduit faux. Puis, sous `reduce`, l'état
 * final au premier rendu pour chaque démo, et les replis de δ, ε et ζ (dans jsdom, aucune requête de largeur ne répond vrai :
 * la fenêtre est étroite).
 * Chaque test lit ce que montre la démo à chaque pas de feu et compare la suite entière à celle attendue : un pas déplacé,
 * retiré ou ajouté, un état sauté ou un ordre changé la casse.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DemoTerminal } from '@/landing/DemoTerminal.tsx'
import { Controles } from '@/landing/sections/Controles.tsx'
import { Fonctionnement } from '@/landing/sections/Fonctionnement.tsx'
import { Modele } from '@/landing/sections/Modele.tsx'
import { CommandPalette } from '@/landing/widgets/CommandPalette.tsx'
import { ModeSwitcher } from '@/landing/widgets/ModeSwitcher.tsx'
import { PermissionDemo } from '@/landing/widgets/PermissionDemo.tsx'
import { PAS_FEU, TENUE } from '@/lib/mouvement.ts'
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

/** β : la ligne d'appel (son texte, ou le nombre de lignes de la sortie), l'invite, l'option enfoncée. L'invite réservée pendant le contrôle n'a pas de rôle : elle ne compte pas. */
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
    // Pendant le contrôle, l'invite tient déjà sa place : présente, cachée aux lecteurs d'écran, inerte, sans rôle ni option.
    const reservee = container.querySelector('.validation-cadre .validation-invite[data-reserve]')
    expect(reservee).toHaveAttribute('aria-hidden', 'true')
    expect(reservee).toHaveAttribute('inert')
    expect(reservee).not.toHaveAttribute('role')
    expect(reservee?.querySelectorAll('[role="option"]')).toHaveLength(0)
    // Les segments nomment ce que fait la commande, pas son niveau (C-arbitrage-P4-P8 §2).
    const types = screen.getByRole('group', { name: 'Ce que fait la commande' })
    expect(within(types).getAllByRole('button').map((b) => b.textContent)).toEqual(['Lit', 'Écrit', 'Supprime'])
    // Sans entrée, rien ne joue : le contrôle attend, aucune minuterie ne tourne.
    avancer(10 * PAS_FEU)
    expect(beta(container)).toBe(CONTROLE)
    expect(vi.getTimerCount()).toBe(0)
    voir(0.6)
    expect(parPas(() => beta(container))).toEqual([...fois(4, CONTROLE), ATTENTE])
    expect(vi.getTimerCount()).toBe(0)
    // Le verdict tombé, la réserve a laissé la place à l'invite elle-même, une seule.
    expect(container.querySelector('.validation-invite[data-reserve]')).toBeNull()
    expect(container.querySelectorAll('.validation-invite')).toHaveLength(1)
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
    // Le premier caractère part avec le clic, puis un par pas : /scope à 480 ms (C-P8 corrigée, elle disait 600 ms).
    expect(parPas(() => champ(container))).toEqual(['/s', '/sc', '/sco', '/scop', '/scope'])
    const options = within(screen.getByRole('listbox', { name: 'Commandes de la TUI' })).getAllByRole('option')
    expect(options.map((o) => o.querySelector('.palette-nom')?.textContent)).toEqual(['/perimetre'])
    expect(container.querySelector('.palette-bloc > p.sr')).toHaveTextContent('1 commande')
  })
})

// ------------------------------------------------------------------ δ, le trajet d'une commande

/** δ : le numéro de l'étape en cours, ou la légende quand aucune ne l'est, puis les étapes refusées. */
function delta(c: HTMLElement): string {
  const courante = c.querySelector('.trajet-etape[aria-current="step"] .trajet-numero')?.textContent
  const refusees = [...c.querySelectorAll('.trajet-etape[data-etat="refusee"] .trajet-numero')].map((n) => n.textContent)
  const vu = courante ?? c.querySelector('.trajet-legende')?.textContent ?? ''
  return refusees.length > 0 ? `${vu} (${refusees.join(', ')} refusée)` : vu
}

const LECTURE = 'Lecture\u00a0: les 8 étapes.'
const REFUS = 'Refusée à l’étape 5\u00a0: ni validation ni exécution.'
/** 01 à 04, deux pas chacune, puis 05 « Politique » tenue quatre pas : le début commun aux deux trajets. */
const JUSQUA_LA_POLITIQUE = [...fois(2, '01'), ...fois(2, '02'), ...fois(2, '03'), ...fois(2, '04'), ...fois(4, '05')]

describe('δ, le trajet d’une commande', () => {
  it('lecture : l’étape 1 et aucune minuterie avant l’entrée, puis chaque étape à son pas, les deux barrières tenues, puis la légende de fin', () => {
    const { container } = render(<Fonctionnement />)
    expect(container.querySelector('.trajet-legende')?.textContent).toBe('Étape 1 sur 8\u00a0: Interpréteur.')
    avancer(10 * PAS_FEU)
    expect(vi.getTimerCount()).toBe(0)
    voir(0.6)
    expect(parPas(() => delta(container))).toEqual([...JUSQUA_LA_POLITIQUE, ...fois(6, '06'), ...fois(2, '07'), ...fois(2, '08'), LECTURE])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('« Refusée » : 01 à 05, puis le refus tombe sur 05 avec 08 en cours deux pas, puis 06 et 07 non atteintes, 08 passée, la légende lue', () => {
    const { container } = render(<Fonctionnement />)
    voir(0.6)
    fireEvent.click(within(screen.getByRole('group', { name: 'Trajet d’une commande' })).getByRole('button', { name: 'Refusée' }))
    expect(parPas(() => delta(container))).toEqual([...JUSQUA_LA_POLITIQUE, ...fois(2, '08 (05 refusée)'), `${REFUS} (05 refusée)`])
    const etapes = [...container.querySelectorAll<HTMLElement>('.trajet-etape')]
    expect(etapes.map((e) => e.dataset.etat)).toEqual(['passee', 'passee', 'passee', 'passee', 'refusee', 'non-atteinte', 'non-atteinte', 'passee'])
    expect(etapes.map((e) => e.querySelector('.trajet-mot')?.textContent ?? '')).toEqual(['', '', '', '', 'Refusée', 'Non atteinte', 'Non atteinte', ''])
    const legende = container.querySelector('.trajet-legende')
    expect(legende?.textContent).toBe(REFUS)
    // Après un geste, la légende est lue.
    expect(legende).toHaveAttribute('aria-live', 'polite')
  })
})

// ------------------------------------------------------------------ ε, le banc d'essai

/** ε : le titre de l'image montrée, le segment enfoncé, la colonne du détail marquée comme lue. */
function epsilon(c: HTMLElement): string {
  const titre = c.querySelector('.graphe-banc-image[data-etat="montre"] .graphe-banc-titre')?.textContent
  const segment = c.querySelector('.modele-images [aria-pressed="true"]')?.textContent
  const lue = [...c.querySelectorAll('.modele-tableau thead th[data-lue]')].map((th) => th.textContent).join(', ') || 'aucune'
  return `${titre} | ${segment} | ${lue}`
}

const S42 = 'Note sur 3, seed 42 | Seed 42 | Seed 42'
const S7 = 'Note sur 3, seed 7 | Seed 7 | Seed 7'
const MOYENNE = 'Note moyenne sur 3 | Moyenne | aucune'

/** La ligne d'un modèle dans le graphique. */
function ligne(c: HTMLElement, nom: string): HTMLElement {
  const l = [...c.querySelectorAll<HTMLElement>('.graphe-banc-ligne')].find((x) => x.querySelector('.graphe-banc-nom')?.firstChild?.textContent === nom)
  if (!l) throw new Error(`pas de ligne ${nom}`)
  return l
}
const valeur = (l: HTMLElement): string => l.querySelector('.graphe-banc-valeur')?.textContent ?? ''
const segmentBanc = (nom: string): HTMLElement => within(screen.getByRole('group', { name: 'Image du banc d’essai' })).getByRole('button', { name: nom })

describe('ε, le banc d’essai', () => {
  it('à l’entrée : la seed 42 tenue 14 pas, la seed 7 14 pas, puis la moyenne. Le segment et la colonne lue suivent l’image', () => {
    const { container } = render(<Modele />)
    expect(epsilon(container)).toBe(S42)
    avancer(10 * PAS_FEU)
    expect(vi.getTimerCount()).toBe(0)
    voir(0.6)
    expect(TENUE).toBe(14 * PAS_FEU)
    expect(parPas(() => epsilon(container))).toEqual([...fois(14, S42), ...fois(14, S7), MOYENNE])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('les trois images : sans mesure en seed 7, ni barre ni note mais « une seule seed » ; WhiteRabbitNeo à « ≈ 1,0 » partout ; la barre de la moyenne mesure la valeur affichée', () => {
    const { container } = render(<Modele />)
    for (const [image, attendue] of [
      ['Seed 42', S42],
      ['Seed 7', S7],
      ['Moyenne', MOYENNE],
    ] as const) {
      fireEvent.click(segmentBanc(image))
      expect(epsilon(container)).toBe(attendue)
      expect(valeur(ligne(container, 'WhiteRabbitNeo')), image).toBe('≈ 1,0')
      const sansMesure = image === 'Seed 7'
      for (const nom of ['qwen3.5:9b', 'deephat']) {
        const l = ligne(container, nom)
        expect(l.querySelector('.graphe-banc-barre') === null, `${nom}, ${image}`).toBe(sansMesure)
        expect(valeur(l) === 'une seule seed', `${nom}, ${image}`).toBe(sansMesure)
        expect(l.querySelector('.graphe-banc-piste')?.getAttribute('data-mesure') === 'aucune', `${nom}, ${image}`).toBe(sansMesure)
      }
    }
    // Moyenne : foundation-sec affiche 1,74 (1,735 dans data.ts), sa barre fait 1,74.
    const fs = ligne(container, 'foundation-sec')
    expect(valeur(fs)).toBe('1,74')
    expect(fs.querySelector<HTMLElement>('.graphe-banc-piste')?.style.getPropertyValue('--valeur')).toBe('1.74')
  })

  it('un clic sur « Seed 7 » pendant la lecture prend la main : plus aucune minuterie, et l’image choisie est lue', () => {
    const { container } = render(<Modele />)
    voir(0.6)
    avancer(3 * PAS_FEU)
    expect(epsilon(container)).toBe(S42)
    fireEvent.click(segmentBanc('Seed 7'))
    expect(vi.getTimerCount()).toBe(0)
    expect(epsilon(container)).toBe(S7)
    const lue = container.querySelector('.modele-banc > p.sr')
    expect(lue).toHaveAttribute('aria-live', 'polite')
    expect(lue?.textContent).toBe('Note sur 3, seed 7.')
    avancer(40 * PAS_FEU)
    expect(epsilon(container)).toBe(S7)
  })

  it('l’infobulle : un appui du doigt l’ouvre, le doigt qui sort ne la ferme pas, un appui ailleurs la ferme ; Échap la ferme après un focus', () => {
    const { container } = render(<Modele />)
    const redsage = ligne(container, 'RedSage-Qwen3-8B')
    fireEvent.pointerDown(redsage, { pointerType: 'touch' })
    expect(within(redsage).getByRole('tooltip')).toBeInTheDocument()
    // React tire onPointerLeave d'un pointerout vers un élément hors de la ligne.
    fireEvent.pointerOut(redsage, { pointerType: 'touch', relatedTarget: document.body })
    expect(within(redsage).getByRole('tooltip')).toBeInTheDocument()
    fireEvent.pointerDown(document.body, { pointerType: 'touch' })
    expect(screen.queryByRole('tooltip')).toBeNull()
    act(() => redsage.focus())
    expect(within(redsage).getByRole('tooltip')).toBeInTheDocument()
    fireEvent.keyDown(redsage, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})

// ------------------------------------------------------------------ M10, ζ

describe('une entrée par chargement (M10), et ζ immobile', () => {
  it('un second passage dans la vue ne rejoue ni δ ni ε', () => {
    const { container } = render(
      <>
        <Fonctionnement />
        <Modele />
      </>,
    )
    voir(0.6)
    parPas(() => `${delta(container)} · ${epsilon(container)}`)
    expect(delta(container)).toBe(LECTURE)
    expect(epsilon(container)).toBe(MOYENNE)
    voir(0)
    voir(0.6)
    expect(vi.getTimerCount()).toBe(0)
    avancer(40 * PAS_FEU)
    expect(delta(container)).toBe(LECTURE)
    expect(epsilon(container)).toBe(MOYENNE)
  })

  it('ζ : aucune minuterie, ni au rendu ni à l’entrée', () => {
    render(<Controles />)
    expect(vi.getTimerCount()).toBe(0)
    voir(0.6)
    expect(vi.getTimerCount()).toBe(0)
  })
})

// ------------------------------------------------------------------ Replis en étroit

describe('en étroit, δ, ε et ζ se replient sans rien retirer du DOM', () => {
  /** Un repli : la zone porte data-plie, le bouton dit ce qu'il ouvre ; un clic ôte data-plie et le bouton dit ce qu'il replie. */
  function deplier(zone: Element | null, ouvrir: string, replier: string): void {
    expect(zone).toHaveAttribute('data-plie')
    const bouton = screen.getByRole('button', { name: ouvrir })
    expect(bouton).toHaveAttribute('aria-expanded', 'false')
    expect(bouton).toHaveAttribute('aria-controls', zone?.id)
    fireEvent.click(bouton)
    expect(zone).not.toHaveAttribute('data-plie')
    expect(bouton).toHaveAccessibleName(replier)
    expect(bouton).toHaveAttribute('aria-expanded', 'true')
  }

  it('ζ : les 10 contrôles dans le DOM, « Tout afficher (10 contrôles) » puis « Replier la liste »', () => {
    const { container } = render(<Controles />)
    const releve = container.querySelector('.controles-releve')
    expect(releve?.querySelectorAll('tbody tr')).toHaveLength(10)
    deplier(releve, 'Tout afficher (10 contrôles)', 'Replier la liste')
    expect(releve?.querySelectorAll('tbody tr')).toHaveLength(10)
  })

  it('ε : le détail et la fiche, chacun sous son bouton, leur contenu dans le DOM', () => {
    const { container } = render(<Modele />)
    const zone = container.querySelector('.modele-tableau-zone')
    expect(zone?.querySelectorAll('tbody tr')).toHaveLength(5)
    deplier(zone, 'Afficher le détail (5 modèles)', 'Replier le détail')
    const fiche = container.querySelector('.modele-fiche-corps')
    expect(fiche?.querySelectorAll('dt')).toHaveLength(5)
    deplier(fiche, 'Afficher la fiche et l’extrait du prompt', 'Replier la fiche')
  })

  it('δ : le texte des 8 étapes dans le DOM, numéros et titres toujours là', () => {
    const { container } = render(<Fonctionnement />)
    const etapes = container.querySelector('.trajet-etapes')
    for (const partie of ['.trajet-texte', '.trajet-numero', '.trajet-titre']) expect(etapes?.querySelectorAll(partie), partie).toHaveLength(8)
    deplier(etapes, 'Afficher le détail des 8 étapes', 'Masquer le détail des étapes')
    expect(etapes?.querySelectorAll('.trajet-texte')).toHaveLength(8)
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

  it('δ : la lecture finie, toutes les étapes passées ; ε : la moyenne, « Moyenne » enfoncé', () => {
    const { container } = render(
      <>
        <Fonctionnement />
        <Modele />
      </>,
    )
    expect(delta(container)).toBe(LECTURE)
    expect([...container.querySelectorAll<HTMLElement>('.trajet-etape')].every((e) => e.dataset.etat === 'passee')).toBe(true)
    expect(epsilon(container)).toBe(MOYENNE)
    voir(1)
    expect(vi.getTimerCount()).toBe(0)
    expect(delta(container)).toBe(LECTURE)
    expect(epsilon(container)).toBe(MOYENNE)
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
