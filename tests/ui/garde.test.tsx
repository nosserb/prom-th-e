/**
 * Garde des feuilles de style (B-plan F0, critères 3, 5 et 7 d'ARB). Lit tout `src/styles` : l'héritage est parti à l'intégration
 * (phase D), et rien ne doit le faire revenir.
 * Chaque règle est d'abord éprouvée sur une feuille fautive écrite ici : une garde qui ne voit rien ne prouve rien.
 */
import { describe, expect, it } from 'vitest'

/**
 * Le programme de types de l'interface n'a pas les types de Node, et Vitest vide les imports CSS, `?raw` compris.
 * `fs` est donc pris par le module intégré, avec le seul typage utile ici.
 */
interface Fs {
  existsSync(path: URL): boolean
  readdirSync(path: URL, options: { recursive: true; encoding: 'utf8' }): string[]
  readFileSync(path: URL, encoding: 'utf8'): string
}
const fs = (globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): Fs } }).process.getBuiltinModule('node:fs')

// En deux temps : Vite réécrit la forme `new URL('…', import.meta.url)` en adresse de ressource du document simulé.
const here = import.meta.url
const ROOT = new URL('../../src/styles/', here)

interface Sheet {
  /** Chemin depuis `src/styles`, avec des `/`. */
  file: string
  css: string
}
interface Declaration {
  prop: string
  value: string
  important: boolean
  line: number
  /** Prélude du bloc qui la contient (`.bouton`, `@font-face`…). */
  parent: string
  /** Rang du bloc qui la contient (deux blocs de même prélude restent distincts), -1 au premier niveau. */
  block: number
}
interface Block {
  prelude: string
  line: number
  /** Prélude du bloc qui le contient (`@media …`), vide au premier niveau. */
  parent: string
}
interface Parsed {
  declarations: Declaration[]
  blocks: Block[]
}

/** Découpe une feuille en blocs et en déclarations, avec leur ligne. Les commentaires sont ignorés, les chaînes gardées telles quelles. */
function parse(css: string): Parsed {
  const declarations: Declaration[] = []
  const blocks: Block[] = []
  const open: string[] = []
  const openIndex: number[] = []
  let buffer = ''
  let line = 1
  let start = 1
  const flush = (end: '{' | ';' | '}'): void => {
    const text = buffer.trim()
    buffer = ''
    if (end === '{') {
      const prelude = text.replace(/\s+/g, ' ')
      blocks.push({ prelude, line: start, parent: open.at(-1) ?? '' })
      open.push(prelude)
      openIndex.push(blocks.length - 1)
      return
    }
    if (text && !text.startsWith('@')) {
      const colon = text.indexOf(':')
      if (colon > 0) {
        const raw = text.slice(colon + 1).trim()
        const important = /!\s*important\s*$/i.test(raw)
        declarations.push({ prop: text.slice(0, colon).trim().toLowerCase(), value: raw.replace(/!\s*important\s*$/i, '').trim(), important, line: start, parent: open.at(-1) ?? '', block: openIndex.at(-1) ?? -1 })
      }
    }
    if (end === '}') {
      open.pop()
      openIndex.pop()
    }
  }
  for (let i = 0; i < css.length; i++) {
    const c = css[i]
    if (c === '/' && css[i + 1] === '*') {
      const close = css.indexOf('*/', i + 2)
      const end = close === -1 ? css.length : close + 2
      line += (css.slice(i, end).match(/\n/g) ?? []).length
      i = end - 1
      continue
    }
    if (!buffer.trim()) start = line
    if (c === '"' || c === "'") {
      let j = i + 1
      while (j < css.length && css[j] !== c) j += css[j] === '\\' ? 2 : 1
      buffer += css.slice(i, j + 1)
      line += (css.slice(i, j).match(/\n/g) ?? []).length
      i = j
      continue
    }
    if (c === '\n') line++
    if (c === '{' || c === ';' || c === '}') flush(c)
    else buffer += c
  }
  return { declarations, blocks }
}

type Rule = (sheets: Sheet[]) => string[]
const at = (sheet: Sheet, line: number, message: string): string => `${sheet.file}:${line} : ${message}`

/** Les 148 noms de couleur de CSS Color 4 (CD, G-2). Cherchés comme identifiants entiers : `steelblue` est trouvé, pas `blue` dans `steelblue`. */
const NAMED_COLORS = [
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse',
  'chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta',
  'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet',
  'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green',
  'greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral',
  'lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray',
  'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple',
  'mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite',
  'navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink',
  'plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue',
  'slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen',
]
  .join(' ')
  .split(' ')
// Un nom suivi d'une parenthèse est une fonction (tan()), pas une couleur.
const COLOR = new RegExp(`#[0-9a-f]{3,8}\\b|\\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\\(|(?<![\\w-])(?:${NAMED_COLORS.join('|')})(?![\\w(-])`, 'i')
/** Une valeur sans ses noms de propriétés personnalisées ni ses chaînes : ni `--p-or-500` ni `content: 'white'` ne sont des couleurs. */
const sansNoms = (value: string): string => value.replace(/--[\w-]+/g, '').replace(/(["'])(?:(?!\1)[^\\]|\\.)*\1/g, '')
/** Teinte (degrés) et saturation (0 à 1) HSL d'une couleur hexadécimale. */
function teinte(hexa: string): { h: number; s: number } {
  const x = hexa.length <= 5 ? [...hexa.slice(1, 4)].map((c) => c + c).join('') : hexa.slice(1, 7)
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  if (d === 0) return { h: 0, s: 0 }
  const s = d / (1 - Math.abs(max + min - 1))
  const t = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: (t * 60 + 360) % 360, s }
}
/** Les quatre couleurs de la TUI (CD, T-2) : les seules primitives bleues ou violettes, lues seulement dans son cadre. */
const PRIMITIVES_TUI_FROIDES = ['--p-tui-bleu', '--p-tui-violet', '--p-tui-cyan', '--p-tui-rose']
const TUI_FROIDES = /var\(\s*--tui-(?:memoire|plan|agent|direct)\s*\)/

/** Découpe au premier niveau, hors parenthèses, crochets et chaînes : une liste à ses virgules, un sélecteur à ses combinateurs. */
function premierNiveau(texte: string, coupe: (c: string) => boolean): string[] {
  const parts: string[] = []
  let profondeur = 0
  let chaine = ''
  let courant = ''
  for (const c of texte) {
    if (chaine) chaine = c === chaine ? '' : chaine
    else if (c === '"' || c === "'") chaine = c
    else if (c === '(' || c === '[') profondeur++
    else if (c === ')' || c === ']') profondeur--
    else if (profondeur === 0 && coupe(c)) {
      parts.push(courant)
      courant = ''
      continue
    }
    courant += c
  }
  parts.push(courant)
  return parts.map((p) => p.trim()).filter(Boolean)
}
/** Le sujet d'un sélecteur : son dernier composé. */
const sujetDe = (selecteur: string): string => premierNiveau(selecteur, (c) => /[\s>+~]/.test(c)).at(-1) ?? ''
/**
 * Les classes qu'un sujet définit : sa première classe, sinon, s'il commence par :is() ou :where(), la classe du sujet de chacun
 * de leurs arguments (CD, G-3 : `.bouton > :is(svg, .occupe)` définit `.occupe`). Les autres pseudo-classes fonctionnelles
 * (`:not()`, `:has()`) et les classes qui suivent la première précisent un état : elles ne définissent rien.
 */
function classesDefinies(sujet: string): string[] {
  const premiere = /^[\w*-]*\.(-?[_a-zA-Z][\w-]*)/.exec(sujet)
  if (premiere?.[1]) return [premiere[1]]
  const dans = /^[\w*-]*:(?:is|where)\(/.exec(sujet)
  if (!dans) return []
  let profondeur = 1
  let fin = dans[0].length
  for (; fin < sujet.length && profondeur > 0; fin++) profondeur += sujet[fin] === '(' ? 1 : sujet[fin] === ')' ? -1 : 0
  return premierNiveau(sujet.slice(dans[0].length, fin - 1), (c) => c === ',').flatMap((argument) => classesDefinies(sujetDe(argument)))
}
const WIDTH_QUERY = /\b(?:min-|max-)?width\b/i
/** Le cadre de la TUI : le seul sélecteur sous lequel ses jetons de sens existent (semantiques.css). */
const CADRE_TUI = "[data-cadre='tui']"
/** Les feuilles où une couleur de la TUI peut paraître : ses trois feuilles de page et les deux fichiers de jetons. */
const FEUILLES_TUI = /^(?:jetons\/(?:primitives|semantiques)|presentation\/(?:tui|tui-detail|demo))\.css$/
const isLayout = (file: string): boolean => /^(?:console|presentation)\//.test(file) && !file.endsWith('/ossature.css')

const RULES: Record<string, Rule> = {
  'aucune couleur hors jetons/primitives.css': (sheets) =>
    sheets
      .filter((s) => s.file !== 'jetons/primitives.css')
      .flatMap((s) => parse(s.css).declarations.filter((d) => COLOR.test(sansNoms(d.value))).map((d) => at(s, d.line, `${d.prop}: ${d.value}`))),

  // Comme toute couleur vit dans primitives.css, ce test garde « rien de bleu ni de violet » (CD, G-2) : teinte de 170° à 330° et
  // saturation HSL de 15 % ou plus. Seules exceptions, les quatre couleurs de la TUI (T-2). Les primitives sont écrites en hexadécimal.
  'aucune primitive bleue ou violette, hors des quatre couleurs de la TUI': (sheets) =>
    sheets
      .filter((s) => s.file === 'jetons/primitives.css')
      .flatMap((s) =>
        parse(s.css)
          .declarations.filter((d) => d.prop.startsWith('--') && !PRIMITIVES_TUI_FROIDES.includes(d.prop))
          .flatMap((d) => [...d.value.matchAll(/#[0-9a-f]{3,8}\b/gi)].map((m) => ({ d, t: teinte(m[0]) })))
          .filter(({ t }) => t.h >= 170 && t.h <= 330 && t.s >= 0.15)
          .map(({ d, t }) => at(s, d.line, `${d.prop}: ${d.value} (teinte ${Math.round(t.h)}°, saturation ${Math.round(t.s * 100)} %)`)),
      ),

  'aucun --p- hors de jetons/': (sheets) =>
    sheets
      .filter((s) => !s.file.startsWith('jetons/'))
      .flatMap((s) => parse(s.css).declarations.filter((d) => d.prop.startsWith('--p-') || /var\(\s*--p-/.test(d.value)).map((d) => at(s, d.line, `${d.prop}: ${d.value}`))),

  'border-radius : 0, 2px, 4px ou leurs jetons': (sheets) =>
    sheets.flatMap((s) =>
      parse(s.css)
        .declarations.filter((d) => /^border(?:-[a-z]+)*-radius$/.test(d.prop))
        .filter((d) => !d.value.split(/[\s/]+/).every((v) => /^(?:0|0px|2px|4px|inherit|var\(--r-(?:0|controle|flottant)\))$/.test(v)))
        .map((d) => at(s, d.line, `${d.prop}: ${d.value}`)),
    ),

  'graisses 400, 500, 600': (sheets) =>
    sheets.flatMap((s) =>
      parse(s.css)
        .declarations.filter((d) => {
          // Dans @font-face, font-weight décrit la plage du fichier de police, pas une graisse employée.
          if (d.parent.startsWith('@font-face')) return false
          if (d.prop === 'font-weight' || /^--.*(?:graisse|weight)/.test(d.prop)) return !/^(?:400|500|600|normal|inherit|var\(--[\w-]+\))$/.test(d.value)
          if (d.prop === 'font') return [...d.value.matchAll(/(?:^|\s)(bold|bolder|lighter|[1-9]00)(?=\s|$)/g)].some((m) => !['400', '500', '600'].includes(m[1] ?? ''))
          if (d.prop === 'font-variation-settings') return [...d.value.matchAll(/['"]wght['"]\s+(\d+)/g)].some((m) => !['400', '500', '600'].includes(m[1] ?? ''))
          return false
        })
        .map((d) => at(s, d.line, `${d.prop}: ${d.value}`)),
    ),

  'ni backdrop-filter, ni animation-timeline, ni transition: all, ni texte détouré': (sheets) =>
    sheets.flatMap((s) =>
      parse(s.css)
        .declarations.filter(
          (d) =>
            /^(?:-webkit-)?backdrop-filter$/.test(d.prop) ||
            d.prop === 'animation-timeline' ||
            (d.prop === 'transition' && /(?:^|,)\s*all\b/.test(d.value)) ||
            (d.prop === 'transition-property' && /\ball\b/.test(d.value)) ||
            (/^(?:-webkit-)?background-clip$/.test(d.prop) && /\btext\b/.test(d.value)) ||
            /^(?:-webkit-)?text-stroke/.test(d.prop),
        )
        .map((d) => at(s, d.line, `${d.prop}: ${d.value}`)),
    ),

  '!important seulement dans socle/mouvement.css': (sheets) =>
    sheets
      .filter((s) => s.file !== 'socle/mouvement.css')
      .flatMap((s) => parse(s.css).declarations.filter((d) => d.important).map((d) => at(s, d.line, `${d.prop}: ${d.value} !important`))),

  'trois animations infinies au plus': (sheets) => {
    const found = sheets.flatMap((s) => parse(s.css).declarations.filter((d) => /^animation(?:-iteration-count)?$/.test(d.prop) && /\binfinite\b/.test(d.value)).map((d) => at(s, d.line, `${d.prop}: ${d.value}`)))
    return found.length > 3 ? found : []
  },

  'une classe est définie dans un seul fichier': (sheets) => {
    const owners = new Map<string, Set<string>>()
    for (const s of sheets) {
      for (const block of parse(s.css).blocks) {
        if (block.prelude.startsWith('@')) continue
        // Le coupe-circuit du mouvement réduit nomme l'indicateur qu'il garde vivant : il le précise, il ne le définit pas.
        if (s.file === 'socle/mouvement.css' && /^@media \(prefers-reduced-motion: reduce\)/.test(block.parent)) continue
        // Sujet de chaque sélecteur : le dernier composé. Sa première classe est celle qu'il définit, ou celles des sujets de ses
        // arguments s'il commence par :is() ou :where() (classesDefinies). Un composé qui commence par & (imbrication) précise son
        // parent : ses classes sont des états, pas des définitions.
        for (const selector of premierNiveau(block.prelude, (c) => c === ',')) {
          const subject = sujetDe(selector)
          if (subject.startsWith('&')) continue
          for (const name of classesDefinies(subject)) owners.set(name, (owners.get(name) ?? new Set()).add(s.file))
        }
      }
    }
    return [...owners].filter(([, files]) => files.size > 1).map(([name, files]) => `.${name} : ${[...files].join(', ')}`)
  },

  // L'axe optique de Bricolage passe par --opsz : un raccourci font remet font-variation-settings à zéro, une seule règle le repose.
  'font-variation-settings seulement dans utilitaires.css': (sheets) =>
    sheets
      .filter((s) => s.file !== 'utilitaires.css')
      .flatMap((s) => parse(s.css).declarations.filter((d) => d.prop === 'font-variation-settings').map((d) => at(s, d.line, `${d.prop}: ${d.value}`))),

  // Un titre en Bricolage pose l'axe optique de sa taille à côté de son raccourci font (critère 1 d'ARB, `.partie-titre` l'avait
  // oublié : CD, arbitrage de P3 et P7).
  'un titre en --t-affiche ou --t-titre-N pose le --opsz de son jeton': (sheets) =>
    sheets.flatMap((s) => {
      const { declarations } = parse(s.css)
      return declarations.flatMap((d) => {
        const taille = d.prop === 'font' ? /^var\(--t-(affiche|titre-[123])\)$/.exec(d.value)?.[1] : undefined
        if (!taille) return []
        const voulu = `var(--opsz-${taille})`
        return declarations.some((o) => o.block === d.block && o.prop === '--opsz' && o.value === voulu) ? [] : [at(s, d.line, `font: ${d.value} sans --opsz: ${voulu}`)]
      })
    }),

  // Jetons de la TUI (CD : C-jetons-tui). Ses couleurs ne sortent pas de son cadre : elles ne vivent que dans les feuilles de la
  // TUI et dans les jetons, les primitives ne sont lues que par les sémantiques, les sémantiques ne sont déclarées que sous le cadre.
  'les --tui-* et --p-tui-* ne paraissent que dans les feuilles de la TUI et les jetons': (sheets) =>
    sheets
      .filter((s) => !FEUILLES_TUI.test(s.file))
      .flatMap((s) => parse(s.css).declarations.filter((d) => /--(?:p-)?tui-/.test(`${d.prop} ${d.value}`)).map((d) => at(s, d.line, `${d.prop}: ${d.value}`))),

  '--p-tui-* : déclarés dans jetons/primitives.css, lus seulement par jetons/semantiques.css': (sheets) =>
    sheets.flatMap((s) =>
      parse(s.css)
        .declarations.filter((d) => (d.prop.startsWith('--p-tui-') && s.file !== 'jetons/primitives.css') || (/var\(\s*--p-tui-/.test(d.value) && s.file !== 'jetons/semantiques.css'))
        .map((d) => at(s, d.line, `${d.prop}: ${d.value}`)),
    ),

  // Bornes de T-2 (CD) : les couleurs froides de la TUI ne sont lues que sous son cadre, et leurs jetons de sens que par sa feuille.
  "--p-tui-* : lus seulement sous [data-cadre='tui']": (sheets) =>
    sheets.flatMap((s) =>
      parse(s.css)
        .declarations.filter((d) => /var\(\s*--p-tui-/.test(d.value) && d.parent.replaceAll('"', "'") !== CADRE_TUI)
        .map((d) => at(s, d.line, `${d.parent || ':racine'} { ${d.prop}: ${d.value} }`)),
    ),

  '--tui-memoire, --tui-plan, --tui-agent et --tui-direct : lus seulement dans presentation/tui.css': (sheets) =>
    sheets
      .filter((s) => s.file !== 'presentation/tui.css')
      .flatMap((s) => parse(s.css).declarations.filter((d) => TUI_FROIDES.test(d.value)).map((d) => at(s, d.line, `${d.prop}: ${d.value}`))),

  "--tui-* : déclarés seulement sous [data-cadre='tui'], dans jetons/semantiques.css": (sheets) =>
    sheets.flatMap((s) =>
      parse(s.css)
        .declarations.filter((d) => d.prop.startsWith('--tui-') && !(s.file === 'jetons/semantiques.css' && d.parent.replaceAll('"', "'") === CADRE_TUI))
        .map((d) => at(s, d.line, `${d.parent} { ${d.prop} }`)),
    ),

  'pas de requête de largeur de fenêtre dans console/ et presentation/, hors ossature.css': (sheets) =>
    sheets
      .filter((s) => isLayout(s.file))
      .flatMap((s) => parse(s.css).blocks.filter((b) => /^@media\b/i.test(b.prelude) && WIDTH_QUERY.test(b.prelude)).map((b) => at(s, b.line, b.prelude))),
}

/** Feuilles fautives, une par règle, et ce que la règle doit y relever. */
const FAULTY: Record<keyof typeof RULES, { sheets: Sheet[]; expected: string[] }> = {
  'aucune couleur hors jetons/primitives.css': {
    sheets: [
      { file: 'jetons/primitives.css', css: ':root {\n  --p-or-500: #d99a21;\n}' },
      { file: 'jetons/semantiques.css', css: ':root {\n  --or: var(--p-or-500);\n  --voile: rgb(7 6 5 / 0.72);\n}' },
      { file: 'composants/bouton.css', css: '.bouton {\n  color: var(--texte);\n  border-color: White;\n  background: color-mix(in oklab, var(--feu) 20%, transparent);\n}\n/* #fff dans un commentaire */\n.bouton-feu { outline: 1px solid #FF6500 }' },
      { file: 'composants/lien.css', css: '.a {\n  color: SteelBlue;\n  animation: orange-pulse 1s;\n  rotate: calc(tan(45deg) * 1rad);\n  content: "white";\n  background: var(--p-gold);\n}' },
    ],
    expected: ['jetons/semantiques.css:3 : --voile: rgb(7 6 5 / 0.72)', 'composants/bouton.css:3 : border-color: White', 'composants/bouton.css:7 : outline: 1px solid #FF6500', 'composants/lien.css:2 : color: SteelBlue'],
  },
  'aucune primitive bleue ou violette, hors des quatre couleurs de la TUI': {
    sheets: [
      { file: 'jetons/primitives.css', css: ':root {\n  --p-or-500: #d99a21;\n  --p-tui-bleu: #5fafff;\n  --p-ardoise: #5a6b8c;\n  --p-gris: #8a8d91;\n  --p-violet: #a0f;\n}' },
      { file: 'jetons/semantiques.css', css: ':root {\n  --lien: #3366ff;\n}' },
    ],
    expected: ['jetons/primitives.css:4 : --p-ardoise: #5a6b8c (teinte 220°, saturation 22 %)', 'jetons/primitives.css:6 : --p-violet: #a0f (teinte 280°, saturation 100 %)'],
  },
  'aucun --p- hors de jetons/': {
    sheets: [
      { file: 'jetons/alias.css', css: ':root { --or: var(--p-or-500); }' },
      { file: 'console/terminal.css', css: '.ecran {\n  background: var(--creux);\n  border-color: var( --p-trait-700);\n}' },
    ],
    expected: ['console/terminal.css:3 : border-color: var( --p-trait-700)'],
  },
  'border-radius : 0, 2px, 4px ou leurs jetons': {
    sheets: [{ file: 'composants/carte.css', css: '.a { border-radius: var(--r-controle); }\n.b { border-radius: 0 4px; }\n.c { border-radius: 18px; }\n.d { border-top-left-radius: 50%; }\n.e { border-radius: var(--rayon-bouton); }' }],
    expected: ['composants/carte.css:3 : border-radius: 18px', 'composants/carte.css:4 : border-top-left-radius: 50%', 'composants/carte.css:5 : border-radius: var(--rayon-bouton)'],
  },
  'graisses 400, 500, 600': {
    sheets: [
      { file: 'jetons/typographie.css', css: ':root {\n  --t-titre-1-graisse: 600;\n  --t-chiffre-graisse: 700;\n}' },
      { file: 'composants/texte.css', css: '.a { font-weight: 500 }\n.b { font-weight: bold }\n.c { font: 700 1rem/1.4 var(--mono) }\n.d { font: 600 1rem/1.4 var(--mono) }\n.e { font-variation-settings: "wght" 650 }\n@font-face { font-family: Essai; font-weight: 200 800 }' },
    ],
    expected: ['jetons/typographie.css:3 : --t-chiffre-graisse: 700', 'composants/texte.css:2 : font-weight: bold', 'composants/texte.css:3 : font: 700 1rem/1.4 var(--mono)', 'composants/texte.css:5 : font-variation-settings: "wght" 650'],
  },
  'ni backdrop-filter, ni animation-timeline, ni transition: all, ni texte détouré': {
    sheets: [
      {
        file: 'composants/calque.css',
        css: '.a { -webkit-backdrop-filter: blur(4px) }\n.b { animation-timeline: view() }\n.c { transition: opacity 0.16s, all 0.24s }\n.d { transition: opacity var(--court) }\n.e { background-clip: text }\n.f { -webkit-text-stroke: 1px }',
      },
    ],
    expected: [
      'composants/calque.css:1 : -webkit-backdrop-filter: blur(4px)',
      'composants/calque.css:2 : animation-timeline: view()',
      'composants/calque.css:3 : transition: opacity 0.16s, all 0.24s',
      'composants/calque.css:5 : background-clip: text',
      'composants/calque.css:6 : -webkit-text-stroke: 1px',
    ],
  },
  '!important seulement dans socle/mouvement.css': {
    sheets: [
      { file: 'socle/mouvement.css', css: '@media (prefers-reduced-motion: reduce) {\n  * { animation-duration: 1ms !important }\n}' },
      { file: 'composants/bouton.css', css: '.a {\n  color: var(--texte) ! important;\n}' },
    ],
    expected: ['composants/bouton.css:2 : color: var(--texte) !important'],
  },
  'trois animations infinies au plus': {
    sheets: [{ file: 'composants/etat.css', css: '.a { animation: tourne 1s linear infinite }\n.b { animation: pouls 2s infinite }\n.c { animation-iteration-count: infinite }\n.d { animation: feu 3s infinite alternate }' }],
    expected: ['composants/etat.css:1 : animation: tourne 1s linear infinite', 'composants/etat.css:2 : animation: pouls 2s infinite', 'composants/etat.css:3 : animation-iteration-count: infinite', 'composants/etat.css:4 : animation: feu 3s infinite alternate'],
  },
  'une classe est définie dans un seul fichier': {
    sheets: [
      {
        file: 'composants/bouton.css',
        css: ".bouton { color: var(--texte) }\n.bouton.actif, .bouton:is(.a, .b) { color: var(--or) }\n.lien { &.actif { color: var(--or) } }\n.bouton > :is(svg, .occupe) { align-self: center }\n.bouton[data-x='a b'] > .icone:not(.y, .z) { gap: 0 }",
      },
      { file: 'composants/onglets.css', css: '.onglet.actif { color: var(--or) }\n.calque .bouton { margin: 0 }\n.onglet { &.actif { color: var(--or) } }\n:where(.barre .icone, .onglet) { gap: 0 }' },
      { file: 'composants/etats.css', css: '.occupe { animation: pas 1s infinite }\n.etat-vide { gap: 0 }\n.y, .z { gap: 0 }' },
      { file: 'socle/mouvement.css', css: '@media (prefers-reduced-motion: reduce) {\n  .occupe { animation: clignote 1s infinite !important }\n}\n.etat-vide { gap: 0 }' },
      { file: 'presentation/tete.css', css: '.tete > .bouton:hover { color: var(--feu) }\n.tete .marque { gap: var(--esp-2) }\n.tete :is(.marque, .lien) { gap: 0 }' },
    ],
    // Les sujets de :is() et de :where() comptent (G-3) : .occupe dans bouton.css, .icone dans onglets.css, .lien dans tete.css.
    // Ni les arguments de :not(), ni une classe qui en suit une autre, ni un attribut à espace ne définissent rien.
    expected: [
      '.bouton : composants/bouton.css, composants/onglets.css, presentation/tete.css',
      '.lien : composants/bouton.css, presentation/tete.css',
      '.occupe : composants/bouton.css, composants/etats.css',
      '.icone : composants/bouton.css, composants/onglets.css',
      '.etat-vide : composants/etats.css, socle/mouvement.css',
    ],
  },
  'font-variation-settings seulement dans utilitaires.css': {
    sheets: [
      { file: 'utilitaires.css', css: "*,\n::before {\n  font-variation-settings: 'opsz' var(--opsz);\n}" },
      { file: 'presentation/hero.css', css: ".hero h1 {\n  font: var(--t-affiche);\n  font-variation-settings: 'opsz' 96;\n}" },
    ],
    expected: ["presentation/hero.css:3 : font-variation-settings: 'opsz' 96"],
  },
  'un titre en --t-affiche ou --t-titre-N pose le --opsz de son jeton': {
    sheets: [
      { file: 'composants/texte.css', css: '.t-titre-1 {\n  font: var(--t-titre-1);\n  --opsz: var(--opsz-titre-1);\n}\n.t-chapeau {\n  font: var(--t-chapeau);\n}' },
      { file: 'composants/partie.css', css: '.partie-titre {\n  font: var(--t-titre-1);\n  color: var(--texte);\n}\n.partie-sous {\n  font: var(--t-titre-2);\n  --opsz: var(--opsz-titre-3);\n}' },
      { file: 'presentation/hero.css', css: '.hero h1 {\n  --opsz: var(--opsz-affiche);\n}\n.hero h1 {\n  font: var(--t-affiche);\n}' },
    ],
    expected: [
      'composants/partie.css:2 : font: var(--t-titre-1) sans --opsz: var(--opsz-titre-1)',
      'composants/partie.css:6 : font: var(--t-titre-2) sans --opsz: var(--opsz-titre-2)',
      'presentation/hero.css:5 : font: var(--t-affiche) sans --opsz: var(--opsz-affiche)',
    ],
  },
  'les --tui-* et --p-tui-* ne paraissent que dans les feuilles de la TUI et les jetons': {
    sheets: [
      { file: 'jetons/primitives.css', css: ':root {\n  --p-tui-rose: #ff5fd7;\n}' },
      { file: 'jetons/semantiques.css', css: "[data-cadre='tui'] {\n  --tui-direct: var(--p-tui-rose);\n}" },
      { file: 'presentation/tui.css', css: ".tui-invite[data-mode='direct'] {\n  color: var(--tui-direct);\n}" },
      { file: 'composants/message.css', css: '.message-mot {\n  color: var(--tui-alerte);\n}' },
      { file: 'presentation/validation.css', css: '.validation-puce {\n  background: var(--tui-direct);\n}' },
    ],
    expected: ['composants/message.css:2 : color: var(--tui-alerte)', 'presentation/validation.css:2 : background: var(--tui-direct)'],
  },
  '--p-tui-* : déclarés dans jetons/primitives.css, lus seulement par jetons/semantiques.css': {
    sheets: [
      { file: 'jetons/primitives.css', css: ':root {\n  --p-tui-cyan: #5fd7d7;\n}' },
      { file: 'jetons/semantiques.css', css: "[data-cadre='tui'] {\n  --tui-plan: var(--p-tui-cyan);\n}" },
      { file: 'jetons/echelles.css', css: ':root {\n  --p-tui-gris: #9c9183;\n}' },
      { file: 'presentation/tui.css', css: '.tui-plan {\n  color: var(--p-tui-cyan);\n}' },
    ],
    expected: ['jetons/echelles.css:2 : --p-tui-gris: #9c9183', 'presentation/tui.css:2 : color: var(--p-tui-cyan)'],
  },
  "--p-tui-* : lus seulement sous [data-cadre='tui']": {
    sheets: [
      { file: 'jetons/semantiques.css', css: ":root {\n  --accent-froid: var(--p-tui-bleu);\n}\n[data-cadre='tui'] {\n  --tui-memoire: var(--p-tui-bleu);\n}\n[data-cadre=\"tui\"] {\n  --tui-plan: var(--p-tui-cyan);\n}" },
      { file: 'presentation/tui.css', css: '.tui-glyphe {\n  color: var( --p-tui-rose);\n}' },
    ],
    expected: ['jetons/semantiques.css:2 : :root { --accent-froid: var(--p-tui-bleu) }', 'presentation/tui.css:2 : .tui-glyphe { color: var( --p-tui-rose) }'],
  },
  '--tui-memoire, --tui-plan, --tui-agent et --tui-direct : lus seulement dans presentation/tui.css': {
    sheets: [
      { file: 'presentation/tui.css', css: ".tui-glyphe[data-mode='memoire'] {\n  color: var(--tui-memoire);\n}" },
      { file: 'presentation/tui-detail.css', css: '.detail-mode {\n  color: var(--tui-plan);\n  border-color: var(--tui-dim);\n}' },
      { file: 'presentation/demo.css', css: '.demo-agent { color: var( --tui-agent ) }' },
    ],
    expected: ['presentation/tui-detail.css:2 : color: var(--tui-plan)', 'presentation/demo.css:1 : color: var( --tui-agent )'],
  },
  "--tui-* : déclarés seulement sous [data-cadre='tui'], dans jetons/semantiques.css": {
    sheets: [
      { file: 'jetons/semantiques.css', css: ":root {\n  --tui-plan: var(--p-tui-cyan);\n}\n[data-cadre='tui'] {\n  --tui-plan: var(--p-tui-cyan);\n}\n[data-cadre=\"tui\"] {\n  --tui-agent: var(--p-tui-violet);\n}" },
      { file: 'presentation/tui.css', css: "[data-cadre='tui'] {\n  --tui-accent: var(--feu);\n}" },
      { file: 'presentation/demo.css', css: '.demo {\n  --tui-o: var(--ambre);\n}' },
    ],
    expected: ['jetons/semantiques.css:2 : :root { --tui-plan }', "presentation/tui.css:2 : [data-cadre='tui'] { --tui-accent }", 'presentation/demo.css:2 : .demo { --tui-o }'],
  },
  'pas de requête de largeur de fenêtre dans console/ et presentation/, hors ossature.css': {
    sheets: [
      { file: 'console/ossature.css', css: '@media (min-width: 56.25rem) { .ossature { display: grid } }' },
      { file: 'console/terminal.css', css: '@container (width > 44rem) { .ecran { gap: 0 } }\n@media (prefers-reduced-motion: reduce) { .ecran { animation: none } }\n@media (40rem <= width) { .ecran { gap: 0 } }' },
      { file: 'presentation/hero.css', css: '@media (max-height: 30rem) { .hero { min-height: 0 } }\n\n@media screen and (max-width: 37.5rem) { .hero { padding: 0 } }' },
      { file: 'composants/table.css', css: '@media (max-width: 37.5rem) { .table { display: block } }' },
    ],
    expected: ['console/terminal.css:3 : @media (40rem <= width)', 'presentation/hero.css:3 : @media screen and (max-width: 37.5rem)'],
  },
}

function read(dir: URL): Sheet[] {
  if (!fs.existsSync(dir)) throw new Error(`Dossier des styles introuvable : ${dir.href}`)
  return fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((name) => name.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('.css'))
    .map((file) => ({ file, css: fs.readFileSync(new URL(file, dir), 'utf8') }))
}

describe('garde des feuilles de style', () => {
  const guarded = read(ROOT)

  it('lit toutes les feuilles de src/styles, index.css compris, et l’héritage n’y est plus', () => {
    const fichiers = guarded.map((s) => s.file)
    expect(fichiers).toContain('index.css')
    expect(fichiers.filter((f) => /^heritage\/|alias\.css$|correctifs-heritage\.css$/.test(f))).toEqual([])
    expect(guarded.find((s) => s.file === 'index.css')?.css).not.toMatch(/heritage/)
  })

  for (const [name, rule] of Object.entries(RULES)) {
    describe(name, () => {
      it('relève chaque faute d’une feuille fautive, et rien d’autre', () => {
        expect(rule(FAULTY[name]?.sheets ?? [])).toEqual(FAULTY[name]?.expected)
      })

      it('src/styles la respecte', () => {
        expect(rule(guarded)).toEqual([])
      })
    })
  }
})

// ------------------------------------------------------------------ Titres

/** Un composant : chemin depuis `src`, avec des `/`, et son texte. */
interface Source {
  file: string
  text: string
}

/** Longueur du bloc qui ouvre `texte` : jusqu'au premier `>` (balise) ou à l'accolade fermante (expression), hors des chaînes. */
function bloc(texte: string, fin: '>' | '}'): number {
  let profondeur = 0
  let chaine = ''
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i]
    if (chaine) {
      if (c === chaine) chaine = ''
    } else if (c === '"' || c === "'" || c === '`') chaine = c
    else if (c === '{') profondeur++
    else if (c === '}') {
      profondeur--
      if (fin === '}' && profondeur === 0) return i + 1
    } else if (c === '>' && fin === '>' && profondeur === 0) return i
  }
  return texte.length
}

/**
 * Chaque <h1> à <h4> écrit dans un composant porte une classe .t-* (CD, D-arbitrage-integration §1 c) : un titre a le style de
 * texte de son rôle, rien ne le règle sur la balise. Chaque chaîne de son className en a une, chaque branche d'un choix comprise.
 * Les titres d'une réponse du modèle sont des paragraphes de .markdown (lib/markdown.tsx), réglés par markdown.css.
 */
function titresSansStyle(sources: Source[]): string[] {
  const fautes: string[] = []
  for (const { file, text } of sources)
    for (const m of text.matchAll(/<h([1-4])[\s>]/g)) {
      const debut = m.index ?? 0
      const balise = text.slice(debut, debut + bloc(text.slice(debut), '>'))
      const attribut = /\sclassName=(["'{])/.exec(balise)
      let chaines: string[] = []
      if (attribut) {
        const reste = balise.slice(attribut.index + attribut[0].length - 1)
        const valeur = attribut[1] === '{' ? reste.slice(0, bloc(reste, '}')) : reste.slice(0, reste.indexOf(attribut[1] ?? '"', 1) + 1)
        chaines = [...valeur.matchAll(/(["'`])((?:(?!\1)[^\\])*)\1/g)].map((x) => x[2] ?? '')
      }
      if (chaines.length === 0 || chaines.some((c) => !/(^|\s)t-[a-z]/.test(c))) fautes.push(`${file}:${text.slice(0, debut).split('\n').length} : <h${m[1]}>`)
    }
  return fautes
}

describe('titres : chaque h1 à h4 porte sa classe .t-*', () => {
  it('relève chaque titre fautif d’un composant écrit ici, et rien d’autre', () => {
    const essai = [
      'const a = <h1 className="t-titre-2 page-titre" tabIndex={-1}>Titre</h1>',
      'const b = <h2 className="sr">Caché</h2>',
      'const c = <h3>Nu</h3>',
      "const d = <h2 id={x} className={ouvert ? 't-titre-3 x' : 'y'}>Choix</h2>",
      'const e = <h4 onClick={() => f(a > b)} className="t-note">Ok</h4>',
      'const g = (',
      '  <h2',
      '    id={titre}',
      "    className={question ? 't-interface q' : 'r t-titre-3'}",
      '  >',
      '    Ok',
      '  </h2>',
      ')',
      'const h = <header className="tete"><hr /></header>',
    ].join('\n')
    expect(titresSansStyle([{ file: 'essai.tsx', text: essai }])).toEqual(['essai.tsx:2 : <h2>', 'essai.tsx:3 : <h3>', 'essai.tsx:4 : <h2>'])
  })

  it('src la respecte, hors de lib/markdown.tsx', () => {
    const SRC = new URL('../../src/', here)
    const sources = fs
      .readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .map((f) => f.replaceAll('\\', '/'))
      .filter((f) => f.endsWith('.tsx') && f !== 'lib/markdown.tsx')
      .map((file) => ({ file, text: fs.readFileSync(new URL(file, SRC), 'utf8') }))
    expect(sources.length).toBeGreaterThan(30)
    expect(titresSansStyle(sources)).toEqual([])
  })
})

/**
 * Le dessin du logo garde ses couleurs écrites (CD, D-arbitrage-visuel V-4 et V-5 : gelé, il ne suit pas la palette). Celles qui
 * ont une primitive doivent la valoir : deux sources qui divergent se verraient ici, pas à l'œil.
 */
describe('logo : les couleurs du dessin qui ont une primitive la valent', () => {
  const primitives = fs.readFileSync(new URL('jetons/primitives.css', ROOT), 'utf8')
  const brand = fs.readFileSync(new URL('../components/brand.tsx', ROOT), 'utf8')
  const primitive = (nom: string): string => {
    const valeur = new RegExp(`${nom}:\\s*(#[0-9a-f]{6})\\s*;`, 'i').exec(primitives)?.[1]
    if (!valeur) throw new Error(`${nom} introuvable dans primitives.css`)
    return valeur.toLowerCase()
  }
  const hexas = (texte: string): string[] => [...texte.matchAll(/'(#[0-9a-f]{6})'/gi)].map((m) => (m[1] ?? '').toLowerCase())
  const constante = (nom: string): string => new RegExp(`const ${nom} = ([^\\n]+)`).exec(brand)?.[1] ?? ''

  it('BRONZE vaut --p-bronze', () => {
    expect(hexas(constante('BRONZE'))).toEqual([primitive('--p-bronze')])
  })

  it('les deux braises les plus chaudes valent --marque-ambre et --marque-feu, et le repli vaut --marque-ambre', () => {
    expect(hexas(constante('BRAISES_TEINTES')).slice(-2)).toEqual([primitive('--marque-ambre'), primitive('--marque-feu')])
    const replis = [...brand.matchAll(/BRAISES_TEINTES\[[^\]]*\] \?\? '(#[0-9a-f]{6})'/gi)].map((m) => (m[1] ?? '').toLowerCase())
    expect(replis.length).toBeGreaterThan(0)
    for (const repli of replis) expect(repli).toBe(primitive('--marque-ambre'))
  })
})

// ------------------------------------------------------------------ Couleurs écrites dans le code (G-1)

/** Un fichier de code ou un SVG : chemin depuis la racine du projet, avec des `/`, et son texte. */
interface Fichier {
  file: string
  text: string
}

/** Les commentaires d'un fichier de code, blanchis (lignes gardées). `//` après `:` (une adresse) ou dans une chaîne n'en est pas un. */
const sansCommentaires = (texte: string): string =>
  texte.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\w])\/\/[^\n]*/g, (m, avant: string) => avant + ' '.repeat(m.length - avant.length))

/** Une couleur écrite : `#` et 3, 4, 6 ou 8 chiffres hexadécimaux, ou une fonction de couleur avec des nombres. `#accueil` n'en est pas une. */
const COULEUR_ECRITE = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![\w-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(\s*[-\d.]/gi

/**
 * Exceptions nommées (CD, G-1), chacune avec sa raison. Une exception vaut pour un fichier et, s'il y a lieu, pour les lignes qui
 * portent son motif : une couleur ajoutée ailleurs dans le même fichier est relevée.
 */
const EXCEPTIONS_COULEUR: { file: string; ligne?: RegExp; raison: string }[] = [
  { file: 'public/favicon.svg', raison: 'dessin du logo, gelé' },
  {
    file: 'src/components/brand.tsx',
    ligne: /^const (?:NAME_GOLD|BRONZE|FLAME_COLORS|BRAISES_TEINTES)\b[^=]*= |BRAISES_TEINTES\[[^\]]*\] \?\? '#/,
    raison: 'dessin du logo, gelé (BRONZE et les braises valent leurs primitives, test plus haut)',
  },
  { file: 'src/atelier/Primitives.tsx', ligne: /<span className="t-donnee">#8b8a5a<\/span>/, raison: 'le texte de l’atelier nomme la teinte du commentaire de code (T-1)' },
]

function couleursEcrites(fichiers: Fichier[]): string[] {
  const fautes: string[] = []
  for (const { file, text } of fichiers) {
    const lignes = sansCommentaires(text).split('\n')
    lignes.forEach((ligne, i) => {
      if (EXCEPTIONS_COULEUR.some((e) => e.file === file && (!e.ligne || e.ligne.test(ligne.trim())))) return
      for (const m of ligne.matchAll(COULEUR_ECRITE)) fautes.push(`${file}:${i + 1} : ${m[0]}`)
    })
  }
  return fautes
}

describe('couleurs écrites dans le code et les SVG : aucune hors des exceptions nommées (G-1)', () => {
  it('relève chaque couleur écrite d’un fichier fautif, et rien d’autre', () => {
    const essai: Fichier[] = [
      {
        file: 'src/console/Essai.tsx',
        text: [
          "const a = '#ff6500'",
          "const b = <a href=\"#accueil\" style={{ color: 'rgb(255 0 0)' }}>Accueil</a>",
          '// #fff dans un commentaire, et une adresse : https://example.test/#abc',
          "const c = { fond: 'var(--fond)', lien: '#console', vide: '#add-x' }",
          '/* rgba(0, 0, 0, 0.5) */ const d = <rect fill="#ABC" />',
        ].join('\n'),
      },
      { file: 'src/components/brand.tsx', text: "const BRONZE = '#9a6b1c'\nconst AUTRE = '#123456'\nteinte: BRAISES_TEINTES[0] ?? '#ff9900' })" },
      { file: 'public/favicon.svg', text: '<svg><rect fill="#ffd700"/></svg>' },
      { file: 'public/autre.svg', text: '<svg><rect fill="#ffd700"/></svg>' },
    ]
    expect(couleursEcrites(essai)).toEqual([
      'src/console/Essai.tsx:1 : #ff6500',
      'src/console/Essai.tsx:2 : rgb(2',
      'src/console/Essai.tsx:5 : #ABC',
      'src/components/brand.tsx:2 : #123456',
      'public/autre.svg:1 : #ffd700',
    ])
  })

  const RACINE = new URL('../../', here)
  const lire = (dossier: string, garder: (f: string) => boolean): Fichier[] =>
    fs
      .readdirSync(new URL(dossier, RACINE), { recursive: true, encoding: 'utf8' })
      .map((f) => `${dossier}${f.replaceAll('\\', '/')}`)
      .filter(garder)
      .map((file) => ({ file, text: fs.readFileSync(new URL(file, RACINE), 'utf8') }))
  const code = lire('src/', (f) => /\.tsx?$/.test(f))
  const svg = lire('public/', (f) => f.endsWith('.svg'))

  it('src/**/*.{ts,tsx} et public/*.svg la respectent', () => {
    expect(code.length).toBeGreaterThan(50)
    expect(svg.map((s) => s.file)).toContain('public/favicon.svg')
    expect(couleursEcrites([...code, ...svg])).toEqual([])
  })

  it('chaque exception nommée sert encore', () => {
    for (const e of EXCEPTIONS_COULEUR) {
      const f = [...code, ...svg].find((x) => x.file === e.file)
      expect(f, `${e.file} : ${e.raison}`).toBeDefined()
      const lignes = sansCommentaires(f?.text ?? '').split('\n').filter((l) => !e.ligne || e.ligne.test(l.trim()))
      expect(lignes.some((l) => l.match(COULEUR_ECRITE)), `${e.file} : ${e.raison}`).toBe(true)
    }
  })

  it('les quatre couleurs froides de la TUI ne sont lues par aucun composant (T-2)', () => {
    expect(code.filter((f) => /--(?:p-)?tui-(?:memoire|plan|agent|direct|bleu|violet|cyan|rose)\b/.test(sansCommentaires(f.text))).map((f) => f.file)).toEqual([])
  })
})
