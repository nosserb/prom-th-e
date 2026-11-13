/**
 * Relevé : le tableau de la console (B-plan 1.4, RESP 5.4). Un seul DOM, un `<table>` aux rôles écrits : quand la feuille
 * change son `display` pour l'empiler, le lecteur d'écran garde un tableau. Aucun défilement horizontal.
 *
 * Empilement selon le conteneur : `stack="44"`, en blocs sous 44 rem. `stack="28"`, colonnes de priorité 2 masquées entre
 * 28 et 44 rem, blocs sous 28 rem. En blocs, chaque cellule montre sa rubrique.
 */
import type { ReactNode } from 'react'
import { cx } from '@/lib/format.ts'

export interface Colonne<T> {
  key: string
  label: string
  /** 1 : toujours là. 2 : masquée entre 28 et 44 rem de conteneur (`stack="28"`), à réserver à ce qui se lit ailleurs. */
  priority?: 1 | 2
  align?: 'debut' | 'fin'
  render(row: T): ReactNode
}

interface TableProps<T> {
  caption: string
  /** La légende reste lue par le lecteur d'écran ; affichée seulement si la page n'a pas déjà un titre pour le tableau. */
  showCaption?: boolean
  columns: readonly Colonne<T>[]
  rows: readonly T[]
  rowKey(row: T): string
  stack?: '28' | '44'
  /** Ligne choisie : filet or à gauche (ARB T15). La page nomme le choix (aria-current sur son lien). */
  selected?: (row: T) => boolean
  className?: string
}

export function Table<T>({ caption, showCaption = false, columns, rows, rowKey, stack = '44', selected, className }: TableProps<T>) {
  return (
    <div className="releve-zone">
      <table className={cx('releve', className)} role="table" data-empile={stack}>
        <caption className={showCaption ? 'releve-legende' : 'sr'}>{caption}</caption>
        <thead role="rowgroup">
          <tr role="row">
            {columns.map((c) => (
              <th key={c.key} role="columnheader" scope="col" className="t-etiquette" data-priorite={c.priority ?? 1} data-align={c.align ?? 'debut'}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row) => (
            <tr key={rowKey(row)} role="row" data-choisie={selected?.(row) ? '' : undefined}>
              {columns.map((c) => (
                <td key={c.key} role="cell" data-rubrique={c.label} data-priorite={c.priority ?? 1} data-align={c.align ?? 'debut'}>
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
