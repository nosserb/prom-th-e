/**
 * Textes communs (B-plan 1.4) : rubrique en capitales, ordinal grec, en-tête de page, liste repliable.
 * L'en-tête des pages héritées, avec son surtitre, est resté dans ui.tsx.
 */
import { Children, cloneElement, isValidElement, useId, useState, type ElementType, type ReactElement, type ReactNode } from 'react'
import { cx } from '@/lib/format.ts'

/** Rubrique : en-tête de colonne ou de cellule. Le seul texte en capitales de l'interface (ARB T7), par la classe .t-etiquette. */
export function Label({ children, as: Tag = 'span', className }: { children: ReactNode; as?: ElementType; className?: string }) {
  return <Tag className={cx('t-etiquette rubrique', className)}>{children}</Tag>
}

/**
 * Ordinal grec, en minuscule, mono, or (ARB 2.6). La lettre est un décor : le lecteur d'écran lit le nom (« module 1 »).
 */
export function Ordinal({ letter, name }: { letter: string; name: string }) {
  return (
    <span className="ordinal">
      <span aria-hidden="true">{letter}</span>
      <span className="sr">{name}</span>
    </span>
  )
}

/** En-tête d'une page de la console : `h1`, une phrase, des actions. 72 px au plus, aucun surtitre (ARB T34). */
export function PageHead({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="tete-page">
      <div className="tete-page-titres">
        <h1 className="t-titre-2" tabIndex={-1}>
          {title}
        </h1>
        {children ? <p className="tete-page-phrase">{children}</p> : null}
      </div>
      {actions ? <div className="tete-page-actions">{actions}</div> : null}
    </header>
  )
}

interface RepliProps {
  /** Nombre d'éléments montrés replié. */
  shown: number
  /** Ce que la liste contient, au pluriel : « Tout afficher (9 étapes) ». La liste en compte toujours plus de `shown`. */
  label: string
  children: ReactNode
  as?: 'ul' | 'ol' | 'div'
  className?: string
  /** Replié à toutes les tailles. Par défaut, la liste ne se replie qu'en étroit (budget d'écrans du Responsive). */
  partout?: boolean
}

/**
 * Liste longue repliée. Tout reste dans le DOM : les éléments au-delà de `shown` portent `data-replie`, que la feuille cache
 * tant que la liste est repliée. Le bouton dit combien il en reste et pilote la liste par `aria-controls`.
 */
export function Repli({ shown, label, children, as: Tag = 'ul', className, partout = false }: RepliProps) {
  const [ouvert, setOuvert] = useState(false)
  const id = useId()
  const items = Children.toArray(children)
  const reste = Math.max(0, items.length - shown)
  return (
    <div className="repli" data-ouvert={ouvert ? '' : undefined} data-partout={partout ? '' : undefined}>
      <Tag id={id} className={className}>
        {items.map((item, i) => (i >= shown && isValidElement(item) ? cloneElement(item as ReactElement<{ 'data-replie'?: string }>, { 'data-replie': '' }) : item))}
      </Tag>
      {reste > 0 ? (
        <button type="button" className="repli-bouton" aria-expanded={ouvert} aria-controls={id} onClick={() => setOuvert((o) => !o)}>
          {ouvert ? 'Replier la liste' : `Tout afficher (${items.length} ${label})`}
        </button>
      ) : null}
    </div>
  )
}
