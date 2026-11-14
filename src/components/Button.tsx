/**
 * Boutons (B-plan 1.4, ARB 2.4 et U3). Quatre variantes : `feu` (l'action qui lance une exécution, une par calque visible),
 * `contour`, `nu`, `danger`. La variante, la taille et l'état passent par des attributs : `composants/bouton.css` les lit.
 */
import type { ComponentPropsWithRef, MouseEvent, ReactNode } from 'react'
import { cx } from '@/lib/format.ts'

export type Variante = 'feu' | 'contour' | 'nu' | 'danger'
export type TailleControle = 's' | 'm' | 'l'

interface Commun {
  variant?: Variante
  size?: TailleControle
  iconEnd?: ReactNode
  /** Pleine largeur de son conteneur. */
  block?: boolean
}

/**
 * Occupé : `aria-busy`, l'icône cède sa place à l'indicateur, le libellé et la largeur ne changent pas, le clic ne part pas.
 * Un bouton qui peut être occupé porte donc une icône : le type refuse `busy` sans `icon` (CD, décision 11).
 */
export type Occupation = { busy?: undefined; icon?: ReactNode } | { busy: boolean; icon: ReactNode }

/**
 * Indicateur d'attente d'un bouton, à la place de son icône : 2 × 2 cases de 3 cellules, une pleine et trois à 35 %.
 * La pleine avance d'un quart toutes les 120 ms (etats.css).
 */
export function Busy() {
  return <span className="occupe" aria-hidden="true" />
}

function Contenu({ icon, iconEnd, busy, children }: { icon?: ReactNode; iconEnd?: ReactNode; busy?: boolean; children: ReactNode }) {
  return (
    <>
      {busy ? <Busy /> : icon}
      {children}
      {iconEnd}
    </>
  )
}

const attributs = ({ variant = 'contour', size = 'm', busy, block }: Commun & { busy?: boolean }) => ({
  'data-variante': variant,
  'data-taille': size,
  'data-bloc': block ? '' : undefined,
  'aria-busy': busy ? true : undefined,
})

export type ButtonProps = Commun & Occupation & ComponentPropsWithRef<'button'> & { children: ReactNode }

export function Button({ variant, size, icon, iconEnd, busy, block, className, type = 'button', onClick, children, ...rest }: ButtonProps) {
  const clic = (e: MouseEvent<HTMLButtonElement>): void => {
    if (busy) e.preventDefault()
    else onClick?.(e)
  }
  return (
    <button type={type} className={cx('bouton', className)} {...attributs({ variant, size, busy, block })} onClick={clic} {...rest}>
      <Contenu icon={icon} iconEnd={iconEnd} busy={busy}>
        {children}
      </Contenu>
    </button>
  )
}

export type ButtonLinkProps = Commun & ComponentPropsWithRef<'a'> & { href: string; icon?: ReactNode; children: ReactNode }

/** Lien qui a l'air d'un bouton : il mène quelque part, il n'agit pas, il n'est donc jamais occupé. */
export function ButtonLink({ variant, size, icon, iconEnd, block, className, children, ...rest }: ButtonLinkProps) {
  return (
    <a className={cx('bouton', className)} {...attributs({ variant, size, block })} {...rest}>
      <Contenu icon={icon} iconEnd={iconEnd}>
        {children}
      </Contenu>
    </a>
  )
}

export type IconButtonProps = Omit<Commun, 'iconEnd' | 'block'> & Omit<ComponentPropsWithRef<'button'>, 'children' | 'aria-label'> & { label: string; icon: ReactNode; busy?: boolean }

/** Bouton à icône seule : dessin de 20 px, zone carrée de la hauteur du contrôle (44 px au doigt). Le nom est obligatoire. */
export function IconButton({ label, icon, variant = 'nu', size, busy, className, type = 'button', onClick, ...rest }: IconButtonProps) {
  const clic = (e: MouseEvent<HTMLButtonElement>): void => {
    if (busy) e.preventDefault()
    else onClick?.(e)
  }
  return (
    <button type={type} className={cx('bouton', className)} {...attributs({ variant, size, busy })} data-icone="" aria-label={label} onClick={clic} {...rest}>
      {busy ? <Busy /> : icon}
    </button>
  )
}
