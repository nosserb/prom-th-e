/** Banc d'essai : note moyenne de chaque modèle, détail au survol ou au focus. */
import { useState, type CSSProperties } from 'react'
import { cx, fr } from '@/lib/format.ts'
import { BENCH, type BenchRow } from '../data.ts'

export function BenchChart() {
  const [focus, setFocus] = useState<BenchRow | null>(null)
  return (
    <figure className="banc">
      <div className="banc-tete">
        <h3>Note moyenne sur 3</h3>
        <p>{fr('Moyenne des seeds 42 et 7 quand le modèle a tourné deux fois. Survole une barre pour le détail.')}</p>
      </div>
      <div className="banc-barres" role="list">
        {BENCH.map((row) => (
          <div
            key={row.name}
            className={cx('banc-ligne', row.pick && 'choisi')}
            role="listitem"
            tabIndex={0}
            style={{ '--v': row.score } as CSSProperties}
            aria-label={`${row.name} : ${row.shown} sur 3. ${row.tip.join('. ')}`}
            onPointerEnter={() => setFocus(row)}
            onPointerLeave={() => setFocus(null)}
            onFocus={() => setFocus(row)}
            onBlur={() => setFocus(null)}
          >
            <span className="banc-nom">
              {row.pick ? <small>Prométhée</small> : null}
              {row.name}
            </span>
            <span className="banc-piste">
              <span className="banc-barre" />
              <span className="banc-valeur">{row.shown}</span>
              {focus === row ? (
                <span className="banc-bulle" role="tooltip">
                  <b>{row.name}</b>
                  {row.tip.map((line) => (
                    <span key={line}>{fr(line)}</span>
                  ))}
                </span>
              ) : null}
            </span>
          </div>
        ))}
      </div>
      <div className="banc-axe" aria-hidden="true">
        <span />
        <div>
          {[0, 1, 2, 3].map((n) => (
            <span key={n} style={{ left: `${(n / 3) * 100}%` }}>
              {n}
            </span>
          ))}
        </div>
      </div>
      <p className="banc-pied">{fr('Entre deux seeds, la note d’un même modèle bouge jusqu’à 0,4. RedSage et qwen3.5:4b sont donc à égalité.')}</p>
    </figure>
  )
}
