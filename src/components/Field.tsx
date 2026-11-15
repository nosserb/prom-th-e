/**
 * Champs (B-plan 1.4). `Field` pose le libellé, l'aide et l'erreur, et les relie à son enfant : `id`, `aria-describedby`,
 * `aria-invalid`. L'aide n'est plus dans le libellé. Le texte saisi passe à 16 px sous 37,5 rem ou au doigt (--t-saisie).
 * L'erreur porte la marque de l'échec, le carré rouge, centrée sur sa première ligne : le même signe que l'échec partout
 * ailleurs (CD, revue de F4). Plus d'icône ronde.
 */
import { ChevronDown, Search } from 'lucide-react'
import { cloneElement, isValidElement, useId, type ComponentPropsWithRef, type ReactElement, type ReactNode } from 'react'
import { cx, frTexte } from '@/lib/format.ts'
import { MarqueIssue } from './Status.tsx'

interface EnfantDeChamp {
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
  required?: boolean
}

interface FieldProps {
  label: string
  help?: ReactNode
  error?: ReactNode
  /** Le champ peut rester vide : « facultatif » suit le libellé. */
  optional?: boolean
  /** Libellé lu par le lecteur d'écran, pas affiché (le champ de recherche d'une liste). */
  hideLabel?: boolean
  children: ReactElement<EnfantDeChamp>
  className?: string
}

export function Field({ label, help, error, optional = false, hideLabel = false, children, className }: FieldProps) {
  const base = useId()
  const id = children.props.id ?? `${base}-champ`
  const aide = help ? `${base}-aide` : null
  const faute = error ? `${base}-erreur` : null
  const decrit = [children.props['aria-describedby'], aide, faute].filter(Boolean).join(' ') || undefined
  const enfant = isValidElement(children) ? cloneElement(children, { id, 'aria-describedby': decrit, 'aria-invalid': error ? true : undefined }) : children
  return (
    <div className={cx('champ-bloc', className)} data-erreur={error ? '' : undefined}>
      <label htmlFor={id} className={hideLabel ? 'sr' : 'champ-libelle'}>
        {label}
        {optional ? <span className="champ-option"> facultatif</span> : null}
      </label>
      {enfant}
      {help ? (
        <p id={aide ?? undefined} className="champ-aide">
          {frTexte(help)}
        </p>
      ) : null}
      {error ? (
        <p id={faute ?? undefined} className="champ-erreur">
          <span className="champ-erreur-marge">
            <MarqueIssue kind="echec" />
          </span>
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  )
}

/** Champ de texte d'une ligne. `mono` pour un littéral (adresse, chemin, commande) : JetBrains Mono, ligatures coupées. */
export function Input({ className, mono = false, ...rest }: ComponentPropsWithRef<'input'> & { mono?: boolean }) {
  return <input className={cx('entree', className)} data-mono={mono ? '' : undefined} {...rest} />
}

export function Textarea({ className, mono = false, ...rest }: ComponentPropsWithRef<'textarea'> & { mono?: boolean }) {
  return <textarea className={cx('entree', className)} data-mono={mono ? '' : undefined} {...rest} />
}

/** Liste native, avec son chevron dessiné à côté : le menu reste celui du système. */
export function Select({ className, children, ...rest }: ComponentPropsWithRef<'select'>) {
  return (
    <span className="entree-liste">
      <select className={cx('entree', className)} {...rest}>
        {children}
      </select>
      <ChevronDown aria-hidden="true" />
    </span>
  )
}

/**
 * Glissière native. Le libellé reste fixe, la valeur passe par aria-valuetext (UX C19) et s'écrit à côté de la piste, cachée
 * au lecteur d'écran qui la lit déjà sur la glissière.
 */
export function Range({ className, valueText, ...rest }: Omit<ComponentPropsWithRef<'input'>, 'type'> & { valueText: string }) {
  return (
    <span className="glissiere-bloc">
      <input type="range" className={cx('glissiere', className)} aria-valuetext={valueText} {...rest} />
      <span className="glissiere-valeur" aria-hidden="true">
        {valueText}
      </span>
    </span>
  )
}

/** Recherche dans une liste. Le libellé passe par `Field hideLabel` ou `aria-label`. */
export function SearchField({ className, ...rest }: Omit<ComponentPropsWithRef<'input'>, 'type'>) {
  return (
    <span className="champ-recherche">
      <Search aria-hidden="true" />
      <input type="search" className={cx('entree', className)} {...rest} />
    </span>
  )
}

interface CaseProps extends Omit<ComponentPropsWithRef<'input'>, 'type' | 'onChange' | 'checked'> {
  label: ReactNode
  description?: ReactNode
  checked: boolean
  onChange(checked: boolean): void
}

/**
 * Case à cocher. `input type="checkbox"` conservé, dessiné par la feuille. Coche immédiate. Toute la ligne est cliquable
 * (le libellé l'entoure), mais le nom n'est que le libellé : la description passe par `aria-describedby`.
 */
export function Checkbox({ label, description, checked, onChange, className, ...rest }: CaseProps) {
  const nom = useId()
  const desc = useId()
  return (
    <label className={cx('case', className)}>
      <input type="checkbox" className="case-entree" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-labelledby={nom} aria-describedby={description ? desc : undefined} {...rest} />
      <span className="case-texte">
        <span id={nom}>{label}</span>
        {description ? (
          <span id={desc} className="case-description">
            {frTexte(description)}
          </span>
        ) : null}
      </span>
    </label>
  )
}

/**
 * Bascule d'un réglage. C'est une case à cocher (`role="switch"`), que les parcours e2e cochent comme telle. Pouce carré.
 * Le pouce bouge quand le réglage est enregistré : la page passe `checked` à la réponse, pas au clic.
 */
export function Switch({ label, description, checked, onChange, className, ...rest }: CaseProps) {
  const nom = useId()
  const desc = useId()
  return (
    <label className={cx('interrupteur', className)}>
      <span className="case-texte">
        <span id={nom}>{label}</span>
        {description ? (
          <span id={desc} className="case-description">
            {frTexte(description)}
          </span>
        ) : null}
      </span>
      <input type="checkbox" role="switch" className="interrupteur-entree" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-labelledby={nom} aria-describedby={description ? desc : undefined} {...rest} />
    </label>
  )
}
