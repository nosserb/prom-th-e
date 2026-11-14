/**
 * Horloge du feu (MVT 5, MVT 8, ARB M1 et M3) : une seule minuterie pour toutes les flammes et les braises, au pas de
 * PAS_FEU. Elle ne tourne que si quelqu'un l'écoute et que l'onglet est visible : aucune flamme à l'écran, aucun réveil.
 * La flamme du menu et celle d'un tour du Cerveau vacillent donc ensemble.
 */
import { useEffect, useRef, type RefObject } from 'react'
import { PAS_FEU, useInView, useReducedMotion } from './mouvement.ts'

/** Reçoit le numéro du pas, qui ne fait que croître pendant le chargement. */
export type Tic = (pas: number) => void

const abonnes = new Set<Tic>()
let minuterie: number | undefined
let pas = 0
let suitLaVisibilite = false

function battre(): void {
  pas++
  for (const f of [...abonnes]) f(pas)
}

function demarrer(): void {
  if (minuterie !== undefined || abonnes.size === 0 || document.hidden) return
  minuterie = window.setInterval(battre, PAS_FEU)
}

function arreter(): void {
  if (minuterie === undefined) return
  window.clearInterval(minuterie)
  minuterie = undefined
}

/**
 * Écoute l'horloge. Le premier pas est donné tout de suite : une flamme qui s'allume part dans la même image, pas 120 ms
 * plus tard (MVT 18). Rend la fonction qui arrête l'écoute ; la dernière arrête l'horloge.
 */
export function abonnerAuFeu(f: Tic): () => void {
  if (!suitLaVisibilite) {
    suitLaVisibilite = true
    document.addEventListener('visibilitychange', () => (document.hidden ? arreter() : demarrer()))
  }
  abonnes.add(f)
  demarrer()
  f(pas)
  return () => {
    abonnes.delete(f)
    if (abonnes.size === 0) arreter()
  }
}

/** Pour les tests et les mesures : l'horloge tourne-t-elle ? */
export const feuEnMarche = (): boolean => minuterie !== undefined

/**
 * Bat au rythme du feu tant que `actif` est vrai et que `cible` est à l'écran. Jamais sous `reduce` : la flamme est fixe et
 * l'état est écrit ailleurs (MVT 18).
 */
export function useFeu(actif: boolean, cible: RefObject<Element | null>, tic: Tic): void {
  const reduce = useReducedMotion()
  const visible = useInView(cible)
  const dernier = useRef(tic)
  useEffect(() => {
    dernier.current = tic
  }, [tic])
  useEffect(() => {
    if (!actif || reduce || !visible) return
    return abonnerAuFeu((n) => dernier.current(n))
  }, [actif, reduce, visible])
}
