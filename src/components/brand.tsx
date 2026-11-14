/**
 * Identité de Prométhée : la flamme sur son pupitre, le nom en capitales antiques, la frise grecque.
 * Les grilles de pixels viennent telles quelles de la TUI (prmt_tui.py).
 */
import { useEffect, useMemo, useRef, type CSSProperties, type Ref, type RefObject } from 'react'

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

const reducedMotion = (): boolean => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Fait vaciller les pixels de feu d'un groupe SVG tant qu'il est à l'écran. */
function useFlicker(active: boolean) {
  const ref = useRef<SVGGElement>(null)
  useEffect(() => {
    const group = ref.current
    if (!active || !group || reducedMotion()) return
    const cells = [...group.querySelectorAll<SVGRectElement>('rect[data-f]')]
    let visible = true
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([entry]) => { visible = entry?.isIntersecting ?? true }) : null
    observer?.observe(group)
    const timer = window.setInterval(() => {
      if (document.hidden || !visible) return
      for (const cell of cells) {
        const base = Number(cell.dataset.f)
        const roll = Math.random()
        if (roll < 0.13) cell.setAttribute('fill', FLAME_COLORS[FIRE.charAt(Math.max(0, Math.min(4, base + (Math.random() < 0.5 ? -1 : 1))))] ?? '')
        else if (roll < 0.45) cell.setAttribute('fill', FLAME_COLORS[FIRE.charAt(base)] ?? '')
        if (cell.dataset.tip) cell.style.opacity = Math.random() < 0.18 ? '0.25' : '1'
      }
    }, 120)
    return () => {
      window.clearInterval(timer)
      observer?.disconnect()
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

/** La flamme seule, sur son pupitre. */
export function Flame({ animated = false, className, title }: { animated?: boolean; className?: string; title?: string }) {
  return (
    <svg className={className ? `flamme-ico ${className}` : 'flamme-ico'} viewBox="0 0 18 22" shapeRendering="crispEdges" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <FlameCells animated={animated} />
    </svg>
  )
}

/** Le logo complet : flamme, nom en lettres d'or, frise et nom grec. */
export function Logo({ className, svgRef }: { className?: string; svgRef?: Ref<SVGSVGElement> }) {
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
  const all = useMemo(() => name.map((r) => r.d).join(''), [name])
  return (
    <svg ref={svgRef} className={className} viewBox={`0 0 ${width} 22`} shapeRendering="crispEdges" role="img" aria-label="Prométhée">
      <defs>
        <clipPath id="logo-nom">
          <path d={all} />
        </clipPath>
        <linearGradient id="logo-reflet" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.65" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <FlameCells animated />
      <g className="logo-grave">
        {name.map((row, i) => (row.d ? <path key={i} d={row.d} fill={row.color} /> : null))}
        <path d={frieze} fill={BRONZE} />
        <text x={21 + (width - 21) / 2} y={21.55} textAnchor="middle" fontSize={2.25} letterSpacing={0.55} fill={NAME_GOLD[5]} fontFamily="Georgia, 'Times New Roman', serif">
          Π Ρ Ο Μ Η Θ Ε Υ Σ
        </text>
      </g>
      <g clipPath="url(#logo-nom)">
        <rect className="logo-reflet" x={5} y={0} width={14} height={12} fill="url(#logo-reflet)" />
      </g>
    </svg>
  )
}

const MEANDER_CELLS = cellsPath(MEANDER.flatMap((row, y) => [...row.repeat(60)].flatMap((c, x) => (c === '#' ? [[x, y] as const] : []))))

/** Frise grecque (méandre), répétée sur toute la largeur. */
export function Meander({ className, opacity = 0.6 }: { className?: string; opacity?: number }) {
  return (
    <svg className={className} viewBox="0 0 479 6" preserveAspectRatio="xMinYMid slice" shapeRendering="crispEdges" aria-hidden="true">
      <path d={MEANDER_CELLS} fill={BRONZE} opacity={opacity} />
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

/** Braises qui montent de la flamme (canvas, en pause hors écran). */
export function Embers({ anchor }: { anchor: RefObject<SVGSVGElement | null> }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const host = canvas?.parentElement
    const ctx = canvas?.getContext('2d')
    if (!canvas || !host || !ctx || reducedMotion() || typeof ResizeObserver !== 'function') return
    let w = 0
    let h = 0
    let origin = { x: 0, y: 0, u: 6 }
    let raf = 0
    let running = false
    interface Ember { x: number; y: number; vx: number; vy: number; life: number; max: number; s: number; c: string; ph: number }
    let parts: Ember[] = []
    const colors = ['#ffffaf', '#ffd700', '#ff9900', '#ff6500']
    const size = (): void => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const hr = host.getBoundingClientRect()
      w = hr.width
      h = hr.height
      canvas.width = w * dpr
      canvas.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const logo = anchor.current?.getBoundingClientRect()
      if (logo) {
        const u = logo.width / 110
        origin = { x: logo.left - hr.left + 9.5 * u, y: logo.top - hr.top + 6 * u, u }
      }
    }
    const frame = (): void => {
      ctx.clearRect(0, 0, w, h)
      if (parts.length < 64 && Math.random() < 0.5)
        parts.push({
          x: origin.x + (Math.random() - 0.5) * 7 * origin.u,
          y: origin.y + Math.random() * 3 * origin.u,
          vx: (Math.random() - 0.5) * 0.5,
          vy: -(0.45 + Math.random() * 1.2),
          life: 0,
          max: 100 + Math.random() * 140,
          s: Math.max(1.5, origin.u * (0.22 + Math.random() * 0.3)),
          c: colors[Math.floor(Math.random() * colors.length)] ?? '#ff9900',
          ph: Math.random() * 6.28,
        })
      parts = parts.filter((p) => p.life < p.max && p.y > -12)
      for (const p of parts) {
        p.life++
        p.ph += 0.045
        p.x += p.vx + Math.sin(p.ph) * 0.35
        p.y += p.vy
        ctx.globalAlpha = (1 - p.life / p.max) * 0.85
        ctx.fillStyle = p.c
        ctx.fillRect(p.x, p.y, p.s, p.s)
      }
      ctx.globalAlpha = 1
      raf = requestAnimationFrame(frame)
    }
    const resize = new ResizeObserver(size)
    resize.observe(host)
    const visibility = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting && !running) {
        running = true
        raf = requestAnimationFrame(frame)
      } else if (!entry?.isIntersecting && running) {
        running = false
        cancelAnimationFrame(raf)
      }
    })
    visibility.observe(host)
    return () => {
      resize.disconnect()
      visibility.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [anchor])
  return <canvas ref={ref} className="braises" aria-hidden="true" />
}
