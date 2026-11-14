/**
 * Cellule des motifs en pixels d'écran entiers (CD, décision 9, critère 11 d'ARB amendé ; B-plan 1.6).
 * --cellule vaut max(2, round(2 × densité)) / densité px : 2 px CSS au nominal, au plus proche en pixels d'écran, 2 au moins.
 * Écart au nominal : 20 % au plus de la densité 1 à 3 (1,25 donne 3 pixels, 1,75 en donne 4, 2,625 en donne 5).
 * Posée sur :root avant le premier rendu (main.tsx), puis à chaque changement de densité (zoom, autre écran).
 * Pas de repli @media (resolution) : sans script, il n'y a pas de page.
 */

/** Pixels d'écran d'une cellule à la densité donnée. */
export function pixelsDeCellule(densite: number): number {
  return Math.max(2, Math.round(2 * densite))
}

/** Valeur de --cellule en px CSS à la densité donnée. */
export function cellule(densite: number): number {
  return pixelsDeCellule(densite) / densite
}

const densite = (): number => (typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1)

let suivi: (() => void) | null = null

/**
 * Pose --cellule pour la densité du moment et la suit : `matchMedia` sur la densité exacte change dès qu'elle n'est plus vraie.
 * Rend la fonction qui arrête le suivi.
 */
export function poserLaCellule(racine: HTMLElement = document.documentElement): () => void {
  suivi?.()
  const poser = (): void => {
    const d = densite()
    racine.style.setProperty('--cellule', `${cellule(d)}px`)
    if (typeof window.matchMedia !== 'function') return
    const m = window.matchMedia(`(resolution: ${d}dppx)`)
    const change = (): void => {
      m.removeEventListener?.('change', change)
      poser()
    }
    m.addEventListener?.('change', change)
    suivi = () => m.removeEventListener?.('change', change)
  }
  poser()
  return () => {
    suivi?.()
    suivi = null
  }
}
