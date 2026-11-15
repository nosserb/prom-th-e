/**
 * Cellule des motifs en pixels d'écran entiers (CD, décision 9, critère 11 d'ARB amendé ; B-plan 1.6).
 * --cellule vaut max(2, round(2 × densité)) / densité px : 2 px CSS au nominal, au plus proche en pixels d'écran, 2 au moins.
 * Écart au nominal : 20 % au plus de la densité 1 à 3 (1,25 donne 3 pixels, 1,75 en donne 4, 2,625 en donne 5).
 * Posée sur :root avant le premier rendu (main.tsx), puis à chaque changement de densité (zoom, autre écran).
 * Pas de repli @media (resolution) : sans script, il n'y a pas de page.
 * --demi-cellule, posée avec elle, sert au dessin à une cellule par pixel nominal (la flamme de l'onglet de la démo TUI, recette D,
 * RD-4). La moitié de --cellule ferait 1,5 pixel d'écran à 1,25 et à 1,5 : elle a donc sa propre règle, plus bas.
 */

/** Pixels d'écran d'une cellule à la densité donnée. */
export function pixelsDeCellule(densite: number): number {
  return Math.max(2, Math.round(2 * densite))
}

/** Valeur de --cellule en px CSS à la densité donnée. */
export function cellule(densite: number): number {
  return pixelsDeCellule(densite) / densite
}

/**
 * Pixels d'écran d'une demi-cellule : au plus proche de la densité, 1 au moins, sans passer 1,2 px CSS (20 % au-dessus du
 * nominal, la borne de la cellule). Au-delà, un pixel de moins. À 1,5, 2 pixels feraient 1,33 px CSS : la flamme de l'onglet,
 * 22 demi-cellules de haut, ferait 29,3 px et sortirait de l'onglet (29 px sous son filet). Elle en prend 1, comme à 1 et 1,25.
 */
export function pixelsDeDemiCellule(densite: number): number {
  const auPlusPres = Math.max(1, Math.round(densite))
  return auPlusPres / densite <= 1.2 + 1e-9 ? auPlusPres : Math.max(1, auPlusPres - 1)
}

/** Valeur de --demi-cellule en px CSS à la densité donnée. */
export function demiCellule(densite: number): number {
  return pixelsDeDemiCellule(densite) / densite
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
    racine.style.setProperty('--demi-cellule', `${demiCellule(d)}px`)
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
