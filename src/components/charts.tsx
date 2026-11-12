/**
 * Graphiques de la console, dessinés en SVG et HTML.
 * Une seule échelle par graphique, des marques fines, une légende dès deux séries,
 * une infobulle au survol et au clavier, et les chiffres toujours disponibles en texte.
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import { SEVERITIES, type DayStat, type Severity } from '@shared/types.ts'
import { SEVERITY_COLOR, SEVERITY_LABEL, dayLabel, num, plural } from '@/lib/format.ts'

/** Graduations « rondes » : 0, 2, 4… jusqu'au maximum arrondi. */
function niceTicks(max: number): number[] {
  if (max <= 4) return [0, 1, 2, 3, 4].slice(0, Math.max(2, max + 1))
  const rough = max / 4
  const pow = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? rough
  const ticks: number[] = []
  for (let v = 0; v <= max + step * 0.999; v += step) ticks.push(v)
  return ticks
}

/** Largeur réelle du conteneur, pour dessiner à la bonne taille plutôt que d'étirer le graphique. */
function useWidth(fallback: number): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(fallback)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(([entry]) => {
      const w = Math.round(entry?.contentRect.width ?? 0)
      if (w > 0) setWidth(w)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

/** Activité des 14 derniers jours : commandes exécutées et commandes refusées, empilées. */
export function ActivityChart({ days }: { days: readonly DayStat[] }) {
  const [focus, setFocus] = useState<number | null>(null)
  const titleId = useId()
  const [zone, W] = useWidth(640)
  const H = 190
  const pad = { l: 30, r: 8, t: 10, b: 24 }
  const max = Math.max(1, ...days.map((d) => d.executed + d.failed + d.refused))
  const ticks = useMemo(() => niceTicks(max), [max])
  const top = ticks[ticks.length - 1] ?? max
  const innerW = W - pad.l - pad.r
  const innerH = H - pad.t - pad.b
  const band = innerW / days.length
  const bar = Math.min(22, band - 6)
  const y = (v: number): number => pad.t + innerH - (v / top) * innerH
  const focused = focus !== null ? days[focus] : undefined

  return (
    <figure className="graphe" aria-labelledby={titleId}>
      <figcaption id={titleId} className="sr">
        Commandes par jour sur 14 jours : exécutées et refusées par la politique.
      </figcaption>
      <div className="graphe-zone" ref={zone}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={titleId}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="graphe-grille" />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="graphe-axe">
                {t}
              </text>
            </g>
          ))}
          {days.map((d, i) => {
            const ran = d.executed + d.failed
            const x = pad.l + i * band + (band - bar) / 2
            const hRan = (ran / top) * innerH
            const hRef = (d.refused / top) * innerH
            const gap = ran > 0 && d.refused > 0 ? 2 : 0
            return (
              <g key={d.date} opacity={focus === null || focus === i ? 1 : 0.45}>
                {ran > 0 ? <path d={topRounded(x, y(0) - hRan, bar, hRan, d.refused > 0 ? 0 : 4)} fill="var(--serie-1)" /> : null}
                {d.refused > 0 ? <path d={topRounded(x, y(0) - hRan - gap - hRef, bar, hRef, 4)} fill="var(--serie-2)" /> : null}
                <rect
                  x={pad.l + i * band}
                  y={pad.t}
                  width={band}
                  height={innerH + pad.b}
                  fill="transparent"
                  tabIndex={0}
                  role="img"
                  aria-label={`${dayLabel(d.date)} : ${plural(ran, 'commande exécutée', 'commandes exécutées')}, ${plural(d.refused, 'refusée', 'refusées')}`}
                  onPointerEnter={() => setFocus(i)}
                  onPointerLeave={() => setFocus(null)}
                  onFocus={() => setFocus(i)}
                  onBlur={() => setFocus(null)}
                  className="graphe-cible"
                />
                {(W >= 520 ? i % 2 === 1 : i % 4 === 1) ? (
                  <text x={pad.l + i * band + band / 2} y={H - 6} textAnchor="middle" className="graphe-axe">
                    {dayLabel(d.date)}
                  </text>
                ) : null}
              </g>
            )
          })}
        </svg>
        {focused && focus !== null ? (
          <div className="graphe-bulle" style={{ left: `${((pad.l + focus * band + band / 2) / W) * 100}%` } as CSSProperties}>
            <b>{dayLabel(focused.date)}</b>
            <span>
              <i style={{ background: 'var(--serie-1)' }} /> Exécutées : {num(focused.executed + focused.failed)}
              {focused.failed > 0 ? ` (dont ${plural(focused.failed, 'en échec', 'en échec')})` : ''}
            </span>
            <span>
              <i style={{ background: 'var(--serie-2)' }} /> Refusées : {num(focused.refused)}
            </span>
          </div>
        ) : null}
      </div>
      <div className="legende">
        <span>
          <i style={{ background: 'var(--serie-1)' }} /> Exécutées
        </span>
        <span>
          <i style={{ background: 'var(--serie-2)' }} /> Refusées par la politique
        </span>
      </div>
    </figure>
  )
}

/** Rectangle dont seul le haut est arrondi (l'extrémité « donnée » de la barre). */
function topRounded(x: number, y: number, w: number, h: number, r: number): string {
  const radius = Math.min(r, h, w / 2)
  return `M${x} ${y + h}V${y + radius}Q${x} ${y} ${x + radius} ${y}H${x + w - radius}Q${x + w} ${y} ${x + w} ${y + radius}V${y + h}Z`
}

/** Constats par gravité : une barre segmentée, chaque part portant son nombre. */
export function SeverityBar({ counts }: { counts: Record<Severity, number> }) {
  const total = SEVERITIES.reduce((n, s) => n + counts[s], 0)
  const parts = SEVERITIES.filter((s) => counts[s] > 0)
  const label = parts.map((s) => `${SEVERITY_LABEL[s]} : ${counts[s]}`).join(', ')
  return (
    <div className="gravite">
      <div className="gravite-barre" role="img" aria-label={total === 0 ? 'Aucun constat' : `Constats par gravité. ${label}`}>
        {parts.map((s) => (
          <span key={s} style={{ flexGrow: counts[s], background: SEVERITY_COLOR[s] }} title={`${SEVERITY_LABEL[s]} : ${counts[s]}`}>
            {counts[s] / total > 0.07 ? <b style={{ color: s === 'critical' || s === 'high' ? '#1d0f00' : '#fff' }}>{counts[s]}</b> : null}
          </span>
        ))}
      </div>
      <div className="legende">
        {SEVERITIES.map((s) => (
          <span key={s} className={counts[s] === 0 ? 't3' : undefined}>
            <i style={{ background: SEVERITY_COLOR[s] }} /> {SEVERITY_LABEL[s]} <b className="num">{counts[s]}</b>
          </span>
        ))}
      </div>
    </div>
  )
}

/** Courbe compacte d'une série de mesures (vitesse du modèle), dernier point mis en avant. */
export function Sparkline({ values, unit }: { values: readonly number[]; unit: string }) {
  const W = 220
  const H = 54
  if (values.length < 2) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const x = (i: number): number => 4 + (i / (values.length - 1)) * (W - 12)
  const y = (v: number): number => 6 + (1 - (v - min) / span) * (H - 14)
  const line = values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('')
  const last = values[values.length - 1] ?? 0
  return (
    <svg className="etincelle" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${values.length} dernières mesures, de ${num(Math.round(min))} à ${num(Math.round(max))} ${unit}. Dernière : ${num(last)} ${unit}.`}>
      <path d={`${line}L${x(values.length - 1)} ${H}L${x(0)} ${H}Z`} fill="var(--serie-1)" opacity={0.1} />
      <path d={line} fill="none" stroke="var(--serie-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(values.length - 1)} cy={y(last)} r={4} fill="var(--ambre)" stroke="var(--noir-2)" strokeWidth={2} />
    </svg>
  )
}
