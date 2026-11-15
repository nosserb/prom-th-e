/**
 * Couleurs de la TUI hors des feuilles (CD : C-jetons-tui, point 3). Les données et les sections donnent le nom d'un mode, la
 * feuille de la TUI le traduit en jeton, dans un cadre. Aucune valeur hexadécimale dans data.ts, TuiDetail.tsx ni Validation.tsx,
 * et aucun --p-tui-* dans le code : seul semantiques.css les lit. Les feuilles sont gardées par garde.test.tsx.
 */
import { describe, expect, it } from 'vitest'
import { MODES } from '@/landing/data.ts'
import { MODE_DE_LA_TOUCHE } from '@/lib/modesTui.ts'

interface Fs {
  readFileSync(path: URL, encoding: 'utf8'): string
  readdirSync(path: URL, options: { recursive: true; encoding: 'utf8' }): string[]
}
const fs = (globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): Fs } }).process.getBuiltinModule('node:fs')
// En deux temps, comme garde.test.tsx : Vite réécrit la forme `new URL('…', import.meta.url)` en adresse du document simulé.
const ici = import.meta.url
const SRC = new URL('../../src/', ici)

/** Les valeurs hexadécimales d'une source (#rgb, #rrggbb, #rrggbbaa), avec leur ligne. Une ancre (#console) n'en est pas une. */
function hexadecimaux(source: string): string[] {
  return source.split('\n').flatMap((ligne, i) => [...ligne.matchAll(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})(?![\w-])/gi)].map((m) => `${i + 1} : ${m[0]}`))
}

/** Les jetons déclarés sous [data-cadre='tui'] dans jetons/semantiques.css : les seuls qu'un texte de la TUI peut nommer. */
function jetonsDuCadre(): string[] {
  const css = fs.readFileSync(new URL('styles/jetons/semantiques.css', SRC), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const bloc = /\[data-cadre=(['"])tui\1\]\s*\{([^{}]*)\}/.exec(css)?.[2] ?? ''
  return [...bloc.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] ?? '')
}

/** Les var(--…) d'une source qui ne sont pas des jetons du cadre, avec leur ligne. */
function horsDuCadre(source: string, jetons: readonly string[]): string[] {
  return source.split('\n').flatMap((ligne, i) =>
    [...ligne.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1] ?? '').filter((nom) => !jetons.includes(nom)).map((nom) => `${i + 1} : ${nom}`),
  )
}

const SANS_HEXADECIMAL =['landing/data.ts', 'landing/sections/TuiDetail.tsx', 'landing/sections/Validation.tsx']

describe('couleurs de la TUI dans le code', () => {
  it('le détecteur relève chaque valeur hexadécimale, et rien d’autre', () => {
    const fautif = [
      "{ key: '!', char: '!', label: 'Commande directe', color: '#ff5fd7' },",
      "['#5fafff', 'PROMETHEE.md', 'Une mémoire'], ['#FFF', '/code', 'x'], ['#af87ffcc', '@agent', 'y'],",
      "<a href=\"#console\">Console</a> <a href=\"#accueil\">Accueil</a> <a href=\"#add-ons\">#123 n'est pas 4 chiffres : #1234</a>",
      "{ key: '#', char: '#', label: 'Mémoire' }, { key: '⇧⇥' }",
    ].join('\n')
    expect(hexadecimaux(fautif)).toEqual(['1 : #ff5fd7', '2 : #5fafff', '2 : #FFF', '2 : #af87ffcc', '3 : #123'])
  })

  for (const fichier of SANS_HEXADECIMAL) {
    it(`aucune valeur hexadécimale dans ${fichier}`, () => {
      expect(hexadecimaux(fs.readFileSync(new URL(fichier, SRC), 'utf8'))).toEqual([])
    })
  }

  it('aucun --p-tui-* dans le code : seul jetons/semantiques.css lit ces primitives', () => {
    const fautes = fs
      .readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .map((nom) => nom.replaceAll('\\', '/'))
      .filter((nom) => /\.(?:ts|tsx)$/.test(nom))
      .filter((nom) => fs.readFileSync(new URL(nom, SRC), 'utf8').includes('--p-tui-'))
    expect(fautes).toEqual([])
  })

  it('le détecteur relève chaque var(--…) qui n’est pas un jeton du cadre, et rien d’autre', () => {
    const jetons = jetonsDuCadre()
    expect(jetons).toContain('--tui-alerte')
    const fautif = [
      "{ t: 'notice', color: 'var(--alerte)', text: 'Ajoutée à ta liste blanche : cargo.' },",
      "{ t: 'notice', color: 'var(--tui-code)', text: 'IA de code' }, { color: 'var(--tui-ok)' },",
      "{ color: 'var(--ambre)' }, { color: 'var(--p-tui-rose)' }, { color: 'var( --tui-ok )' }, { color: 'var(--tui-o)' },",
    ].join('\n')
    expect(horsDuCadre(fautif, jetons)).toEqual(['1 : --alerte', '3 : --ambre', '3 : --p-tui-rose', '3 : --tui-o'])
  })

  it('landing/data.ts ne nomme que des jetons qui existent sous [data-cadre=\'tui\']', () => {
    // --alerte, --ambre : noms absents du cadre (l'un est un jeton de la console, l'autre un ancien alias, parti avec l'héritage).
    expect(horsDuCadre(fs.readFileSync(new URL('landing/data.ts', SRC), 'utf8'), jetonsDuCadre())).toEqual([])
  })

  it('chaque mode de MODES a un nom, d’où la feuille tire sa couleur, et aucune couleur', () => {
    for (const mode of MODES) {
      expect(MODE_DE_LA_TOUCHE[mode.key], mode.label).toBeDefined()
      expect(Object.keys(mode)).not.toContain('color')
    }
    expect(new Set(MODES.map((m) => MODE_DE_LA_TOUCHE[m.key])).size).toBe(MODES.length)
  })
})
