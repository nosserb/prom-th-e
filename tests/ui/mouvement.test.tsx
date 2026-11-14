/**
 * Hooks de mouvement de la présentation (B-plan 1.7) et horloge du feu (MVT 5), avec minuterie simulée.
 * jsdom n'a pas d'IntersectionObserver : un faux, piloté à la main, le remplace quand le test en a besoin.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { abonnerAuFeu, feuEnMarche, useFeu } from '@/lib/feu.ts'
import { ALLUMAGE, INSCRIPTION, LIMITE_HERO, PAS_FEU, TENUE } from '@/lib/mouvement.ts'
import { oublierLesEntrees, useEntree } from '@/lib/useEntree.ts'
import { useSequence } from '@/lib/useSequence.ts'

/** Le programme de types de l'interface n'a pas les types de Node : fs par le module intégré (comme garde.test.tsx). */
interface Fs {
  readdirSync(path: URL, options: { recursive: true; encoding: 'utf8' }): string[]
  readFileSync(path: URL, encoding: 'utf8'): string
}
const fs = (globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): Fs } }).process.getBuiltinModule('node:fs')
const here = import.meta.url
const STYLES = new URL('../../src/styles/', here)

// ------------------------------------------------------------------ Faux IntersectionObserver

interface Faux {
  cible: Element | null
  rappel: IntersectionObserverCallback
  coupe: boolean
}
let observateurs: Faux[] = []

class FauxObservateur {
  private faux: Faux
  constructor(rappel: IntersectionObserverCallback) {
    this.faux = { cible: null, rappel, coupe: false }
    observateurs.push(this.faux)
  }
  observe(el: Element): void {
    this.faux.cible = el
  }
  disconnect(): void {
    this.faux.coupe = true
  }
  unobserve(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return []
  }
}

/** Fait répondre les observateurs actifs : part visible, hauteur de l'élément et de la fenêtre. */
function voir(part: number, haut = 400, fenetre = 800): void {
  act(() => {
    for (const o of observateurs.filter((x) => !x.coupe && x.cible)) {
      const visible = Math.min(haut, part * haut)
      const entree = {
        isIntersecting: part > 0,
        intersectionRatio: part,
        boundingClientRect: { height: haut } as DOMRectReadOnly,
        intersectionRect: { height: visible } as DOMRectReadOnly,
        rootBounds: { height: fenetre } as DOMRectReadOnly,
        target: o.cible,
        time: 0,
      } as unknown as IntersectionObserverEntry
      o.rappel([entree], {} as IntersectionObserver)
    }
  })
}

const avecObservateur = (): void => {
  observateurs = []
  vi.stubGlobal('IntersectionObserver', FauxObservateur)
}

const mouvementReduit = (oui: boolean): void => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({ matches: oui && query.includes('reduce'), media: query, onchange: null, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false }) as MediaQueryList,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

// ------------------------------------------------------------------ Constantes

describe('lib/mouvement', () => {
  it('reprend --pas-feu et --allumage des jetons, et tient l’allumage sous 5 s', () => {
    const css = fs.readFileSync(new URL('jetons/mouvement.css', STYLES), 'utf8')
    expect(css).toContain(`--pas-feu: ${PAS_FEU}ms;`)
    expect(css).toContain(`--allumage: ${ALLUMAGE}ms;`)
    for (const d of [INSCRIPTION, ALLUMAGE]) expect(d % PAS_FEU).toBe(0)
    // La tenue de 1,6 s (MVP 1) n'est pas un multiple de 120 : écart signalé au Motion et au CD (note C-F4).
    expect(TENUE).toBe(1600)
    expect(INSCRIPTION + ALLUMAGE).toBeLessThanOrEqual(LIMITE_HERO)
  })
})

// ------------------------------------------------------------------ useEntree

function Entree({ cle, seuil }: { cle: string; seuil?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const entree = useEntree(ref, cle, seuil)
  return (
    <div ref={ref} data-testid="cadre">
      {entree ? 'entrée' : 'attente'}
    </div>
  )
}

describe('useEntree', () => {
  beforeEach(() => {
    oublierLesEntrees()
    avecObservateur()
  })

  it('devient vrai à 60 % visible, une seule fois par chargement et par clé', () => {
    const { unmount } = render(<Entree cle="beta" />)
    voir(0.5)
    expect(screen.getByTestId('cadre')).toHaveTextContent('attente')
    voir(0.6)
    expect(screen.getByTestId('cadre')).toHaveTextContent('entrée')
    expect(observateurs.every((o) => o.coupe)).toBe(true)
    // Retour de la console : la même clé ne se déclenche plus, aucun observateur n'est posé.
    unmount()
    observateurs = []
    render(<Entree cle="beta" />)
    expect(observateurs).toHaveLength(0)
    voir(1)
    expect(screen.getByTestId('cadre')).toHaveTextContent('attente')
  })

  it('un élément plus haut que la fenêtre entre quand il en remplit 60 %', () => {
    render(<Entree cle="haut" />)
    // 2 000 px de haut dans 800 : 20 % visibles font 400 px, la moitié de la fenêtre.
    voir(0.2, 2000, 800)
    expect(screen.getByTestId('cadre')).toHaveTextContent('attente')
    voir(0.25, 2000, 800)
    expect(screen.getByTestId('cadre')).toHaveTextContent('entrée')
  })

  it('reste faux sans IntersectionObserver et sous mouvement réduit', () => {
    vi.unstubAllGlobals()
    render(<Entree cle="sans" />)
    expect(screen.getByTestId('cadre')).toHaveTextContent('attente')
    avecObservateur()
    mouvementReduit(true)
    render(<Entree cle="reduit" />)
    expect(observateurs).toHaveLength(0)
  })
})

// ------------------------------------------------------------------ useSequence

const PAS = [240, 480, 360] as const

function Lecteur({ cadre = false }: { cadre?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const s = useSequence(PAS, cadre ? ref : undefined)
  return (
    <div ref={ref} data-testid="cadre">
      <span data-testid="etat">{`${s.etat} ${s.index}${s.enPause ? ' pause' : ''}`}</span>
      <button type="button" onClick={s.jouer} data-commande-sequence="">
        Jouer
      </button>
      <button type="button" onClick={s.pause} data-commande-sequence="">
        Pause
      </button>
      <button type="button" onClick={s.reprendre} data-commande-sequence="">
        Reprendre
      </button>
      <button type="button">Essaie</button>
    </div>
  )
}

const etat = (): string => screen.getByTestId('etat').textContent ?? ''
const avancer = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

describe('useSequence', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('tient chaque état sa durée, avec une seule minuterie à la fois', () => {
    render(<Lecteur />)
    expect(etat()).toBe('avant 0')
    expect(vi.getTimerCount()).toBe(0)
    fireEvent.click(screen.getByText('Jouer'))
    expect(etat()).toBe('joue 0')
    expect(vi.getTimerCount()).toBe(1)
    avancer(239)
    expect(etat()).toBe('joue 0')
    avancer(1)
    expect(etat()).toBe('joue 1')
    expect(vi.getTimerCount()).toBe(1)
    avancer(480)
    expect(etat()).toBe('joue 2')
    avancer(360)
    expect(etat()).toBe('fini 2')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('pause et reprise gardent le temps restant de l’état', () => {
    render(<Lecteur />)
    fireEvent.click(screen.getByText('Jouer'))
    avancer(240)
    avancer(100)
    fireEvent.click(screen.getByText('Pause'))
    expect(etat()).toBe('joue 1 pause')
    expect(vi.getTimerCount()).toBe(0)
    avancer(5000)
    expect(etat()).toBe('joue 1 pause')
    fireEvent.click(screen.getByText('Reprendre'))
    avancer(379)
    expect(etat()).toBe('joue 1')
    avancer(1)
    expect(etat()).toBe('joue 2')
  })

  it('suspendue onglet caché et hors écran, elle reprend où elle en était', () => {
    avecObservateur()
    render(<Lecteur cadre />)
    fireEvent.click(screen.getByText('Jouer'))
    avancer(100)
    // Onglet caché.
    const cache = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(vi.getTimerCount()).toBe(0)
    avancer(10_000)
    expect(etat()).toBe('joue 0')
    cache.mockReturnValue(false)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    avancer(139)
    expect(etat()).toBe('joue 0')
    avancer(1)
    expect(etat()).toBe('joue 1')
    // Hors écran.
    voir(0)
    expect(vi.getTimerCount()).toBe(0)
    avancer(10_000)
    expect(etat()).toBe('joue 1')
    voir(1)
    avancer(480)
    expect(etat()).toBe('joue 2')
  })

  it('un geste dans le cadre l’arrête, pas ses propres commandes', () => {
    render(<Lecteur cadre />)
    fireEvent.click(screen.getByText('Jouer'))
    avancer(300)
    fireEvent.pointerDown(screen.getByText('Pause'))
    expect(etat()).toBe('joue 1')
    fireEvent.pointerDown(screen.getByText('Essaie'))
    expect(etat()).toBe('fini 1')
    expect(vi.getTimerCount()).toBe(0)
    // Rejouer repart du début.
    fireEvent.click(screen.getByText('Jouer'))
    expect(etat()).toBe('joue 0')
  })

  it('sous mouvement réduit, jouer mène à l’état final sans minuterie', () => {
    mouvementReduit(true)
    render(<Lecteur />)
    fireEvent.click(screen.getByText('Jouer'))
    expect(etat()).toBe('fini 2')
    expect(vi.getTimerCount()).toBe(0)
  })
})

// ------------------------------------------------------------------ Horloge du feu

function Flammes({ actif }: { actif: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  useFeu(actif, ref, () => undefined)
  return <span ref={ref} />
}

describe('lib/feu', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('une seule minuterie pour toutes les flammes, au pas du feu, arrêtée sans auditeur ou onglet caché', () => {
    const a: number[] = []
    const b: number[] = []
    const finA = abonnerAuFeu((n) => a.push(n))
    const finB = abonnerAuFeu((n) => b.push(n))
    expect(vi.getTimerCount()).toBe(1)
    // Le premier pas est immédiat : une flamme qui s'allume part dans la même image.
    expect(a).toHaveLength(1)
    expect(b).toHaveLength(1)
    vi.advanceTimersByTime(PAS_FEU * 3)
    expect(a).toHaveLength(4)
    expect(b.slice(1)).toEqual(a.slice(1))
    const cache = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(feuEnMarche()).toBe(false)
    vi.advanceTimersByTime(PAS_FEU * 10)
    expect(a).toHaveLength(4)
    cache.mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(feuEnMarche()).toBe(true)
    finA()
    expect(feuEnMarche()).toBe(true)
    finB()
    expect(feuEnMarche()).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('useFeu n’écoute que si la flamme est active, et jamais sous mouvement réduit', () => {
    const { rerender, unmount } = render(<Flammes actif={false} />)
    expect(feuEnMarche()).toBe(false)
    rerender(<Flammes actif />)
    expect(feuEnMarche()).toBe(true)
    rerender(<Flammes actif={false} />)
    expect(feuEnMarche()).toBe(false)
    unmount()
    mouvementReduit(true)
    render(<Flammes actif />)
    expect(feuEnMarche()).toBe(false)
  })
})
