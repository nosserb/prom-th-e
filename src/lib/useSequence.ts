/**
 * Séquence jouée (B-plan 1.7, MVP 1 et 3) : une suite d'états tenus chacun `pas[i]` ms, multiples de PAS_FEU.
 * Une seule minuterie à la fois. Suspendue hors écran (si un cadre est donné) et onglet caché, elle reprend où elle en était.
 * Un geste dans le cadre pendant la lecture l'arrête : la page prend la main (MVP 1). Les commandes de la séquence elle-même
 * (« Pause », « Reprendre », « Rejouer ») portent `data-commande-sequence` et ne comptent pas comme un geste.
 * Sous `reduce` : `jouer()` mène directement à l'état final.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { reduit, useInView } from './mouvement.ts'

export type EtatSequence = 'avant' | 'joue' | 'fini'

export interface Sequence {
  /** L'état montré : 0 avant de jouer, le dernier une fois fini, celui du moment après un geste. */
  index: number
  etat: EtatSequence
  /** Vrai entre `pause()` et `reprendre()`. Une suspension hors écran ou onglet caché n'est pas une pause. */
  enPause: boolean
  /** Joue depuis le premier état (rejoue si la séquence est finie). */
  jouer(): void
  pause(): void
  reprendre(): void
  /** Arrête la lecture là où elle est : la page prend la main. */
  arreter(): void
}

export function useSequence(pas: readonly number[], cadre?: RefObject<Element | null>): Sequence {
  const [index, setIndex] = useState(0)
  const [etat, setEtat] = useState<EtatSequence>('avant')
  const [enPause, setEnPause] = useState(false)
  const [cache, setCache] = useState(() => typeof document !== 'undefined' && document.hidden)
  const aucunCadre = useRef<Element | null>(null)
  const visible = useInView(cadre ?? aucunCadre)
  // Chaque lecture a son numéro. Une suspension garde le temps restant de l'état en cours, la reprise le consomme.
  const [tour, setTour] = useState(0)
  const suspendu = useRef<{ tour: number; index: number; restant: number } | null>(null)
  const pasRef = useRef(pas)
  useEffect(() => {
    pasRef.current = pas
  }, [pas])

  const dernier = Math.max(0, pas.length - 1)

  const jouer = useCallback(() => {
    if (reduit() || pasRef.current.length === 0) {
      setIndex(Math.max(0, pasRef.current.length - 1))
      setEtat('fini')
      return
    }
    setTour((n) => n + 1)
    setIndex(0)
    setEnPause(false)
    setEtat('joue')
  }, [])
  const pause = useCallback(() => setEnPause(true), [])
  const reprendre = useCallback(() => setEnPause(false), [])
  const arreter = useCallback(() => {
    setEnPause(false)
    setEtat((e) => (e === 'joue' ? 'fini' : e))
  }, [])

  // Onglet caché : suspendu.
  useEffect(() => {
    const suivre = (): void => setCache(document.hidden)
    document.addEventListener('visibilitychange', suivre)
    return () => document.removeEventListener('visibilitychange', suivre)
  }, [])

  // La minuterie : une seule, pour l'état en cours, avec ce qui lui reste.
  const actif = etat === 'joue' && !enPause && !cache && visible
  useEffect(() => {
    if (!actif) return
    const s = suspendu.current
    const duree = s && s.tour === tour && s.index === index ? s.restant : (pasRef.current[index] ?? 0)
    suspendu.current = null
    const depart = Date.now()
    let parti = false
    const t = window.setTimeout(() => {
      parti = true
      if (index >= dernier) setEtat('fini')
      else setIndex(index + 1)
    }, duree)
    return () => {
      window.clearTimeout(t)
      // Suspendue avant la fin de l'état : on garde ce qui lui restait.
      if (!parti) suspendu.current = { tour, index, restant: Math.max(0, duree - (Date.now() - depart)) }
    }
  }, [actif, index, dernier, tour])

  // Un geste dans le cadre pendant la lecture l'arrête.
  useEffect(() => {
    const el = cadre?.current
    if (!el || etat !== 'joue') return
    const geste = (e: Event): void => {
      if ((e.target as Element | null)?.closest?.('[data-commande-sequence]')) return
      arreter()
    }
    el.addEventListener('pointerdown', geste)
    el.addEventListener('keydown', geste)
    return () => {
      el.removeEventListener('pointerdown', geste)
      el.removeEventListener('keydown', geste)
    }
  }, [cadre, etat, arreter])

  return { index, etat, enPause, jouer, pause, reprendre, arreter }
}
