/**
 * Graphiques de la console, dessinés en SVG et HTML (P2, ARB 2.1, MVT 21). Les règles ne changent pas : une seule échelle par
 * graphique, une teinte par série (--serie-1, --serie-2), une légende dès deux séries, les chiffres toujours disponibles en texte.
 * Aucun tracé animé, aucune transition : la console redessine toutes les 5 s, et un graphique apparaît entier.
 * Les couleurs viennent de composants/graphiques.css, par classe et attribut : aucune couleur écrite ici.
 * Le style en ligne ne passe que des variables (part d'un segment, position de l'infobulle).
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import { SEVERITIES, type DayStat, type Severity } from '@shared/types.ts'
import { dayLabel, num } from '@/lib/format.ts'
import { SeverityGauge } from './Status.tsx'
import { Table, type Colonne } from './Table.tsx'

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

const COLONNES_DES_JOURS: readonly Colonne<DayStat>[] = [
  { key: 'jour', label: 'Jour', render: (d) => dayLabel(d.date) },
  { key: 'executees', label: 'Exécutées', align: 'fin', render: (d) => num(d.executed + d.failed) },
  { key: 'echec', label: 'Dont en échec', align: 'fin', render: (d) => num(d.failed) },
  { key: 'refusees', label: 'Refusées', align: 'fin', render: (d) => num(d.refused) },
]

/**
 * Activité des 14 derniers jours : commandes exécutées et commandes refusées, empilées, sur 200 px (ARB 3.2).
 * Les barres ne sont pas des arrêts de tabulation (RESP 5.3) : la table des valeurs, repliée sous le graphique, les porte.
 * Au pointeur, une infobulle redit le jour survolé. Elle double la table, elle est donc cachée au lecteur d'écran.
 */
export function ActivityChart({ days }: { days: readonly DayStat[] }) {
  const [focus, setFocus] = useState<number | null>(null)
  const titleId = useId()
  const [zone, W] = useWidth(640)
  const H = 200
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
    <figure className="graphique" aria-labelledby={titleId}>
      <figcaption id={titleId} className="sr">
        Commandes par jour sur 14 jours : exécutées et refusées par la politique. Les valeurs sont dans la table qui suit.
      </figcaption>
      <div className="graphique-zone" ref={zone}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={titleId} onPointerLeave={() => setFocus(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="graphique-grille" />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="graphique-axe">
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
              <g key={d.date} className="graphique-jour" data-estompe={focus !== null && focus !== i ? '' : undefined}>
                {ran > 0 ? <path d={topRounded(x, y(0) - hRan, bar, hRan, d.refused > 0 ? 0 : 4)} className="graphique-serie" data-serie="1" /> : null}
                {d.refused > 0 ? <path d={topRounded(x, y(0) - hRan - gap - hRef, bar, hRef, 4)} className="graphique-serie" data-serie="2" /> : null}
                <rect x={pad.l + i * band} y={pad.t} width={band} height={innerH + pad.b} className="graphique-cible" onPointerEnter={() => setFocus(i)} />
                {(W >= 520 ? i % 2 === 1 : i % 4 === 1) ? (
                  <text x={pad.l + i * band + band / 2} y={H - 6} textAnchor="middle" className="graphique-axe">
                    {dayLabel(d.date)}
                  </text>
                ) : null}
              </g>
            )
          })}
        </svg>
        {focused && focus !== null ? (
          <div className="graphique-bulle" aria-hidden="true" style={{ '--bulle-x': `${((pad.l + focus * band + band / 2) / W) * 100}%` } as CSSProperties}>
            <span className="graphique-bulle-jour">{dayLabel(focused.date)}</span>
            <span className="graphique-bulle-ligne">
              <span className="graphique-pastille" data-serie="1" />
              Exécutées{'\u00a0'}: {num(focused.executed + focused.failed)}
              {focused.failed > 0 ? `, dont ${num(focused.failed)} en échec` : ''}
            </span>
            <span className="graphique-bulle-ligne">
              <span className="graphique-pastille" data-serie="2" />
              Refusées{'\u00a0'}: {num(focused.refused)}
            </span>
          </div>
        ) : null}
      </div>
      <ul className="graphique-legende" aria-label="Légende">
        <li>
          <span className="graphique-pastille" data-serie="1" aria-hidden="true" />
          Exécutées
        </li>
        <li>
          <span className="graphique-pastille" data-serie="2" aria-hidden="true" />
          Refusées par la politique
        </li>
      </ul>
      <details className="graphique-valeurs">
        <summary>Le tableau, jour par jour</summary>
        <Table caption="Commandes par jour sur 14 jours" columns={COLONNES_DES_JOURS} rows={days} rowKey={(d) => d.date} stack="28" />
      </details>
    </figure>
  )
}

/** Rectangle dont seul le haut est arrondi (l'extrémité « donnée » de la barre). */
function topRounded(x: number, y: number, w: number, h: number, r: number): string {
  const radius = Math.min(r, h, w / 2)
  return `M${x} ${y + h}V${y + radius}Q${x} ${y} ${x + radius} ${y}H${x + w - radius}Q${x + w} ${y} ${x + w} ${y + radius}V${y + h}Z`
}

/**
 * Constats par gravité : une barre segmentée, chaque part portant son nombre (ARB 2.1), puis sa légende. Le nombre est en encre
 * sur Faible, Moyenne, Haute et Critique, en blanc cassé sur Information : 4,5:1 au moins partout (critère 32, graphiques.css).
 * La barre est bornée à 1,25 rem de haut et 40 rem de large (arbitrage du CD sur P2, critère 2). Elle double la légende, qui donne
 * les cinq gravités, leur jauge et leur nombre : la barre est cachée au lecteur d'écran.
 */
export function SeverityBar({ counts }: { counts: Record<Severity, number> }) {
  const total = SEVERITIES.reduce((n, s) => n + counts[s], 0)
  const parts = SEVERITIES.filter((s) => counts[s] > 0)
  return (
    <div className="graphique-gravite">
      {total > 0 ? (
        <div className="graphique-gravite-barre" aria-hidden="true">
          {parts.map((s) => (
            <span key={s} className="graphique-gravite-part" data-gravite={s} style={{ '--part': counts[s] } as CSSProperties}>
              {counts[s] / total > 0.07 ? num(counts[s]) : null}
            </span>
          ))}
        </div>
      ) : null}
      <SeverityLegend counts={counts} />
    </div>
  )
}

/**
 * La légende de la barre, seule : les cinq gravités dans l'ordre, de Critique à Information, chacune avec sa jauge, son mot et
 * son nombre, zéros compris. Sans `title`, elle est nommée « Constats par gravité » pour le lecteur d'écran. Avec `title`, ce mot
 * la précède à l'écran et la nomme (le tableau de bord : « Constats ouverts », arbitrage du CD sur P2).
 */
export function SeverityLegend({ counts, title }: { counts: Record<Severity, number>; title?: string }) {
  const titreId = useId()
  const liste = (
    <ul className="graphique-legende" {...(title ? { 'aria-labelledby': titreId } : { 'aria-label': 'Constats par gravité' })}>
      {SEVERITIES.map((s) => (
        <li key={s}>
          <SeverityGauge severity={s} />
          <span className="graphique-legende-nombre">{num(counts[s])}</span>
        </li>
      ))}
    </ul>
  )
  if (!title) return liste
  return (
    <div className="graphique-legende-titree">
      <span id={titreId} className="graphique-legende-titre">
        {title}
      </span>
      {liste}
    </div>
  )
}

/**
 * Courbe compacte d'une série de mesures (vitesse du modèle), dernier point mis en avant. Rien sous deux mesures.
 * Un trait sans aire : l'aire teintée comptait seule 0,4 % de halo, au-dessus du plafond de la console (critère 2).
 */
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
    <svg className="graphique-courbe" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${values.length} dernières mesures, de ${num(Math.round(min))} à ${num(Math.round(max))} ${unit}. Dernière : ${num(last)} ${unit}.`}>
      <path d={line} className="graphique-courbe-trait" />
      <circle cx={x(values.length - 1)} cy={y(last)} r={4} className="graphique-courbe-point" />
    </svg>
  )
}
