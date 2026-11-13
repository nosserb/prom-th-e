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
  icon?: ReactNode
  iconEnd?: ReactNode
  /**
   * Occupé : `aria-busy`, l'icône devient l'indicateur `pas`, le libellé et la largeur ne changent pas. Sans icône, le libellé
   * s'efface sous l'indicateur centré et reste le nom du bouton. Le clic ne part pas.
   */
  busy?: boolean
  /** Pleine largeur de son conteneur. */
  block?: boolean
}

/**
 * Indicateur d'attente d'un bouton : un bloc de 6 px qui tourne en quatre pas de feu. `flottant` : le bouton n'a pas d'icône,
 * l'indicateur se centre par-dessus le libellé effacé, pour que la largeur ne change pas.
 */
export function Busy({ flottant = false }: { flottant?: boolean }) {
  return <span className="occupe" data-flottant={flottant ? '' : undefined} aria-hidden="true" />
}

function Contenu({ icon, iconEnd, busy, children }: Pick<Commun, 'icon' | 'iconEnd' | 'busy'> & { children: ReactNode }) {
  return (
    <>
      {busy ? <Busy flottant={!icon} /> : icon}
      {busy && !icon ? <span className="bouton-efface">{children}</span> : children}
      {iconEnd}
    </>
  )
}

const attributs = ({ variant = 'contour', size = 'm', busy, block }: Commun) => ({
  'data-variante': variant,
  'data-taille': size,
  'data-bloc': block ? '' : undefined,
  'aria-busy': busy ? true : undefined,
})

export type ButtonProps = Commun & ComponentPropsWithRef<'button'> & { children: ReactNode }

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

export type ButtonLinkProps = Commun & ComponentPropsWithRef<'a'> & { href: string; children: ReactNode }

/** Lien qui a l'air d'un bouton : il mène quelque part, il n'agit pas. */
export function ButtonLink({ variant, size, icon, iconEnd, busy, block, className, children, ...rest }: ButtonLinkProps) {
  return (
    <a className={cx('bouton', className)} {...attributs({ variant, size, busy, block })} {...rest}>
      <Contenu icon={icon} iconEnd={iconEnd} busy={busy}>
        {children}
      </Contenu>
    </a>
  )
}

export type IconButtonProps = Omit<Commun, 'iconEnd' | 'block'> & Omit<ComponentPropsWithRef<'button'>, 'children' | 'aria-label'> & { label: string; icon: ReactNode }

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
