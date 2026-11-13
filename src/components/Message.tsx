/**
 * Messages et états (B-plan 1.4, ARB 2.1, MVT 12 et 16). Un message : filet gauche de 2 px au ton, icône au ton, texte en
 * --texte, aucun fond au repos. Seule une arrivée fraîche (`fresh`) pose `retombe` : le ton à 16 % qui revient au fond en 400 ms.
 */
import { CircleAlert, CircleCheck, Info, RefreshCw, TriangleAlert } from 'lucide-react'
import { useMemo, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import type { Ton } from '@/lib/tons.ts'
import { cx } from '@/lib/format.ts'
import { Flame } from './brand.tsx'
import { Button } from './Button.tsx'

export { Busy } from './Button.tsx'

const ICONES = { sur: CircleCheck, attention: TriangleAlert, danger: CircleAlert, eteint: Info, note: Info } as const

interface MessageProps extends Omit<ComponentPropsWithoutRef<'div'>, 'title'> {
  tone?: Ton | 'note'
  title?: ReactNode
  action?: ReactNode
  /** Arrivée qui demande l'attention (refus, erreur) : `retombe` une fois. Jamais à la relecture ni au rafraîchissement. */
  fresh?: boolean
  /** Icône propre au message, à la place de celle du ton : le refus a la sienne, la même partout (ARB 15). */
  icon?: ReactNode
  children?: ReactNode
}

export function Message({ tone = 'note', title, action, fresh = false, icon, children, className, ...rest }: MessageProps) {
  const [frais, setFrais] = useState(fresh)
  const Icone = ICONES[tone]
  return (
    <div
      className={cx('message', className)}
      data-ton={tone === 'note' ? undefined : tone}
      data-frais={frais ? '' : undefined}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) setFrais(false)
      }}
      {...rest}
    >
      {icon ? <span className="message-icone">{icon}</span> : <Icone className="message-icone" aria-hidden="true" />}
      <div className="message-texte">
        {title ? <p className="message-titre">{title}</p> : null}
        {children}
      </div>
      {action ? <div className="message-action">{action}</div> : null}
    </div>
  )
}

/** Erreur d'un chargement, avec « Réessayer » quand c'est possible. */
export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Message
      tone="danger"
      role="alert"
      action={
        onRetry ? (
          <Button size="s" icon={<RefreshCw aria-hidden="true" />} onClick={onRetry}>
            Réessayer
          </Button>
        ) : null
      }
    >
      <p>{message}</p>
    </Message>
  )
}

/** État vide : une phrase alignée à gauche à la place des données, et un lien (ARB V6). Aucune illustration. */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="etat-vide">
      <p>{children}</p>
      {action}
    </div>
  )
}

const VERBES = ['Réflexion', 'Analyse', 'Décryptage', 'Forge', 'Attise les braises', 'Allume le feu', 'Énumération', 'Investigation']

/**
 * Chargement d'une zone : rien pendant --attente (200 ms), puis la flamme de 36 px qui vacille et son libellé.
 * Le délai est une animation CSS (`animation-delay` et `backwards`) : aucune minuterie.
 */
export function Loading({ label }: { label?: string }) {
  const verbe = useMemo(() => VERBES[Math.floor(Math.random() * VERBES.length)] ?? 'Analyse', [])
  return (
    <span className="attente" role="status">
      <Flame animated className="attente-flamme" />
      {label ?? `${verbe}…`}
    </span>
  )
}

/** Squelette : un aplat fixe à la place d'une donnée qui arrive. */
export function Skeleton({ height = '1rem', width = '100%' }: { height?: number | string; width?: number | string }) {
  return <span className="squelette" style={{ blockSize: height, inlineSize: width }} aria-hidden="true" />
}
