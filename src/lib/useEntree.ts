/**
 * Entrée d'une section dans la fenêtre (B-plan 1.7, MVP 3) : déclenche une séquence une seule fois par chargement et par clé.
 * Le registre est un module : revenir de la console ne rejoue rien, la section montre son état final.
 * Sans `IntersectionObserver` ou sous `reduce` : toujours faux. Le texte n'attend jamais ce signal pour être là (critère M9).
 */
import { useEffect, useState, type RefObject } from 'react'
import { useReducedMotion } from './mouvement.ts'

const dejaEntrees = new Set<string>()

/** Pour les tests : oublie les clés déjà déclenchées, comme un nouveau chargement. */
export function oublierLesEntrees(): void {
  dejaEntrees.clear()
}

/** Paliers de l'observateur : de 5 en 5 %, pour suivre aussi un élément plus haut que la fenêtre. */
const PALIERS = Array.from({ length: 21 }, (_, i) => i / 20)

/**
 * Vrai à partir du moment où l'élément est visible à `seuil` (60 % par défaut), ou remplit `seuil` de la fenêtre s'il est plus
 * haut qu'elle. Une fois vrai, le reste tant que le composant est monté. Une clé déjà déclenchée ne l'est plus de ce chargement.
 */
export function useEntree(ref: RefObject<Element | null>, cle: string, seuil = 0.6): boolean {
  const reduce = useReducedMotion()
  const [entree, setEntree] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || reduce || typeof IntersectionObserver !== 'function' || dejaEntrees.has(cle)) return
    const obs = new IntersectionObserver(
      (entrees) => {
        for (const e of entrees) {
          if (!e.isIntersecting) continue
          const fenetre = e.rootBounds?.height ?? window.innerHeight
          const haut = e.boundingClientRect.height > fenetre
          const assez = haut ? e.intersectionRect.height >= seuil * fenetre - 0.5 : e.intersectionRatio >= seuil - 0.001
          if (!assez || dejaEntrees.has(cle)) continue
          dejaEntrees.add(cle)
          obs.disconnect()
          setEntree(true)
          return
        }
      },
      { threshold: [...new Set([...PALIERS, seuil])].sort((a, b) => a - b) },
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [ref, cle, seuil, reduce])
  return entree
}
