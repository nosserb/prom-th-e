/**
 * Seuils (RESP 2, B-responsive 2) : le seul endroit où le script connaît un seuil. Les feuilles les écrivent en rem, en tête
 * d'echelles.css. Un test compare ces valeurs à ce commentaire et refuse toute requête de média ou de conteneur qui en sort.
 */
import { useCallback, useSyncExternalStore } from 'react'

/** Seuils de fenêtre, en rem : sous 37,5 « étroit », sous 56,25 « moyen », sous 75 « large », au-delà « ample ». */
export const SEUILS_FENETRE_REM = { etroit: 37.5, moyen: 56.25, large: 75 } as const

/** La règle de hauteur, à part : sous 30 rem, plus rien de collant, les dialogues prennent toute la hauteur. */
export const SEUIL_HAUTEUR_REM = 30

/** Pas de conteneur, en rem. */
export const PAS_CONTENEUR_REM = [28, 44, 56] as const

/** Sous ce seuil de fenêtre, la console passe à la barre haute et au tiroir (le tiroir se ferme si la fenêtre s'élargit). */
export const SEUIL_TIROIR_REM = SEUILS_FENETRE_REM.moyen

/** Sous cette place disponible, `Segmented` au-delà de 4 choix devient une liste native. */
export const SEUIL_LISTE_REM = PAS_CONTENEUR_REM[0]

/** Taille d'un rem en px, lue sur la racine (le réglage de texte du navigateur). 16 sans document. */
export function pxParRem(): number {
  if (typeof document === 'undefined') return 16
  return Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
}

/** Requête de média « au moins ce seuil », écrite de l'étroit vers le large. */
export const auMoins = (rem: number): string => `(width >= ${rem}rem)`

const requete = (rem: number): MediaQueryList | null =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(auMoins(rem)) : null

/**
 * Vrai tant que la fenêtre fait au moins `rem` de large, suivi : franchir le seuil redessine (une bascule en JS passe par ici,
 * pour qu'un seul arbre existe à la fois, barre latérale ou tiroir). Faux sans `matchMedia`.
 */
export function useAuMoins(rem: number): boolean {
  const suivre = useCallback(
    (rappel: () => void): (() => void) => {
      const m = requete(rem)
      m?.addEventListener?.('change', rappel)
      return () => m?.removeEventListener?.('change', rappel)
    },
    [rem],
  )
  return useSyncExternalStore(suivre, () => requete(rem)?.matches ?? false, () => false)
}

/** La requête de la fenêtre basse, celle des feuilles (echelles.css). */
export const REQUETE_FENETRE_BASSE = `(height < ${SEUIL_HAUTEUR_REM}rem)`

const fenetreBasse = (): MediaQueryList | null =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(REQUETE_FENETRE_BASSE) : null
const suivreFenetreBasse = (rappel: () => void): (() => void) => {
  const m = fenetreBasse()
  m?.addEventListener?.('change', rappel)
  return () => m?.removeEventListener?.('change', rappel)
}

/** Vrai tant que la fenêtre fait moins de 30 rem de haut (zoom à 400 %, téléphone couché), suivi. Faux sans `matchMedia`. */
export function useFenetreBasse(): boolean {
  return useSyncExternalStore(suivreFenetreBasse, () => fenetreBasse()?.matches ?? false, () => false)
}
