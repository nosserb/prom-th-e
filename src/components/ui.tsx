/**
 * Kit d'interface d'avant la refonte : ce que les pages héritées importent encore. Les primitives neuves sont dans Button, Field, Tabs,
 * Register, Table, Status, Message, Code, Text et Overlay. Ce fichier disparaît quand plus aucune page ne l'importe.
 */
import { CircleAlert, CircleCheck, Info, LoaderCircle, RefreshCw, ShieldAlert, ShieldCheck, ShieldX, TriangleAlert, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { RiskLevel, Severity } from '@shared/types.ts'
import { SEVERITY_COLOR, SEVERITY_LABEL, cx } from '@/lib/format.ts'
import { tokenize } from '@/lib/psHighlight.ts'
import { useToastList, type Toast } from '@/services/stores.tsx'
import { Flame, Meander } from './brand.tsx'
import { racineCalques, useCalque } from './Overlay.tsx'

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

/**
 * Fenêtre modale des pages héritées, dessin d'avant la refonte. Elle passe par le portail et la pile de calques communs
 * (useCalque) : focus piégé, Échap, focus rendu, reste de la page inerte. Le nouveau dialogue est Modal dans Overlay.tsx.
 */
export function Modal({ title, subtitle, onClose, children, footer, width, icon }: ModalProps) {
  const voile = useRef<HTMLDivElement>(null)
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useCalque({ racine: voile, panneau: ref, actif: true, onEchap: onClose })

  return createPortal(
    <div ref={voile} className="voile" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className="modale" role="dialog" aria-modal="true" aria-labelledby={titleId} style={width ? ({ '--l': `${width}px` } as CSSProperties) : undefined}>
        <div className="modale-tete">
          {icon}
          <div style={{ minWidth: 0 }}>
            <h2 id={titleId}>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <span className="espace" />
          <button type="button" className="btn btn-nu btn-s btn-carre" onClick={onClose} aria-label="Fermer" data-fermer="">
            <X size={16} />
          </button>
        </div>
        <Meander className="modale-frise" />
        <div className="modale-corps">{children}</div>
        {footer ? <div className="modale-pied">{footer}</div> : null}
      </div>
    </div>,
    racineCalques(),
  )
}

// L'armement vit avec les calques. Réexporté ici pour les pages héritées (command.tsx, AuditModule.tsx).
export { ARMEMENT_MS, useArmement } from './Overlay.tsx'

// ------------------------------------------------------------------ Notifications

/**
 * Notifications des pages héritées, dessin d'avant la refonte. Elles vivent dans #calques pour rester lisibles et annoncées
 * quand une fenêtre modale rend la page inerte. Les durées d'avant la refonte (4,5 s, 8 s pour une erreur) sont tenues ici :
 * la file ne les pose plus, parce que les nouvelles notifications (Overlay.tsx) gardent une erreur jusqu'à sa fermeture.
 */
export function Toasts() {
  const { toasts, dismiss } = useToastList()
  return createPortal(
    <div className="toasts" role="status" aria-live="polite" data-notifications="">
      {toasts.map((t) => (
        <ToastHerite key={t.id} toast={t} dismiss={dismiss} />
      ))}
    </div>,
    racineCalques(),
  )
}

function ToastHerite({ toast: t, dismiss }: { toast: Toast; dismiss(id: number): void }) {
  useEffect(() => {
    const timer = window.setTimeout(() => dismiss(t.id), t.tone === 'erreur' ? 8000 : 4500)
    return () => window.clearTimeout(timer)
  }, [t.id, t.tone, dismiss])
  return (
    <div className={`toast toast-${t.tone}`}>
      {t.tone === 'ok' ? <CircleCheck /> : t.tone === 'erreur' ? <CircleAlert /> : <Info />}
      <div style={{ minWidth: 0, flex: 1 }}>
        <b>{t.title}</b>
        {t.body ? <span>{t.body}</span> : null}
      </div>
      <button type="button" className="btn btn-nu btn-s btn-carre" onClick={() => dismiss(t.id)} aria-label="Fermer la notification">
        <X size={14} />
      </button>
    </div>
  )
}

// ------------------------------------------------------------------ En-tête de page

/** En-tête des pages héritées, avec son surtitre. Le nouvel en-tête, sans surtitre, est PageHead dans Text.tsx. */
export function PageHead({ kicker, title, children, actions }: { kicker: string; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-tete">
      <div>
        <p className="surtitre">{kicker}</p>
        <h1>{title}</h1>
        {children ? <p className="t2 page-intro">{children}</p> : null}
      </div>
      {actions ? <div className="rangee page-actions">{actions}</div> : null}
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
