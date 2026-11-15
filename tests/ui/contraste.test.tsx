import { describe, expect, it } from 'vitest'
import { analyserCouleur, contraste, hexa, superposer, type Rgba } from '@/lib/contraste.ts'

// Valeurs d'ARB 2.1 et rapports attendus : ceux qu'imprime `.equipe/cd-contraste-final.ts`, arrondis au centième.
const hex = (h: string): Rgba => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 1]
const r2 = (n: number): number => Math.round(n * 100) / 100

describe('contraste', () => {
  it('lit les trois formes que rend getComputedStyle', () => {
    expect(analyserCouleur('rgb(245, 240, 232)')).toEqual([245, 240, 232, 1])
    expect(analyserCouleur('rgba(7, 6, 5, 0.72)')).toEqual([7, 6, 5, 0.72])
    const srgb = analyserCouleur('color(srgb 1 0.6 0 / 0.32)')
    expect(srgb?.map((c) => r2(c))).toEqual([255, 153, 0, 0.32])
    expect(analyserCouleur('canvastext')).toBeNull()
  })

  it('retrouve les rapports du Creative Director', () => {
    expect(r2(contraste(hex('#f5f0e8'), hex('#070605')))).toBe(17.85)
    expect(r2(contraste(hex('#968b7d'), hex('#241e18')))).toBe(4.93)
    expect(r2(contraste(hex('#ec5156'), hex('#241e18')))).toBe(4.61)
    expect(r2(contraste(hex('#7a6a59'), hex('#241e18')))).toBe(3.17)
    expect(r2(contraste(hex('#1d0f00'), hex('#ff9900')))).toBe(8.75)
    expect(r2(contraste(hex('#f5f0e8'), hex('#7b604e')))).toBe(5.11)
  })

  it('pose le voile avant de mesurer, comme une capture', () => {
    const voile: Rgba = [7, 6, 5, 0.72]
    const texte = superposer(voile, hex('#f5f0e8'))
    const fond = superposer(voile, hex('#0a0908'))
    expect(hexa(texte)).toBe('#4a4845')
    expect(hexa(fond)).toBe('#080706')
    expect(r2(contraste(texte, fond))).toBe(2.21)
  })
})

/**
 * Les jetons eux-mêmes, lus dans les feuilles : une valeur qui redescend sous le seuil fait échouer ce test (ARB critère 13).
 * Le programme de types de l'interface n'a pas les types de Node, et Vitest vide les imports CSS : `fs` vient du module intégré.
 */
interface Fs {
  readFileSync(path: URL, encoding: 'utf8'): string
}
const fs = (globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): Fs } }).process.getBuiltinModule('node:fs')
// En deux temps : Vite réécrit la forme `new URL('…', import.meta.url)` en adresse de ressource du document simulé.
const here = import.meta.url
const JETONS = new URL('../../src/styles/jetons/', here)

/** Déclarations `--nom: valeur` de primitives.css et semantiques.css, puis résolution des var() jusqu'à une couleur #rrggbb. */
function lireJetons(): (nom: string) => Rgba {
  const valeurs = new Map<string, string>()
  for (const fichier of ['primitives.css', 'semantiques.css']) {
    const css = fs.readFileSync(new URL(fichier, JETONS), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const [, nom, valeur] of css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) if (nom && valeur && !valeurs.has(nom)) valeurs.set(nom, valeur.trim())
  }
  const resoudre = (nom: string, pas = 0): string => {
    const v = valeurs.get(nom)
    if (v === undefined || pas > 8) throw new Error(`jeton introuvable : ${nom}`)
    const renvoi = /^var\((--[\w-]+)\)$/.exec(v)
    return renvoi?.[1] ? resoudre(renvoi[1], pas + 1) : v
  }
  return (nom) => {
    const v = resoudre(nom)
    if (!/^#[0-9a-f]{6}$/i.test(v)) throw new Error(`${nom} ne se résout pas en #rrggbb : ${v}`)
    return hex(v)
  }
}

/** Distance dans OKLab : au-delà de 0,05, deux couleurs de même clarté se distinguent à l'œil. */
function ecart(a: Rgba, b: Rgba): number {
  const lab = ([r, g, b]: Rgba): number[] => {
    const lin = (c: number): number => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)
    const [R, G, B] = [lin(r), lin(g), lin(b)]
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
    const m = Math.cbrt(0.2119034982 * R + 0.6806995457 * G + 0.1073969561 * B)
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
  }
  const [x, y] = [lab(a), lab(b)]
  return Math.hypot((x[0] ?? 0) - (y[0] ?? 0), (x[1] ?? 0) - (y[1] ?? 0), (x[2] ?? 0) - (y[2] ?? 0))
}

describe('jetons de couleur, lus dans les feuilles', () => {
  const jeton = lireJetons()
  const FONDS = ['--creux', '--fond', '--surface-1', '--surface-2', '--surface-3']
  const TEXTES = ['--texte', '--texte-2', '--texte-3', '--or', '--ambre', '--patine', '--danger', '--code-commentaire']
  const CODE = ['--code-commande', '--code-parametre', '--code-chaine', '--code-variable', '--code-nombre', '--code-operateur', '--code-commentaire', '--code-mot', '--code-type']

  it('chaque couleur de texte fait 4,5:1 au moins sur les cinq fonds', () => {
    const echecs = TEXTES.flatMap((t) => FONDS.filter((f) => contraste(jeton(t), jeton(f)) < 4.5).map((f) => `${t} sur ${f} : ${r2(contraste(jeton(t), jeton(f)))}`))
    expect(echecs).toEqual([])
  })

  it('chaque couleur de code fait 4,5:1 au moins sur le fond creux, que tout bloc de code peint', () => {
    const echecs = CODE.filter((c) => contraste(jeton(c), jeton('--creux')) < 4.5).map((c) => `${c} : ${r2(contraste(jeton(c), jeton('--creux')))}`)
    expect(echecs).toEqual([])
  })

  // TUI (CD : C-jetons-tui) : du texte de TUI sur le fond du cadre, --creux ou --fond. Les rapports du CD vont de 5,08 à 18,49.
  const TUI = ['--tui-accent', '--tui-dim', '--tui-ok', '--tui-danger', '--tui-alerte', '--tui-code', '--tui-direct', '--tui-memoire', '--tui-plan', '--tui-agent']

  it('chaque couleur de texte de la TUI fait 4,5:1 au moins sur les deux fonds possibles du cadre', () => {
    const echecs = TUI.flatMap((t) => ['--creux', '--fond'].filter((f) => contraste(jeton(t), jeton(f)) < 4.5).map((f) => `${t} sur ${f} : ${r2(contraste(jeton(t), jeton(f)))}`))
    expect(echecs).toEqual([])
    expect(r2(contraste(jeton('--tui-direct'), jeton('--fond')))).toBe(7.46)
  })

  it('les lignes d’un diff de la TUI se lisent sur leur fond (9,37 et 8,73, CD)', () => {
    expect(r2(contraste(jeton('--tui-moins'), jeton('--tui-moins-fond')))).toBe(9.37)
    expect(r2(contraste(jeton('--tui-plus'), jeton('--tui-plus-fond')))).toBe(8.73)
  })

  it('le commentaire reste distinct de la cendre et de l’opérateur, qui ont presque sa clarté', () => {
    expect(ecart(jeton('--code-commentaire'), jeton('--texte-3'))).toBeGreaterThan(0.05)
    expect(ecart(jeton('--code-commentaire'), jeton('--code-operateur'))).toBeGreaterThan(0.05)
  })

  it('les séries des graphiques font 3:1 au moins sur les cinq fonds (WCAG 1.4.11), et la première est neutre (CD, arbitrage P2-P9 §1)', () => {
    const echecs = ['--serie-1', '--serie-2'].flatMap((s) => FONDS.filter((f) => contraste(jeton(s), jeton(f)) < 3).map((f) => `${s} sur ${f} : ${r2(contraste(jeton(s), jeton(f)))}`))
    expect(echecs).toEqual([])
    // La donnée est en cendre, pas en or : l'or est réservé à la sélection et à l'élément courant.
    expect(jeton('--serie-1')).toEqual(jeton('--texte-3'))
    expect(r2(contraste(jeton('--serie-1'), jeton('--fond')))).toBe(5.96)
    expect(r2(contraste(jeton('--serie-1'), jeton('--surface-1')))).toBe(5.68)
  })
})
