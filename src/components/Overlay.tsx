/**
 * Calques (B-plan 1.4) : fenêtre modale, confirmation, volet, notifications. Tous vivent dans `#calques`, hors de `#root`.
 * Un calque ouvert rend le reste de la page `inert`, garde le focus chez lui, se ferme à Échap et rend le focus à l'élément
 * d'origine. Les pages héritées passent par le même `useCalque` (ui.tsx) : seul l'endroit du DOM change pour elles.
 */
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type AnimationEvent as ReactAnimationEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { useToastList, type Toast } from '@/services/stores.tsx'
import { Meander } from './brand.tsx'
import { Button, IconButton } from './Button.tsx'

// ------------------------------------------------------------------ Racine et pile des calques

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
const CHAMP_SAISIE = 'input:not([disabled], [type="hidden"]),select:not([disabled]),textarea:not([disabled])'

/**
 * Focus à l'ouverture d'un calque (UX C2) : `[data-autofocus]`, puis le premier champ, puis le premier élément focalisable
 * qui n'est pas la croix (le corps, puis le pied), la croix en dernier (`data-fermer`), enfin le panneau lui-même.
 */
export function premierFocus(zone: HTMLElement): HTMLElement {
  const focalisables = [...zone.querySelectorAll<HTMLElement>(FOCUSABLE)]
  return (
    zone.querySelector<HTMLElement>('[data-autofocus]') ??
    zone.querySelector<HTMLElement>(CHAMP_SAISIE) ??
    focalisables.find((el) => !el.closest('[data-fermer]')) ??
    focalisables[0] ??
    zone
  )
}

/** `#calques`, frère de `#root` (index.html). Créé à la demande là où il manque : tests, page sans index.html. */
export function racineCalques(): HTMLElement {
  let racine = document.getElementById('calques')
  if (!racine) {
    racine = document.createElement('div')
    racine.id = 'calques'
    document.body.append(racine)
  }
  return racine
}

/** Calques ouverts, du plus ancien au plus récent. Seul le dernier répond au clavier. */
const pile: HTMLElement[] = []
/** Éléments rendus inertes par la pile, et eux seuls : un élément déjà inerte pour une autre raison (volet fermé) n'est pas touché. */
const marques = new Set<Element>()
let debordement: string | null = null

/** Ceux qui suivent l'ouverture des fenêtres modales : la pile des notifications (N1). */
const abonnes = new Set<() => void>()
const abonner = (f: () => void): (() => void) => {
  abonnes.add(f)
  return () => {
    abonnes.delete(f)
  }
}
/** Une fenêtre modale (Modal ou modale héritée) est ouverte. Un volet n'en est pas une. */
const modaleOuverte = (): boolean => pile.some((el) => el.classList.contains('calque-voile') || el.classList.contains('voile'))

/** Vrai tant qu'une fenêtre modale est ouverte, quelle qu'elle soit. */
export function useModaleOuverte(): boolean {
  return useSyncExternalStore(abonner, modaleOuverte, () => false)
}

function appliquer(): void {
  appliquerInertie()
  for (const f of abonnes) f()
}

function appliquerInertie(): void {
  for (const el of marques) el.removeAttribute('inert')
  marques.clear()
  const haut = pile.at(-1)
  if (!haut) {
    if (debordement !== null) document.body.style.overflow = debordement
    debordement = null
    return
  }
  if (debordement === null) {
    debordement = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  }
  const racine = racineCalques()
  const marquer = (el: Element): void => {
    if (el.hasAttribute('inert') || el.tagName === 'SCRIPT' || el.tagName === 'TEMPLATE') return
    el.setAttribute('inert', '')
    marques.add(el)
  }
  for (const el of document.body.children) if (el !== racine) marquer(el)
  // Dans #calques : les calques de dessous deviennent inertes, les notifications restent lisibles et annoncées.
  for (const el of racine.children) if (el !== haut && !el.hasAttribute('data-notifications')) marquer(el)
}

interface OptionsCalque {
  /** L'élément le plus extérieur rendu dans `#calques` (voile compris). */
  racine: RefObject<HTMLElement | null>
  /** La zone où le focus tourne. */
  panneau: RefObject<HTMLElement | null>
  /** Ouvert. À faux, le calque rend tout de suite le focus et l'inertie, même s'il reste affiché le temps de sa sortie. */
  actif: boolean
  onEchap(): void
  /** Élément focalisé à l'ouverture. Sinon l'ordre de `premierFocus`. */
  focus?: () => HTMLElement | null | undefined
}

/** Piège de focus, Échap, inertie du reste de la page, focus rendu. Partagé par Modal, Volet et la modale héritée. */
export function useCalque({ racine, panneau, actif, onEchap, focus }: OptionsCalque): void {
  const echap = useRef(onEchap)
  const choix = useRef(focus)
  useEffect(() => {
    echap.current = onEchap
    choix.current = focus
  })

  useEffect(() => {
    const el = racine.current
    const zone = panneau.current
    if (!actif || !el || !zone) return
    const precedent = document.activeElement instanceof HTMLElement ? document.activeElement : null
    pile.push(el)
    appliquer()
    const premier = choix.current?.() ?? premierFocus(zone)
    premier.focus()

    const onKey = (e: KeyboardEvent): void => {
      if (pile.at(-1) !== el) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        echap.current()
        return
      }
      if (e.key !== 'Tab') return
      const items = [...zone.querySelectorAll<HTMLElement>(FOCUSABLE)]
      const head = items[0]
      const tail = items.at(-1)
      if (!head || !tail) {
        e.preventDefault()
        return
      }
      const ici = document.activeElement
      if (!(ici instanceof Node) || !zone.contains(ici)) {
        e.preventDefault()
        ;(e.shiftKey ? tail : head).focus()
      } else if (e.shiftKey && ici === head) {
        e.preventDefault()
        tail.focus()
      } else if (!e.shiftKey && ici === tail) {
        e.preventDefault()
        head.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      const i = pile.lastIndexOf(el)
      if (i >= 0) pile.splice(i, 1)
      appliquer()
      if (precedent?.isConnected) precedent.focus()
    }
  }, [actif, racine, panneau])
}

// ------------------------------------------------------------------ Présence

export type EtatPresence = 'entree' | 'ouvert' | 'sortie'

/** Minuterie de secours de la sortie : la sortie dure --duree-2 (160 ms), 50 ms de marge. */
export const SECOURS_SORTIE_MS = 210

/** Sans Web Animations (jsdom) ou sous `prefers-reduced-motion`, aucune sortie ne se joue : le démontage est immédiat. */
function sortieJouable(): boolean {
  if (typeof Element === 'undefined' || typeof Element.prototype.getAnimations !== 'function') return false
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Montage d'un calque qui joue sa sortie (MVT 8 et 9). `etat` va sur `data-etat`, `onAnimationEnd` sur l'élément qui anime.
 * Démontage à la fin de l'animation de sortie, ou à 210 ms au plus tard.
 */
export function usePresence(open: boolean): { mounted: boolean; etat: EtatPresence; onAnimationEnd(e: ReactAnimationEvent<HTMLElement>): void } {
  const [mounted, setMounted] = useState(open)
  const [etat, setEtat] = useState<EtatPresence>(open ? 'entree' : 'sortie')
  const [vu, setVu] = useState(open)
  if (open !== vu) {
    setVu(open)
    setEtat(open ? 'entree' : 'sortie')
    setMounted(open || sortieJouable())
  }

  useEffect(() => {
    if (open || !mounted) return
    const timer = window.setTimeout(() => setMounted(false), SECOURS_SORTIE_MS)
    return () => window.clearTimeout(timer)
  }, [open, mounted])

  const onAnimationEnd = useCallback(
    (e: ReactAnimationEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget) return
      if (etat === 'sortie') setMounted(false)
      else if (etat === 'entree') setEtat('ouvert')
    },
    [etat],
  )
  return { mounted, etat, onAnimationEnd }
}

// ------------------------------------------------------------------ Armement

/** Durée de l'entrée d'un dialogue (--duree-3, 240 ms). Le bouton qui confirme ne répond pas avant. */
export const ARMEMENT_MS = 240

export interface Armement {
  onClick(): void
  onKeyDown(e: ReactKeyboardEvent<HTMLElement>): void
  /** Présent quand le bouton répond. Aucune règle de style ne le lit : le rendu ne change pas. Les tests l'attendent avant de cliquer. */
  'data-arme'?: ''
}

/**
 * Armement du bouton qui confirme une action réelle (DEC 9). Une touche maintenue ne traverse pas le dialogue qui vient de s'ouvrir :
 * un appui répété sur Entrée ou Espace est annulé, et toute activation pendant l'entrée du dialogue est ignorée.
 * Un nouvel appui, après l'entrée, confirme normalement, au clavier comme au pointeur.
 * Les 240 ms partent de la première image du dialogue (`requestAnimationFrame`), pas du rendu React (B-decisions 13, MVT constat 1).
 * `ouvert` : pour un dialogue qui reste monté fermé, l'armement repart de zéro à chaque ouverture.
 */
export function useArmement(action: () => void, ouvert = true): Armement {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!ouvert) return
    let timer: number | undefined
    const image = window.requestAnimationFrame(() => {
      timer = window.setTimeout(() => setArmed(true), ARMEMENT_MS)
    })
    return () => {
      window.cancelAnimationFrame(image)
      window.clearTimeout(timer)
      setArmed(false)
    }
  }, [ouvert])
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

// ------------------------------------------------------------------ Fenêtre modale

export type TailleCalque = 's' | 'm' | 'l' | 'xl'

export interface ModalProps {
  title: string
  subtitle?: ReactNode
  onClose(): void
  children: ReactNode
  footer?: ReactNode
  /** `bas` : ancrée au bas de la colonne de contenu (exécution d'une commande, ARB 1.1 ligne 9). `centre` : le reste. */
  placement?: 'centre' | 'bas'
  size?: TailleCalque
  /** Frise de 12 px au bord haut. Réservée au dialogue d'exécution (ARB 2.6). */
  lintel?: boolean
  initialFocus?: RefObject<HTMLElement | null>
  /** Ce que le lecteur d'écran lit à l'ouverture après le titre : la commande, pour une confirmation. */
  describedBy?: string
  /** À faux, le calque joue sa sortie puis se démonte. Un parent qui démonte la modale lui-même n'a pas de sortie. */
  open?: boolean
  /** Le titre est une question (confirmation) : `--t-interface` en 600, pour que la commande reste le plus grand texte. */
  question?: boolean
}

/** Fenêtre modale : portail dans `#calques`, page inerte dessous, focus piégé, Échap, focus rendu. Feuille basse en étroit. */
export function Modal({ title, subtitle, onClose, children, footer, placement = 'centre', size = 'm', lintel = false, initialFocus, describedBy, open = true, question = false }: ModalProps) {
  const { mounted, etat, onAnimationEnd } = usePresence(open)
  if (!mounted) return null
  return (
    <ModalOuverte
      {...{ title, subtitle, onClose, footer, placement, size, lintel, initialFocus, describedBy, question }}
      actif={open}
      etat={etat}
      onAnimationEnd={onAnimationEnd}
    >
      {children}
    </ModalOuverte>
  )
}

interface ModalOuverteProps extends Omit<ModalProps, 'open'> {
  actif: boolean
  etat: EtatPresence
  onAnimationEnd(e: ReactAnimationEvent<HTMLElement>): void
}

function ModalOuverte({ title, subtitle, onClose, children, footer, placement, size, lintel, initialFocus, describedBy, question, actif, etat, onAnimationEnd }: ModalOuverteProps) {
  const voile = useRef<HTMLDivElement>(null)
  const panneau = useRef<HTMLDivElement>(null)
  useCalque({ racine: voile, panneau, actif, onEchap: onClose, focus: () => initialFocus?.current })
  return createPortal(
    <div
      ref={voile}
      className="calque-voile"
      data-placement={placement}
      data-etat={etat}
      inert={!actif}
      onAnimationEnd={onAnimationEnd}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <PanneauCalque ref={panneau} modal {...{ title, subtitle, onClose, footer, size, lintel, describedBy, question }}>
        {children}
      </PanneauCalque>
    </div>,
    racineCalques(),
  )
}

interface PanneauCalqueProps extends Pick<ModalProps, 'title' | 'subtitle' | 'onClose' | 'children' | 'footer' | 'size' | 'lintel' | 'describedBy' | 'question'> {
  ref?: Ref<HTMLDivElement>
  /** Dans un calque ouvert : `role="dialog"` et `aria-modal`. Sans lui, le panneau est une illustration dans la page (atelier). */
  modal?: boolean
}

/** Le panneau d'une fenêtre : linteau, tête, corps, pied. Modal l'enveloppe du voile et du portail. L'atelier le montre seul. */
export function PanneauCalque({ ref, title, subtitle, onClose, children, footer, size = 'm', lintel = false, describedBy, question = false, modal = false }: PanneauCalqueProps) {
  const titleId = useId()
  const subtitleId = useId()
  const decrit = [subtitle ? subtitleId : null, describedBy].filter(Boolean).join(' ') || undefined
  return (
    <div
      ref={ref}
      className="calque"
      data-taille={size}
      role={modal ? 'dialog' : 'group'}
      aria-modal={modal ? true : undefined}
      aria-labelledby={titleId}
      aria-describedby={decrit}
      tabIndex={modal ? -1 : undefined}
    >
      {lintel ? <Meander className="calque-linteau" opacity={1} /> : null}
      <div className="calque-tete">
        <div className="calque-titres">
          <h2 id={titleId} className={question ? 'calque-question' : 'calque-titre t-titre-3'}>
            {title}
          </h2>
          {subtitle ? (
            <p id={subtitleId} className="calque-sous-titre">
              {subtitle}
            </p>
          ) : null}
        </div>
        <IconButton className="calque-fermer" label="Fermer" icon={<X />} onClick={onClose} data-fermer="" />
      </div>
      <div className="calque-corps">{children}</div>
      {footer ? <div className="calque-pied">{footer}</div> : null}
    </div>
  )
}

// ------------------------------------------------------------------ Confirmation

interface ConfirmDialogBase {
  /** La question (« Exécuter cette commande ? »). Pas de sous-titre : rien ne s'intercale avant la commande (B-decisions 13). */
  title: string
  /** `attention` : exécution, bouton feu. `danger` : suppression, déblocage, bouton rouge. */
  tone?: 'attention' | 'danger'
  confirmLabel: string
  cancelLabel?: string
  confirmDisabled?: boolean
  /**
   * Focus à l'ouverture (ARB U7, B-decisions 13). Par défaut, quel que soit le ton : la case à cocher du corps s'il y en a une,
   * sinon « Annuler ». `confirm` seulement pour une commande de lecture tapée par toi. `field` : le premier champ du corps.
   */
  initialFocus?: 'confirm' | 'cancel' | 'field'
  onConfirm(): void
  onCancel(): void
  /**
   * Le corps, dans l'ordre où il sera lu à l'ouverture : la commande, puis la ligne du niveau (mot et phrase), puis le reste.
   * Pour une suppression : l'objet supprimé.
   */
  children: ReactNode
  placement?: 'centre' | 'bas'
  size?: TailleCalque
  lintel?: boolean
  /** Ce qui est lu à l'ouverture après la question. Par défaut : le corps entier, dans son ordre. */
  describedBy?: string
  open?: boolean
}

/** Un bouton qui peut être occupé porte une icône (CD, décision 11) : `busy` exige `confirmIcon`. */
export type ConfirmDialogProps = ConfirmDialogBase & ({ busy?: undefined; confirmIcon?: ReactNode } | { busy: boolean; confirmIcon: ReactNode })

const CHAMP = 'input:not([disabled]),select:not([disabled]),textarea:not([disabled])'
const CASE = 'input[type="checkbox"]:not([disabled])'

/**
 * Confirmation d'une action réelle. Le bouton qui confirme est armé (DEC 9) : Entrée maintenue ne le traverse pas, rien ne part
 * pendant l'entrée du dialogue. L'action d'abord, « Annuler » ensuite, dans l'ordre du DOM (RESP 5.5).
 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const {
    title,
    tone = 'attention',
    confirmLabel,
    cancelLabel = 'Annuler',
    confirmDisabled = false,
    initialFocus,
    onConfirm,
    onCancel,
    children,
    placement = 'centre',
    size = 'm',
    lintel = false,
    describedBy,
    open = true,
  } = props
  const confirmer = useRef<HTMLButtonElement>(null)
  const annuler = useRef<HTMLButtonElement>(null)
  const corps = useRef<HTMLDivElement>(null)
  const corpsId = useId()
  const armement = useArmement(onConfirm, open)
  // Lu au moment de l'ouverture (effet de Modal), quand le corps et les boutons sont montés.
  const focus = useMemo<RefObject<HTMLElement | null>>(
    () => ({
      get current() {
        if (initialFocus === 'cancel') return annuler.current
        if (initialFocus === 'field') return corps.current?.querySelector<HTMLElement>(CHAMP) ?? annuler.current
        if (initialFocus === 'confirm' && confirmer.current && !confirmer.current.disabled) return confirmer.current
        return corps.current?.querySelector<HTMLElement>(CASE) ?? annuler.current
      },
    }),
    [initialFocus],
  )
  const variante = tone === 'danger' ? 'danger' : 'feu'
  const bouton =
    props.busy === undefined ? (
      <Button ref={confirmer} variant={variante} icon={props.confirmIcon} disabled={confirmDisabled} {...armement}>
        {confirmLabel}
      </Button>
    ) : (
      <Button ref={confirmer} variant={variante} icon={props.confirmIcon} busy={props.busy} disabled={confirmDisabled} {...armement}>
        {confirmLabel}
      </Button>
    )
  return (
    <Modal
      title={title}
      onClose={onCancel}
      placement={placement}
      size={size}
      lintel={lintel}
      initialFocus={focus}
      describedBy={describedBy ?? corpsId}
      open={open}
      question
      footer={
        <>
          {bouton}
          <Button ref={annuler} variant="contour" onClick={onCancel}>
            {cancelLabel}
          </Button>
        </>
      }
    >
      <div ref={corps} id={corpsId} className="calque-pile">
        {children}
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------------ Volet

export interface VoletProps {
  side: 'gauche' | 'droite' | 'bas'
  title: string
  open: boolean
  onClose(): void
  children: ReactNode
  /** Le titre reste dans l'arbre d'accessibilité mais n'est pas affiché (tiroir de navigation qui montre déjà la marque). */
  hideTitle?: boolean
}

/** Volet latéral ou bas (tiroir, « Sections », exemples, conversations). Toujours monté, fermé en `visibility: hidden` et `inert`. */
export function Volet({ side, title, open, onClose, children, hideTitle = false }: VoletProps) {
  const racine = useRef<HTMLDivElement>(null)
  const panneau = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useCalque({ racine, panneau, actif: open, onEchap: onClose })
  return createPortal(
    <div ref={racine} className="volet-calque" data-ouvert={open ? '' : undefined} inert={!open}>
      <div className="volet-voile" onMouseDown={onClose} />
      <div ref={panneau} className="volet" data-cote={side} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="volet-tete" data-cache={hideTitle ? '' : undefined}>
          <h2 id={titleId} className={hideTitle ? 'sr' : 't-titre-3'}>
            {title}
          </h2>
          <IconButton className="volet-fermer" label="Fermer" icon={<X />} onClick={onClose} data-fermer="" />
        </div>
        <div className="volet-corps">{children}</div>
      </div>
    </div>,
    racineCalques(),
  )
}

// ------------------------------------------------------------------ Notifications

/** Succès et information : 5 s, en pause au survol et au focus (MVT 9). Une erreur reste jusqu'à ce que tu la fermes. */
export const DUREE_NOTIFICATION_MS = 5000

const ICONE_NOTIFICATION = { ok: CircleCheck, erreur: CircleAlert, info: Info } as const
const TON_NOTIFICATION = { ok: 'sur', erreur: 'danger', info: 'eteint' } as const

/**
 * Notifications : pile ancrée en bas, la plus ancienne en haut. Deux régions vivantes toujours présentes : le reste en
 * `role="status"`, puis les erreurs en `role="alert"`, contre le bord. Elles vivent dans `#calques` : un dialogue ouvert ne
 * les rend pas inertes. En étroit, la pile passe en haut (notification.css).
 * Tant qu'une fenêtre modale est ouverte (N1, B-decisions 14), la pile se replie en une ligne de compte en haut de la fenêtre,
 * et la fenêtre lui laisse sa place : rien ne recouvre la commande à confirmer, son niveau ni ses boutons, quel que soit le
 * nombre d'erreurs. Les notifications restent dans le DOM hors de la vue (une erreur qui arrive est annoncée) et reviennent
 * toutes à la fermeture, puisqu'une erreur n'est jamais évincée.
 */
export function Toasts() {
  const { toasts, dismiss } = useToastList()
  const replie = useModaleOuverte() && toasts.length > 0
  const erreurs = toasts.filter((t) => t.tone === 'erreur').length
  const [pause, setPause] = useState(false)
  const [partantes, setPartantes] = useState<Toast[]>([])
  const [vues, setVues] = useState(toasts)
  if (vues !== toasts) {
    const parties = vues.filter((t) => !toasts.some((n) => n.id === t.id))
    setVues(toasts)
    if (parties.length) setPartantes((p) => [...p, ...parties])
  }
  const oublier = useCallback((id: number) => setPartantes((p) => p.filter((t) => t.id !== id)), [])
  const toutes = [...toasts.map((t) => ({ t, open: true })), ...partantes.map((t) => ({ t, open: false }))].sort((a, b) => a.t.id - b.t.id)
  const rendre = (erreurs: boolean) =>
    toutes
      .filter(({ t }) => (t.tone === 'erreur') === erreurs)
      .map(({ t, open }) => <Notification key={t.id} toast={t} open={open} pause={pause} onClose={() => dismiss(t.id)} onParti={() => oublier(t.id)} />)

  return createPortal(
    <div
      className="notifications"
      data-notifications=""
      data-replie={replie ? '' : undefined}
      onPointerEnter={() => setPause(true)}
      onPointerLeave={() => setPause(false)}
      onFocus={() => setPause(true)}
      onBlur={(e) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setPause(false)
      }}
    >
      {replie ? <CompteDesNotifications erreurs={erreurs} autres={toasts.length - erreurs} /> : null}
      {/* Les succès au-dessus, les erreurs contre le bord : un succès qui part ne fait pas sauter une erreur (MVT 9). */}
      <div className="notifications-pile" role="status">
        {rendre(false)}
      </div>
      <div className="notifications-pile" role="alert">
        {rendre(true)}
      </div>
    </div>,
    racineCalques(),
  )
}

/** « 3 erreurs en attente », « 2 erreurs et 1 autre en attente », « 1 notification en attente ». */
export function texteDuCompte(erreurs: number, autres: number): string {
  const s = (n: number): string => (n > 1 ? 's' : '')
  if (erreurs > 0 && autres > 0) return `${erreurs} erreur${s(erreurs)} et ${autres} autre${s(autres)} en attente`
  if (erreurs > 0) return `${erreurs} erreur${s(erreurs)} en attente`
  return `${autres} notification${s(autres)} en attente`
}

/** La ligne de compte qui tient la place de la pile pendant qu'une fenêtre modale est ouverte. Exportée pour l'atelier. */
export function CompteDesNotifications({ erreurs, autres }: { erreurs: number; autres: number }) {
  const Icone = erreurs > 0 ? CircleAlert : Info
  return (
    <p className="notifications-compte" data-ton={erreurs > 0 ? 'danger' : 'eteint'}>
      <Icone className="notification-icone" aria-hidden="true" />
      <span className="notifications-compte-texte">{texteDuCompte(erreurs, autres)}</span>
    </p>
  )
}

/** Une notification. Exportée pour l'atelier, qui la montre hors de la pile (`pause`, aucune minuterie). */
export function Notification({ toast, open, pause, onClose, onParti }: { toast: Toast; open: boolean; pause: boolean; onClose(): void; onParti(): void }) {
  const { mounted, etat, onAnimationEnd } = usePresence(open)
  const reste = useRef(DUREE_NOTIFICATION_MS)
  const fermer = useRef(onClose)
  useEffect(() => {
    fermer.current = onClose
  })
  useEffect(() => {
    if (!open || pause || toast.tone === 'erreur') return
    const debut = Date.now()
    const timer = window.setTimeout(() => fermer.current(), reste.current)
    return () => {
      window.clearTimeout(timer)
      reste.current -= Date.now() - debut
    }
  }, [open, pause, toast.tone])
  useEffect(() => {
    if (!mounted) onParti()
  }, [mounted, onParti])
  if (!mounted) return null
  const Icone = ICONE_NOTIFICATION[toast.tone]
  return (
    <div className="notification" data-ton={TON_NOTIFICATION[toast.tone]} data-etat={etat} inert={!open} onAnimationEnd={onAnimationEnd}>
      <Icone className="notification-icone" aria-hidden="true" />
      <div className="notification-texte">
        <p className="notification-titre">{toast.title}</p>
        {toast.body ? <p className="notification-corps">{toast.body}</p> : null}
      </div>
      <IconButton label="Fermer la notification" icon={<X />} size="s" onClick={onClose} />
    </div>
  )
}
