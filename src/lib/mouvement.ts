/**
 * Mouvement (B-plan 1.7, MVP 3, B-mouvement 3 et 5). L'horloge de référence est le pas du feu : toute durée de séquence en
 * JS est un multiple de PAS_FEU. jetons/mouvement.css porte les mêmes valeurs (--pas-feu, --allumage).
 */
import { useEffect, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type RefObject } from 'react'

/** Un pas de l'horloge du feu (--pas-feu). */
export const PAS_FEU = 120
/**
 * Tenue d'un état qui doit se lire : les deux images d'un graphique (MVP 1 et 5), « Copié ». 14 pas, 1 680 ms : la décision du
 * Motion, qui remet la tenue sur l'horloge du feu (elle valait 1 600 ms, hors de tout multiple de 120).
 */
export const TENUE = 14 * PAS_FEU
/** Inscription du nom du logo : 9 lettres et la frise, 10 pas (MVT 5). */
export const INSCRIPTION = 10 * PAS_FEU
/** Allumage du hero après l'inscription : 30 pas (B-decisions 12, --allumage). */
export const ALLUMAGE = 30 * PAS_FEU
/** Plus rien ne bouge seul dans le hero au-delà de 5 s après la première image (WCAG 2.2.2, B-recette 10). */
export const LIMITE_HERO = 5000

const REQUETE_REDUIT = '(prefers-reduced-motion: reduce)'

/** Mouvement réduit demandé par le système. Sans `matchMedia` : non. */
export function reduit(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(REQUETE_REDUIT).matches
}

function abonnerReduit(f: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined
  const m = window.matchMedia(REQUETE_REDUIT)
  m.addEventListener?.('change', f)
  return () => m.removeEventListener?.('change', f)
}

/** `reduit()` suivi : la page change de régime si le réglage du système change. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(abonnerReduit, reduit, () => false)
}

/**
 * Vrai tant que l'élément croise la fenêtre (selon `options`). Sans `IntersectionObserver`, vrai : ce qu'on ne peut pas
 * observer n'est jamais suspendu. Avant la première réponse de l'observateur, vrai aussi.
 */
export function useInView(ref: RefObject<Element | null>, options?: IntersectionObserverInit): boolean {
  const [visible, setVisible] = useState(true)
  const seuil = options?.threshold
  const marge = options?.rootMargin
  const cleSeuil = Array.isArray(seuil) ? seuil.join(',') : String(seuil ?? 0)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver !== 'function') return
    const obs = new IntersectionObserver(
      (entrees) => {
        const e = entrees.at(-1)
        if (e) setVisible(e.isIntersecting)
      },
      { ...(marge ? { rootMargin: marge } : {}), ...(seuil === undefined ? {} : { threshold: seuil }) },
    )
    obs.observe(el)
    return () => obs.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, cleSeuil, marge])
  return visible
}

/**
 * Ancres de la présentation (MVT 5) : défilement doux seulement vers une cible à moins de deux hauteurs de fenêtre, sinon
 * saut immédiat. Jamais sous `reduce`. Le défilement doux global (`html { scroll-behavior: smooth }`) est retiré (MVT 7.3).
 */
export function comportementVers(cible: Element): ScrollBehavior {
  if (reduit()) return 'instant'
  return Math.abs(cible.getBoundingClientRect().top) < 2 * window.innerHeight ? 'smooth' : 'instant'
}

/**
 * À poser en `onClickCapture` sur la présentation. Un lien d'ancre vers une cible proche reçoit un défilement doux le temps de
 * sa navigation : la navigation reste celle du navigateur (historique, point de départ du focus, `:target`), seul son
 * défilement change. Le style posé sur `html` part à la fin du défilement.
 */
export function ancreDouce(evenement: ReactMouseEvent | MouseEvent): void {
  if (evenement.defaultPrevented || evenement.button !== 0 || evenement.metaKey || evenement.ctrlKey || evenement.shiftKey || evenement.altKey) return
  const lien = (evenement.target as Element | null)?.closest?.('a[href^="#"]')
  const id = lien?.getAttribute('href')?.slice(1)
  const cible = id ? document.getElementById(id) : null
  if (!cible || comportementVers(cible) !== 'smooth') return
  const html = document.documentElement
  html.style.scrollBehavior = 'smooth'
  let fini = false
  const retirer = (): void => {
    if (fini) return
    fini = true
    html.style.removeProperty('scroll-behavior')
    window.removeEventListener('scrollend', retirer)
  }
  window.addEventListener('scrollend', retirer)
  // Sans `scrollend` (ou sans défilement), le style part quand même : 2 s couvrent deux hauteurs de fenêtre.
  window.setTimeout(retirer, 2000)
}
