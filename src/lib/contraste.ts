/**
 * Contraste WCAG 2 entre deux couleurs, à partir de la valeur calculée par le navigateur.
 * Sert à l'atelier, qui lit les jetons à l'affichage : ce qu'il montre est ce que la page peint, pas une copie des valeurs.
 * Même calcul que `.equipe/cd-contraste-final.ts` (seuil de linéarisation 0,04045, mélange arrondi à l'unité sur 255).
 */

/** Rouge, vert, bleu de 0 à 255, opacité de 0 à 1. */
export type Rgba = readonly [number, number, number, number]

/** Lit `rgb(…)`, `rgba(…)` et `color(srgb …)`, les formes que rend `getComputedStyle` pour une couleur sRGB. */
export function analyserCouleur(valeur: string): Rgba | null {
  const v = valeur.trim()
  const srgb = /^color\(srgb\s+([\d.e+-]+)\s+([\d.e+-]+)\s+([\d.e+-]+)(?:\s*\/\s*([\d.e+-]+%?))?\s*\)$/i.exec(v)
  if (srgb) {
    const [, r, g, b, a] = srgb
    return [Number(r) * 255, Number(g) * 255, Number(b) * 255, alpha(a)]
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(v)
  if (rgb) {
    const [, r, g, b, a] = rgb
    return [Number(r), Number(g), Number(b), alpha(a)]
  }
  return null
}

function alpha(a: string | undefined): number {
  if (a === undefined) return 1
  return a.endsWith('%') ? Number(a.slice(0, -1)) / 100 : Number(a)
}

/** Pose une couleur translucide sur un fond opaque. Chaque canal est arrondi à l'unité, comme une capture d'écran. */
export function superposer(haut: Rgba, bas: Rgba): Rgba {
  const a = haut[3]
  const canal = (i: 0 | 1 | 2): number => Math.round(haut[i] * a + bas[i] * (1 - a))
  return [canal(0), canal(1), canal(2), 1]
}

function lineaire(c: number): number {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

export function luminance([r, g, b]: Rgba): number {
  return 0.2126 * lineaire(r) + 0.7152 * lineaire(g) + 0.0722 * lineaire(b)
}

/** Rapport de contraste, de 1 à 21. Une couleur translucide est d'abord posée sur le fond. */
export function contraste(texte: Rgba, fond: Rgba): number {
  const t = texte[3] < 1 ? superposer(texte, fond) : texte
  const la = luminance(t)
  const lb = luminance(fond)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** `#rrggbb`, pour afficher une valeur calculée. */
export function hexa([r, g, b]: Rgba): string {
  return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`
}
