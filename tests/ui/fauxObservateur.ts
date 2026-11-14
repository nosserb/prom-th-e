/**
 * Un faux IntersectionObserver, piloté à la main, et le mouvement réduit à la demande. jsdom n'a ni l'un ni l'autre : sans
 * observateur, les séquences de la présentation ne jouent pas (useEntree reste faux). Partagé par mouvement.test.tsx et
 * sequences.test.tsx. Chaque fichier qui s'en sert remet les globales en place dans son afterEach (vi.unstubAllGlobals).
 */
import { act } from '@testing-library/react'
import { vi } from 'vitest'

interface Faux {
  cible: Element | null
  rappel: IntersectionObserverCallback
  coupe: boolean
}
let liste: Faux[] = []

/** Les observateurs posés depuis `avecObservateur()`, coupés compris. */
export function observateurs(): readonly Readonly<Faux>[] {
  return liste
}

class FauxObservateur {
  private faux: Faux
  constructor(rappel: IntersectionObserverCallback) {
    this.faux = { cible: null, rappel, coupe: false }
    liste.push(this.faux)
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
export function voir(part: number, haut = 400, fenetre = 800): void {
  act(() => {
    for (const o of liste.filter((x) => !x.coupe && x.cible)) {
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

/** Installe le faux observateur, sans aucun observateur actif. */
export function avecObservateur(): void {
  liste = []
  vi.stubGlobal('IntersectionObserver', FauxObservateur)
}

/** `prefers-reduced-motion: reduce` vrai ou faux pour la suite du test (setup.ts remet les espions en place). */
export function mouvementReduit(oui: boolean): void {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({ matches: oui && query.includes('reduce'), media: query, onchange: null, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false }) as MediaQueryList,
  )
}
