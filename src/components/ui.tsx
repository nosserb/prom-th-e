/** Kit d'interface de la console : fenêtres modales, notifications, états vides, code PowerShell, badges. */
import { CircleAlert, CircleCheck, Info, LoaderCircle, RefreshCw, ShieldAlert, ShieldCheck, ShieldX, TriangleAlert, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { RiskLevel, Severity } from '@shared/types.ts'
import { SEVERITY_COLOR, SEVERITY_LABEL, cx } from '@/lib/format.ts'
import { tokenize } from '@/lib/psHighlight.ts'
import { useToastList } from '@/services/stores.tsx'
import { Flame, Meander } from './brand.tsx'

// ------------------------------------------------------------------ Fenêtre modale

interface ModalProps {
  title: string
  subtitle?: ReactNode
  onClose(): void
  children: ReactNode
  footer?: ReactNode
  width?: number
  icon?: ReactNode
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

/** Fenêtre modale accessible : focus piégé, Échap pour fermer, focus rendu à l'élément d'origine. */
export function Modal({ title, subtitle, onClose, children, footer, width, icon }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = ref.current
    const first = panel?.querySelector<HTMLElement>('[data-autofocus]') ?? panel?.querySelector<HTMLElement>(FOCUSABLE)
    first?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close.current()
        return
      }
      if (e.key !== 'Tab' || !panel) return
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)]
      const head = items[0]
      const tail = items[items.length - 1]
      if (!head || !tail) return
      if (e.shiftKey && document.activeElement === head) {
        e.preventDefault()
        tail.focus()
      } else if (!e.shiftKey && document.activeElement === tail) {
        e.preventDefault()
        head.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = overflow
      previous?.focus()
    }
  }, [])

  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className="modale" role="dialog" aria-modal="true" aria-labelledby={titleId} style={width ? ({ '--l': `${width}px` } as CSSProperties) : undefined}>
        <div className="modale-tete">
          {icon}
          <div style={{ minWidth: 0 }}>
            <h2 id={titleId}>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <span className="espace" />
          <button type="button" className="btn btn-nu btn-s btn-carre" onClick={onClose} aria-label="Fermer">
            <X size={16} />
          </button>
        </div>
        <Meander className="modale-frise" />
        <div className="modale-corps">{children}</div>
        {footer ? <div className="modale-pied">{footer}</div> : null}
      </div>
    </div>
  )
}

/** Durée de l'entrée d'une fenêtre modale (animation `modale`, 0,24 s). Le bouton qui confirme ne répond pas avant. */
export const ARMEMENT_MS = 240

interface Armement {
  onClick(): void
  onKeyDown(e: ReactKeyboardEvent<HTMLElement>): void
  /** Présent quand le bouton répond. Aucune règle de style ne le lit : le rendu ne change pas. Les tests l'attendent avant de cliquer. */
  'data-arme'?: ''
}

/**
 * Armement du bouton qui confirme une action réelle (DEC 9). Une touche maintenue ne traverse pas le dialogue qui vient de s'ouvrir :
 * un appui répété sur Entrée ou Espace est annulé, et toute activation pendant l'entrée du dialogue est ignorée.
 * Un nouvel appui, après l'entrée, confirme normalement, au clavier comme au pointeur.
 */
export function useArmement(action: () => void): Armement {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setArmed(true), ARMEMENT_MS)
    return () => window.clearTimeout(timer)
  }, [])
  return {
    'data-arme': armed ? '' : undefined,
    onKeyDown: (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && (e.repeat || !armed)) e.preventDefault()
    },
    onClick: () => {
      if (armed) action()
    },
  }
}

// ------------------------------------------------------------------ Notifications

export function Toasts() {
  const { toasts, dismiss } = useToastList()
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone}`}>
          {t.tone === 'ok' ? <CircleCheck /> : t.tone === 'erreur' ? <CircleAlert /> : <Info />}
          <div style={{ minWidth: 0, flex: 1 }}>
            <b>{t.title}</b>
            {t.body ? <span>{t.body}</span> : null}
          </div>
          <button type="button" className="btn btn-nu btn-s btn-carre" onClick={() => dismiss(t.id)} aria-label="Fermer la notification">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ États

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="vide">
      <Flame />
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  )
}

const VERBS = ['Réflexion', 'Analyse', 'Décryptage', 'Forge', 'Attise les braises', 'Allume le feu', 'Énumération', 'Investigation']

/** Indicateur de chargement : la flamme, et un des verbes de la TUI. */
export function Loading({ label }: { label?: string }) {
  const verb = useMemo(() => VERBS[Math.floor(Math.random() * VERBS.length)] ?? 'Analyse', [])
  return (
    <span className="chargement" role="status">
      <Flame animated />
      {label ?? `${verb}…`}
    </span>
  )
}

export function Skeleton({ height = 16, width = '100%' }: { height?: number; width?: number | string }) {
  return <span className="os" style={{ display: 'block', height, width }} aria-hidden="true" />
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="encadre encadre-danger" role="alert">
      <CircleAlert />
      <div style={{ flex: 1 }}>{message}</div>
      {onRetry ? (
        <button type="button" className="btn btn-trait btn-s" onClick={onRetry}>
          <RefreshCw size={14} /> Réessayer
        </button>
      ) : null}
    </div>
  )
}

export function Callout({ tone = 'or', children }: { tone?: 'or' | 'alerte' | 'danger' | 'ok'; children: ReactNode }) {
  const Icon = tone === 'danger' ? CircleAlert : tone === 'alerte' ? TriangleAlert : tone === 'ok' ? CircleCheck : Info
  return (
    <div className={`encadre encadre-${tone}`}>
      <Icon />
      <div style={{ minWidth: 0, flex: 1 }}>{children}</div>
    </div>
  )
}

export function Spinner({ size = 16 }: { size?: number }) {
  return <LoaderCircle size={size} className="tourne" aria-hidden="true" />
}

// ------------------------------------------------------------------ Badges

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <span className="sev" style={{ '--c': SEVERITY_COLOR[severity] } as CSSProperties}>
      <i />
      {SEVERITY_LABEL[severity]}
    </span>
  )
}

const LEVELS: Record<RiskLevel, { label: string; tone: string; Icon: typeof ShieldCheck }> = {
  read: { label: 'Lecture', tone: 'badge-ok', Icon: ShieldCheck },
  sensitive: { label: 'Sensible', tone: 'badge-alerte', Icon: ShieldAlert },
  denied: { label: 'Refusée', tone: 'badge-danger', Icon: ShieldX },
}

export function LevelBadge({ level }: { level: RiskLevel }) {
  const { label, tone, Icon } = LEVELS[level]
  return (
    <span className={`badge ${tone}`}>
      <Icon />
      {label}
    </span>
  )
}

export function Dot({ state }: { state: 'ok' | 'ko' | 'attente' | 'actif' | 'neutre' }) {
  return <span className={cx('point', state !== 'neutre' && `point-${state}`)} aria-hidden="true" />
}

// ------------------------------------------------------------------ Code PowerShell

/** Commande PowerShell colorée. Le texte reste du texte : rien n'est interprété. */
export function Ps({ code, block = false, className }: { code: string; block?: boolean; className?: string }) {
  const tokens = useMemo(() => tokenize(code), [code])
  const Tag = block ? 'pre' : 'span'
  return (
    <Tag className={cx('ps', block && 'ps-bloc', className)} style={block ? { margin: 0 } : undefined}>
      {tokens.map((t, i) => (t.kind === 'txt' ? t.text : <span key={i} className={`k-${t.kind}`}>{t.text}</span>))}
    </Tag>
  )
}

// ------------------------------------------------------------------ Effets

/** Fait suivre le pointeur par une lueur sur les éléments « .lueur ». */
export function glow(e: PointerEvent<HTMLElement>): void {
  const rect = e.currentTarget.getBoundingClientRect()
  e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`)
  e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`)
}
