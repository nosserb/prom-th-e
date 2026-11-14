/**
 * Identité de Prométhée : la flamme sur son pupitre, le nom en capitales antiques, la frise grecque.
 * Les grilles de pixels viennent telles quelles de la TUI (prmt_tui.py).
 * Tout ce qui vacille bat sur l'horloge du feu (lib/feu.ts) : une minuterie pour toutes les flammes et les braises.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type Ref, type RefObject } from 'react'
import { useFeu } from '@/lib/feu.ts'
import { ALLUMAGE, INSCRIPTION, PAS_FEU, reduit } from '@/lib/mouvement.ts'

const ANTIQUE: Record<string, readonly string[]> = {
  P: ['######.', '.##..##', '.##..##', '.##..##', '.#####.', '.##....', '.##....', '.##....', '.##....', '####...'],
  R: ['######..', '.##..##.', '.##..##.', '.##..##.', '.#####..', '.##.##..', '.##..##.', '.##..##.', '.##...##', '####..##'],
  O: ['..####..', '.##..##.', '##....##', '##....##', '##....##', '##....##', '##....##', '##....##', '.##..##.', '..####..'],
  M: ['##.....##', '###...###', '####.####', '##.###.##', '##..#..##', '##.....##', '##.....##', '##.....##', '##.....##', '###...###'],
  E: ['########', '.##...##', '.##....#', '.##..#..', '.#####..', '.##..#..', '.##.....', '.##....#', '.##...##', '########'],
  T: ['########', '#..##..#', '...##...', '...##...', '...##...', '...##...', '...##...', '...##...', '...##...', '..####..'],
  H: ['###...###', '.##...##.', '.##...##.', '.##...##.', '.#######.', '.##...##.', '.##...##.', '.##...##.', '.##...##.', '###...###'],
}
const NAME = 'PROMÉTHÉE'
const NAME_GOLD = ['#ffe9a0', '#ffdf87', '#ffd75f', '#f5c542', '#e6b432', '#d7a32a', '#c79325', '#b8841f', '#a8751a', '#99681a', '#99681a', '#8a5c16']
const BRONZE = '#9a6b1c'
const MEANDER = ['#######.', '......#.', '####..#.', '#..#..#.', '#.....#.', '#######.']
const FLAME_ART = [
  '.........R........', '.........RR.......', '........ROR.......', '.......ROOR...R...', '....R..ROGOR.RR...', '....RR.ROGGORROR..',
  '...ROOROGYGOROOR..', '..ROOOGGYYGGOOOR..', '..ROOGGYYYYGGOOR..', '..ROGGYYYYYYGGOR..', '..DROGGYYYYGGORD..', '...DROOGGGGOORD...',
  '....DDRROORRDD....', '.LLLLLLLLLLLLLLLL.', '.bBBBBBBBBBBBBBBb.', '..bbbbbbbbbbbbbb..', '...bBBBBBBBBBBb...', '...bBMMMMMMMMBb...',
  '...bBMBBBBBBMBb...', '...bBMMMMMMMMBb...', '...bBBBBBBBBBBb...', '..bbbbbbbbbbbbbb..',
]
const FLAME_COLORS: Record<string, string> = { Y: '#ffffaf', G: '#ffd700', O: '#ff8700', R: '#ff5f00', D: '#d70000', L: '#d7875f', M: '#d78700', B: '#af5f00', b: '#5f3700' }
const FIRE = 'DROGY'

const cellsPath = (cells: readonly (readonly [number, number])[]): string => cells.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join('')

/** Lignes de pixels du nom : deux lignes pour les accents, dix pour les lettres. */
function namePixels(gap = 2): string[] {
  let rows: string[] = Array.from({ length: 12 }, () => '')
  const letters = [...NAME]
  letters.forEach((ch, i) => {
    const glyph = ANTIQUE[ch === 'É' ? 'E' : ch] ?? []
    const w = glyph[0]?.length ?? 0
    let accent = ['.'.repeat(w), '.'.repeat(w)]
    if (ch === 'É') {
      const h = Math.floor(w / 2)
      accent = ['.'.repeat(h) + '##' + '.'.repeat(w - h - 2), '.'.repeat(h - 1) + '##' + '.'.repeat(w - h - 1)]
    }
    const sep = i < letters.length - 1 ? '.'.repeat(gap) : ''
    const column = [...accent, ...glyph]
    rows = rows.map((r, k) => r + (column[k] ?? '') + sep)
  })
  return rows
}

interface FlameCell {
  x: number
  y: number
  color: string
  fire: number
}

const FLAME_CELLS: readonly FlameCell[] = FLAME_ART.flatMap((row, y) =>
  [...row].flatMap((ch, x) => {
    const color = FLAME_COLORS[ch]
    return color ? [{ x, y, color, fire: FIRE.indexOf(ch) }] : []
  }),
)

/*
 * Le foyer du hero (MVT 5, B-decisions 12, B-recette 10). Une fois par chargement, la flamme du logo vacille dès la première
 * image et les braises montent après l'inscription du nom, pendant l'allumage : tout est fixe à INSCRIPTION + ALLUMAGE
 * (4,8 s), sous la limite de 5 s. Le survol du logo les rallume tant que le pointeur reste. Le focus, jamais.
 * Le départ est noté une fois : un remontage (retour de la console, double montage du mode strict) reprend la même fenêtre.
 */
interface Foyer {
  /** Allumage en cours : la flamme vacille. */
  auto: boolean
  /** Fin de l'émission des braises (horloge de `performance.now()`), ou null hors de l'allumage. */
  finBraises: number | null
  /** Le pointeur est sur le logo. */
  survol: boolean
}
let foyer: Foyer = { auto: false, finBraises: null, survol: false }
let departAllumage: number | null = null
const suiveursFoyer = new Set<() => void>()
const changerFoyer = (p: Partial<Foyer>): void => {
  foyer = { ...foyer, ...p }
  for (const f of suiveursFoyer) f()
}
const suivreFoyer = (f: () => void): (() => void) => {
  suiveursFoyer.add(f)
  return () => {
    suiveursFoyer.delete(f)
  }
}
const useFoyer = (): Foyer => useSyncExternalStore(suivreFoyer, () => foyer, () => foyer)

/** Départ du foyer de ce chargement, noté une fois : l'inscription et l'allumage comptent depuis le même instant. */
function departDuFoyer(): number {
  departAllumage ??= performance.now()
  return departAllumage
}

/**
 * Retard de l'inscription du logo, en ms : négatif pour la reprendre où elle en est (un remontage pendant l'inscription), null
 * quand elle est finie pour ce chargement ou sous mouvement réduit (le logo est alors entier tout de suite).
 */
function retardDInscription(): number | null {
  if (reduit()) return null
  const ecoule = performance.now() - departDuFoyer()
  return ecoule < INSCRIPTION ? -ecoule : null
}

/** Lance (ou reprend) la fenêtre d'allumage de ce chargement. Rend la fonction qui l'interrompt au démontage. */
function allumer(): () => void {
  if (reduit()) return () => undefined
  const maintenant = performance.now()
  const debutBraises = departDuFoyer() + INSCRIPTION
  const fin = debutBraises + ALLUMAGE
  if (maintenant >= fin) return () => undefined
  const minuteries: number[] = []
  changerFoyer({ auto: true, finBraises: maintenant >= debutBraises ? fin : null })
  if (maintenant < debutBraises) minuteries.push(window.setTimeout(() => changerFoyer({ finBraises: fin }), debutBraises - maintenant))
  minuteries.push(window.setTimeout(() => changerFoyer({ auto: false, finBraises: null }), fin - maintenant))
  return () => {
    for (const t of minuteries) window.clearTimeout(t)
    changerFoyer({ auto: false, finBraises: null, survol: false })
  }
}

/** Fait vaciller les pixels de feu d'un groupe SVG sur l'horloge du feu, tant que `active` et qu'il est à l'écran. */
function useFlicker(active: boolean) {
  const ref = useRef<SVGGElement>(null)
  const vaciller = useCallback(() => {
    const group = ref.current
    if (!group) return
    for (const cell of group.querySelectorAll<SVGRectElement>('rect[data-f]')) {
      const base = Number(cell.dataset.f)
      const roll = Math.random()
      if (roll < 0.13) cell.setAttribute('fill', FLAME_COLORS[FIRE.charAt(Math.max(0, Math.min(4, base + (Math.random() < 0.5 ? -1 : 1))))] ?? '')
      else if (roll < 0.45) cell.setAttribute('fill', FLAME_COLORS[FIRE.charAt(base)] ?? '')
      if (cell.dataset.tip) cell.style.opacity = Math.random() < 0.18 ? '0.25' : '1'
    }
  }, [])
  useFeu(active, ref, vaciller)
  // À l'arrêt, la flamme reprend son dessin : teintes de base, pointes allumées.
  useEffect(() => {
    const group = ref.current
    if (active || !group) return
    for (const cell of group.querySelectorAll<SVGRectElement>('rect[data-f]')) {
      cell.setAttribute('fill', FLAME_COLORS[FIRE.charAt(Number(cell.dataset.f))] ?? '')
      cell.style.removeProperty('opacity')
    }
  }, [active])
  return ref
}

function FlameCells({ animated }: { animated: boolean }) {
  const ref = useFlicker(animated)
  return (
    <g ref={ref} className="flamme-pixels">
      {FLAME_CELLS.map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={1.02} height={1.02} fill={c.color} {...(c.fire >= 0 ? { 'data-f': c.fire, ...(c.y < 5 ? { 'data-tip': '1' } : {}) } : {})} />
      ))}
    </g>
  )
}

/** La flamme seule, sur son pupitre. `animated` : elle vacille sur l'horloge du feu (fixe sous mouvement réduit). */
export function Flame({ animated = false, className, title }: { animated?: boolean; className?: string; title?: string }) {
  return (
    <svg className={className ? `flamme-ico ${className}` : 'flamme-ico'} viewBox="0 0 18 22" shapeRendering="crispEdges" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <FlameCells animated={animated} />
    </svg>
  )
}

/** L'entrée du logo : `aucune` (le logo gravé, là d'emblée) ou `inscription` (celle du hero, MVT 5). */
export type EntreeDuLogo = 'aucune' | 'inscription'

/**
 * Le logo complet : flamme, nom en lettres d'or, frise et nom grec. Dessin d'origine, reflet retiré (ARB 1.1, DEC 10).
 * Sa flamme vacille pendant l'allumage du hero et au survol (le foyer, plus haut).
 * `entrance` (CD, arbitrage de P3 et P7) : l'entrée est un mouvement de la primitive, une seule par logo, et la page ne
 * l'éteint pas. `inscription` se joue une fois par chargement, depuis le départ du foyer : un remontage pendant l'inscription
 * la reprend où elle en est, après elle le logo est entier. Rien sous mouvement réduit.
 */
export function Logo({ className, svgRef, entrance = 'aucune' }: { className?: string; svgRef?: Ref<SVGSVGElement>; entrance?: EntreeDuLogo }) {
  const { name, frieze, width } = useMemo(() => {
    const rows = namePixels()
    const n = rows[0]?.length ?? 0
    const mw = Math.floor(n / 8) * 8 - 1
    const indent = Math.floor((n - mw) / 2)
    const cells: [number, number][] = []
    MEANDER.forEach((r, k) => {
      const line = '.'.repeat(indent) + r.repeat(Math.floor(n / r.length) + 1).slice(0, mw)
      ;[...line].forEach((c, x) => {
        if (c === '#') cells.push([21 + x, 13 + k])
      })
    })
    return {
      name: rows.map((row, y) => ({ color: NAME_GOLD[y] ?? BRONZE, d: cellsPath([...row].flatMap((c, x) => (c === '#' ? [[21 + x, y] as const] : []))) })),
      frieze: cellsPath(cells),
      width: 21 + n,
    }
  }, [])
  const { auto, survol } = useFoyer()
  // Lu une fois, au premier rendu : le retard ne change plus, l'animation CSS suit son horloge.
  const [retard] = useState(() => (entrance === 'inscription' ? retardDInscription() : null))
  useEffect(() => allumer(), [])
  return (
    <svg
      ref={svgRef}
      className={className}
      viewBox={`0 0 ${width} 22`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="Prométhée"
      onPointerEnter={(e) => {
        if (e.pointerType !== 'touch') changerFoyer({ survol: true })
      }}
      onPointerLeave={() => changerFoyer({ survol: false })}
    >
      <FlameCells animated={auto || survol} />
      {/* logo-grave : la classe que hero.css lit encore, à retirer quand le hero passe à `entrance` (et avec l'héritage). */}
      <g className="logo-grave logo-entree" data-entree={retard === null ? undefined : 'inscription'} style={retard === null ? undefined : ({ '--logo-retard': `${Math.round(retard)}ms` } as CSSProperties)}>
        {name.map((row, i) => (row.d ? <path key={i} d={row.d} fill={row.color} /> : null))}
        <path d={frieze} fill={BRONZE} />
        <text x={21 + (width - 21) / 2} y={21.55} textAnchor="middle" fontSize={2.25} letterSpacing={0.55} fill={NAME_GOLD[5]} fontFamily="Georgia, 'Times New Roman', serif">
          Π Ρ Ο Μ Η Θ Ε Υ Σ
        </text>
      </g>
    </svg>
  )
}

/** n clés du méandre, de 8 cellules chacune, la première à x = 0. La dernière colonne d'une clé est vide. */
const clesDuMeandre = new Map<number, string>()
function meandre(n: number): string {
  let d = clesDuMeandre.get(n)
  if (d === undefined) {
    d = cellsPath(MEANDER.flatMap((row, y) => [...row.repeat(n)].flatMap((c, x) => (c === '#' ? [[x, y] as const] : []))))
    clesDuMeandre.set(n, d)
  }
  return d
}

/** Ce que la frise dessine dans sa boîte : sa largeur en cellules, le nombre de clés entières et la marge de gauche. */
interface Frise {
  cellules: number
  cles: number
  marge: number
}

/**
 * Clés entières, centrées (Visual F5) : autant de clés que la largeur en tient (la dernière sans sa colonne vide), le reste en
 * deux marges égales à une cellule près, la marge de gauche en cellules entières. La cellule est la hauteur de la boîte / 6.
 * La largeur est lue avant la première image et suivie (ResizeObserver). Sans mesure (rendu sans mise en page), la frise est
 * répétée depuis la gauche, comme avant.
 */
function friseDe(largeur: number, hauteur: number): Frise | null {
  if (!(largeur > 0 && hauteur > 0)) return null
  const cellules = (largeur * 6) / hauteur
  const cles = Math.max(1, Math.floor((cellules + 1) / 8))
  return { cellules, cles, marge: Math.max(0, Math.floor((cellules - (cles * 8 - 1)) / 2)) }
}

/** Frise grecque (méandre), sur toute la largeur de sa boîte, en clés entières. */
export function Meander({ className, opacity = 0.6 }: { className?: string; opacity?: number }) {
  const ref = useRef<SVGSVGElement>(null)
  const [frise, setFrise] = useState<Frise | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const lire = (): void => {
      const { width, height } = el.getBoundingClientRect()
      const f = friseDe(width, height)
      setFrise((avant) => (avant && f && avant.cellules === f.cellules ? avant : f))
    }
    lire()
    if (typeof ResizeObserver === 'undefined') return
    const observateur = new ResizeObserver(lire)
    observateur.observe(el)
    return () => observateur.disconnect()
  }, [])
  if (!frise) {
    return (
      <svg ref={ref} className={className} viewBox="0 0 479 6" preserveAspectRatio="xMinYMid slice" shapeRendering="crispEdges" aria-hidden="true">
        <path d={meandre(60)} fill={BRONZE} opacity={opacity} />
      </svg>
    )
  }
  return (
    <svg ref={ref} className={className} viewBox={`0 0 ${frise.cellules} 6`} preserveAspectRatio="xMinYMid meet" shapeRendering="crispEdges" aria-hidden="true">
      <path d={meandre(frise.cles)} transform={`translate(${frise.marge} 0)`} fill={BRONZE} opacity={opacity} />
    </svg>
  )
}

const MEANDER_KEY = MEANDER.map((row) => row.slice(0, 8))
const keyCells = (from: number, to: number): string =>
  cellsPath(MEANDER_KEY.flatMap((row, y) => Array.from({ length: (to - from) * 8 }, (_, i) => [from * 8 + i, y] as const).filter(([x]) => row[x % 8] === '#')))

/**
 * Jauge d'un audit en cours : la frise rognée à `total` clés, `done` allumées. Elle avance d'une clé entière, sans transition
 * (MVT 12), et « 3 sur 9 » s'écrit à côté. Taille en cellules (marque.css) : 6 de haut, 8 par clé (`--cles`).
 */
export function MeanderGauge({ done, total, label = 'Vérifications faites' }: { done: number; total: number; label?: string }) {
  const n = Math.max(0, Math.min(done, total))
  return (
    <div className="jauge-meandre" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={n} aria-valuetext={`${n} sur ${total}`}>
      <svg viewBox={`0 0 ${total * 8} 6`} style={{ '--cles': total } as CSSProperties} shapeRendering="crispEdges" aria-hidden="true">
        <path className="jauge-meandre-faite" d={keyCells(0, n)} />
        <path className="jauge-meandre-reste" d={keyCells(n, total)} />
      </svg>
      <span className="num" aria-hidden="true">
        {n} sur {total}
      </span>
    </div>
  )
}

/** Braises : 16 au plus, sur la grille du logo, une colonne au-dessus de la flamme (MVT 5). */
const BRAISES_MAX = 16
const BRAISES_TEINTES = ['#ffffaf', '#ffd700', '#ff9900', '#ff6500']
/** Colonne du canvas, en cellules du logo, comptées depuis le coin haut gauche de la flamme. */
const COLONNE = { gauche: -3, droite: 21, haut: -34, bas: 6 }

interface Braise {
  x: number
  y: number
  vie: number
  max: number
  teinte: string
}

/**
 * Braises qui montent de la flamme du logo, pendant l'allumage du hero et au survol du logo (le foyer). Huit images par
 * seconde sur l'horloge du feu : chaque pas, une braise monte d'une cellule et dérive parfois d'une cellule de côté. Le canvas
 * ne couvre qu'une colonne au-dessus de la flamme. Hors de l'allumage, sans survol, sous mouvement réduit : rien ne tourne.
 * Pendant l'allumage, aucune braise ne vit au-delà de sa fin : à 4,8 s, le canvas est vide.
 * `className` (CD, arbitrage de P3 et P7) : la page place le canvas (position absolue dans l'hôte, empilement). Sa géométrie
 * reste calculée ici, en cellules du logo, et posée en ligne.
 */
export function Embers({ anchor, className }: { anchor: RefObject<SVGSVGElement | null>; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { finBraises, survol } = useFoyer()
  const braises = useRef<Braise[]>([])
  const emet = finBraises !== null || survol
  const [actif, setActif] = useState(false)
  // Actif tant qu'il émet, puis jusqu'à la mort de la dernière braise.
  useEffect(() => {
    if (emet) setActif(true)
  }, [emet])

  const pas = useCallback(() => {
    const canvas = ref.current
    const logo = anchor.current
    const host = canvas?.parentElement
    const ctx = canvas?.getContext('2d')
    if (!canvas || !logo || !host || !ctx) return
    // Géométrie : une cellule du logo en px CSS, la flamme dans son hôte, le canvas calé dessus.
    const largeur = logo.viewBox.baseVal?.width || 110
    const rl = logo.getBoundingClientRect()
    const rh = host.getBoundingClientRect()
    const u = rl.width / largeur
    const ox = rl.left - rh.left
    const oy = rl.top - rh.top
    const gauche = ox + COLONNE.gauche * u
    const haut = Math.max(0, oy + COLONNE.haut * u)
    const w = (COLONNE.droite - COLONNE.gauche) * u
    const h = oy + COLONNE.bas * u - haut
    const dpr = window.devicePixelRatio || 1
    const pw = Math.round(w * dpr)
    const ph = Math.round(h * dpr)
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw
      canvas.height = ph
    }
    canvas.style.left = `${gauche}px`
    canvas.style.top = `${haut}px`
    canvas.style.width = `${pw / dpr}px`
    canvas.style.height = `${ph / dpr}px`

    // Naissances : au bout des flammes, tant que le foyer émet. Pendant l'allumage, la vie s'arrête à sa fin.
    const f = foyer
    const restant = f.finBraises === null ? Infinity : Math.floor((f.finBraises - performance.now()) / PAS_FEU)
    let liste = braises.current.filter((b) => b.vie < b.max && b.y > COLONNE.haut)
    if ((f.finBraises !== null || f.survol) && liste.length < BRAISES_MAX && Math.random() < 0.7) {
      const max = Math.min(6 + Math.floor(Math.random() * 10), f.survol ? Infinity : restant)
      if (max >= 3)
        liste.push({ x: 4 + Math.floor(Math.random() * 10), y: Math.floor(Math.random() * 4), vie: 0, max, teinte: BRAISES_TEINTES[Math.floor(Math.random() * BRAISES_TEINTES.length)] ?? '#ff9900' })
    }
    for (const b of liste) {
      b.vie++
      b.y--
      if (Math.random() < 0.25) b.x += Math.random() < 0.5 ? -1 : 1
    }
    liste = liste.filter((b) => b.vie < b.max)
    braises.current = liste

    // Dessin, au pixel d'écran près : chaque braise est une cellule du logo.
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    for (const b of liste) {
      const x0 = Math.round((ox + b.x * u - gauche) * dpr)
      const y0 = Math.round((oy + b.y * u - haut) * dpr)
      const x1 = Math.round((ox + (b.x + 1) * u - gauche) * dpr)
      const y1 = Math.round((oy + (b.y + 1) * u - haut) * dpr)
      // Trois paliers d'éclat, pas de fondu continu : c'est un pixel qui s'éteint.
      ctx.globalAlpha = b.vie < b.max / 2 ? 0.9 : b.vie < (b.max * 3) / 4 ? 0.6 : 0.3
      ctx.fillStyle = b.teinte
      ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0))
    }
    ctx.globalAlpha = 1
    if (!liste.length && f.finBraises === null && !f.survol) setActif(false)
  }, [anchor])

  useFeu(actif, ref, pas)
  return <canvas ref={ref} className={className ? `braises ${className}` : 'braises'} aria-hidden="true" />
}
