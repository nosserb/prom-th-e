/**
 * Registres (B-plan 1.4, ARB V3). Dans le flux : ni bordure fermée, ni fond. Un filet de tête en --trait-2, des filets entre
 * cellules. La bordure fermée reste aux objets (terminal, bloc de code, champ, ce qui flotte).
 */
import type { CSSProperties, ElementType, ReactNode } from 'react'
import { cx } from '@/lib/format.ts'
import { Label } from './Text.tsx'

/**
 * Bande : une partie de page à filet de tête, avec un titre et ses actions. Toute la largeur de la zone de contenu,
 * contenu borné par la page (F4, composants/vue.css).
 */
export function Band({ head, actions, children, className, labelledBy }: { head?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; labelledBy?: string }) {
  return (
    <section className={cx('bandeau', className)} aria-labelledby={labelledBy}>
      {head || actions ? (
        <div className="bandeau-tete">
          {head}
          {actions ? <div className="bandeau-actions">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  )
}

/**
 * Registre : des cellules sur `columns` colonnes, séparées par des filets. Deux colonnes sous 56 rem de conteneur,
 * une sous 28 rem : le registre est son propre conteneur, il ne dépend pas de la page qui l'accueille.
 * `narrowColumns={2}` (CD, arbitrage de P3 et P7) : deux colonnes aussi sous 28 rem, pour des cellules courtes (les repères du
 * hero en 2 × 2). Mêmes filets, même ordre de lecture, rangée par rangée. Une colonne quand une cellule ferait moins de 10 rem
 * (sous 20 rem de conteneur), où un littéral se couperait.
 */
export function Register({ columns = 4, narrowColumns = 1, label, children, className }: { columns?: number; narrowColumns?: 1 | 2; label?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cx('registre', className)} role={label ? 'group' : undefined} aria-label={label}>
      <div className="registre-grille" data-colonnes={columns} data-etroit={narrowColumns === 2 ? '2' : undefined} style={{ '--registre-colonnes': columns } as CSSProperties}>
        {children}
      </div>
    </div>
  )
}

/** Cellule de registre : rubrique en étiquette, puis le contenu. */
export function Cell({ label, as: Tag = 'div', children, className }: { label?: ReactNode; as?: ElementType; children: ReactNode; className?: string }) {
  return (
    <Tag className={cx('cellule', className)}>
      {label ? <Label className="cellule-rubrique">{label}</Label> : null}
      {children}
    </Tag>
  )
}

/** Liste de faits (`dl`) : en ligne (libellé à gauche) ou en pile (libellé dessus). */
export function DataList({ layout = 'ligne', children, className }: { layout?: 'ligne' | 'pile'; children: ReactNode; className?: string }) {
  return (
    <dl className={cx('liste-faits', className)} data-disposition={layout}>
      {children}
    </dl>
  )
}

/** Un fait. `literal` : la valeur est une donnée de la machine (adresse, chemin, version, durée), en --t-donnee (ARB V2). */
export function Fact({ label, literal = false, children }: { label: ReactNode; literal?: boolean; children: ReactNode }) {
  return (
    <div className="fait">
      <dt>{label}</dt>
      <dd className={literal ? 't-donnee' : undefined}>{children}</dd>
    </div>
  )
}
