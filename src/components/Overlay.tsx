/**
 * Calques (B-plan 1.4) : fenêtre modale, confirmation, volet, notifications. Tous vivent dans `#calques`, hors de `#root`.
 * Un calque ouvert rend le reste de la page `inert`, garde le focus chez lui, se ferme à Échap et rend le focus à l'élément
 * d'origine.
 */
import { X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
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
import { useToastList, type Toast, type ToastTone } from '@/services/stores.tsx'
import { useFenetreBasse } from '@/lib/seuils.ts'
import { fr } from '@/lib/format.ts'
import { frProse } from '@/lib/litteraux.ts'
import type { IssueKind } from '@/lib/tons.ts'
import { Meander } from './brand.tsx'
import { Button, IconButton } from './Button.tsx'
import { MarqueIssue } from './Status.tsx'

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

/** Ceux qui suivent l'ouverture des calques : la pile des notifications (N1). */
const abonnes = new Set<() => void>()
const abonner = (f: () => void): (() => void) => {
  abonnes.add(f)
  return () => {
    abonnes.delete(f)
  }
}
/**
 * Un calque est ouvert : fenêtre modale ou volet. Tous passent par useCalque : ils gardent le focus, se ferment
 * par Échap et rendent le reste inerte. Le tiroir de la console en est un, comme une fenêtre (recette de P1, §2).
 */
const calqueOuvert = (): boolean => pile.length > 0

/** Vrai tant qu'un calque est ouvert, quel qu'il soit. */
export function useCalqueOuvert(): boolean {
  return useSyncExternalStore(abonner, calqueOuvert, () => false)
}

/** Le calque du haut est une fenêtre modale (son voile), pas un volet. */
const modaleEnHaut = (): boolean => pile.at(-1)?.classList.contains('calque-voile') ?? false

/**
 * En fenêtre basse, la ligne de compte des notifications entre dans le panneau de la fenêtre modale du haut, en tête, et défile
 * avec lui (CD, arbitrage P5-P1 §2 ter) : la pile ne réserve plus rien, le panneau prend toute la hauteur. Un volet garde la
 * ligne dans la pile, comme toute fenêtre plus haute.
 */
function useCompteAuPanneau(): boolean {
  const modale = useSyncExternalStore(abonner, modaleEnHaut, () => false)
  return useFenetreBasse() && modale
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

/** Piège de focus, Échap, inertie du reste de la page, focus rendu. Partagé par Modal et Volet. */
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
      if (precedent?.isConnected) precedent.focus({ preventScroll: true })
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
 * Démontage à la fin de l'animation de sortie, ou à 210 ms au plus tard. Rouvert pendant sa sortie, il passe à `ouvert` sans
 * rejouer son entrée (MVT 6) : le voile remonte en une image au lieu de repartir de 0.
 */
export function usePresence(open: boolean): { mounted: boolean; etat: EtatPresence; onAnimationEnd(e: ReactAnimationEvent<HTMLElement>): void } {
  const [mounted, setMounted] = useState(open)
  const [etat, setEtat] = useState<EtatPresence>(open ? 'entree' : 'sortie')
  const [vu, setVu] = useState(open)
  if (open !== vu) {
    setVu(open)
    setEtat(open ? (mounted ? 'ouvert' : 'entree') : 'sortie')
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
  /** Ce que le titre cite tel quel (une cible, un nom de session) : `fr` n'y touche pas. */
  litteraux?: readonly string[]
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
  /** Une question qui attend une réponse (UX C8) : `role="alertdialog"` et pas de croix, « Annuler » et Échap suffisent. */
  alerte?: boolean
}

/** Fenêtre modale : portail dans `#calques`, page inerte dessous, focus piégé, Échap, focus rendu. Feuille basse en étroit. */
export function Modal({ title, litteraux, subtitle, onClose, children, footer, placement = 'centre', size = 'm', lintel = false, initialFocus, describedBy, open = true, question = false, alerte = false }: ModalProps) {
  const { mounted, etat, onAnimationEnd } = usePresence(open)
  if (!mounted) return null
  return (
    <ModalOuverte
      {...{ title, litteraux, subtitle, onClose, footer, placement, size, lintel, initialFocus, describedBy, question, alerte }}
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

function ModalOuverte({ title, litteraux, subtitle, onClose, children, footer, placement, size, lintel, initialFocus, describedBy, question, alerte, actif, etat, onAnimationEnd }: ModalOuverteProps) {
  const voile = useRef<HTMLDivElement>(null)
  const panneau = useRef<HTMLDivElement>(null)
  useCalque({ racine: voile, panneau, actif, onEchap: onClose, focus: () => initialFocus?.current })
  // Une fenêtre ouverte par-dessus prend la ligne de compte. Avant d'entrer dans la pile, la fenêtre la porte déjà : elle est
  // là dès la première image, le focus d'ouverture ne la voit pas arriver et rien ne glisse sous lui. Elle la garde pendant sa
  // sortie, pour que son contenu ne saute pas. Limite acceptée (coordinateur, §2 ter) : deux fenêtres empilées, celle du haut qui
  // sort porte encore sa ligne quand celle de dessous reprend la sienne, deux lignes pendant les 160 ms de la sortie.
  const recouverte = useSyncExternalStore(
    abonner,
    () => {
      const i = voile.current ? pile.indexOf(voile.current) : -1
      return i >= 0 && i < pile.length - 1
    },
    () => false,
  )
  const compte = useFenetreBasse() && !recouverte
  return createPortal(
    <div
      ref={voile}
      className="calque-voile"
      data-placement={placement}
      data-etat={etat}
      inert={!actif}
      onAnimationEnd={onAnimationEnd}
      onMouseDown={(e) => { if (e.target !== e.currentTarget) return; e.preventDefault(); onClose() }}
    >
      <PanneauCalque ref={panneau} modal compte={compte} {...{ title, litteraux, subtitle, onClose, footer, size, lintel, describedBy, question, alerte }}>
        {children}
      </PanneauCalque>
    </div>,
    racineCalques(),
  )
}

interface PanneauCalqueProps extends Pick<ModalProps, 'title' | 'litteraux' | 'subtitle' | 'onClose' | 'children' | 'footer' | 'size' | 'lintel' | 'describedBy' | 'question' | 'alerte'> {
  ref?: Ref<HTMLDivElement>
  /** Dans un calque ouvert : `role="dialog"` (`alertdialog` pour une confirmation) et `aria-modal`. Sans lui, le panneau est une illustration dans la page (atelier). */
  modal?: boolean
  /** Porte en tête la ligne de compte des notifications en attente, s'il y en a (fenêtre basse, useCompteAuPanneau). */
  compte?: boolean
}

/** Le panneau d'une fenêtre : linteau, tête, corps, pied. Modal l'enveloppe du voile et du portail. L'atelier le montre seul. */
export function PanneauCalque({ ref, title, litteraux, subtitle, onClose, children, footer, size = 'm', lintel = false, describedBy, question = false, alerte = false, modal = false, compte = false }: PanneauCalqueProps) {
  const titleId = useId()
  const subtitleId = useId()
  const decrit = [subtitle ? subtitleId : null, describedBy].filter(Boolean).join(' ') || undefined
  return (
    <div
      ref={ref}
      className="calque"
      data-taille={size}
      role={modal ? (alerte ? 'alertdialog' : 'dialog') : 'group'}
      aria-modal={modal ? true : undefined}
      aria-labelledby={titleId}
      aria-describedby={decrit}
      tabIndex={modal ? -1 : undefined}
    >
      {compte ? <CompteEnAttente /> : null}
      {lintel ? <Meander className="calque-linteau" opacity={1} /> : null}
      <div className="calque-tete">
        <div className="calque-titres">
          <h2 id={titleId} className={question ? 't-interface calque-question' : 'calque-titre t-titre-3'}>
            {frProse(title, litteraux)}
          </h2>
          {subtitle ? (
            <p id={subtitleId} className="calque-sous-titre">
              {subtitle}
            </p>
          ) : null}
        </div>
        {alerte ? null : <IconButton className="calque-fermer" label="Fermer" icon={<X />} onClick={onClose} data-fermer="" />}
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
  /**
   * Le bouton qui confirme (CD, D-arbitrage-visuel T-4). `attention` : une exécution, bouton feu. `danger` : un effacement qui
   * ne revient pas, bouton rouge. `contour` : un geste qui se défait depuis la console (retirer, désactiver, débloquer), bouton
   * contour, ni rouge ni feu. Le focus d'ouverture ne dépend pas du ton.
   */
  tone?: 'attention' | 'danger' | 'contour'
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

const rien = (): void => {}

/**
 * Confirmation d'une action réelle, en `role="alertdialog"`, sans croix (UX C8). Le bouton qui confirme est armé (DEC 9) :
 * Entrée maintenue ne le traverse pas, rien ne part pendant l'entrée du dialogue. L'action d'abord, « Annuler » ensuite, dans
 * l'ordre du DOM (RESP 5.5). Pendant `busy` (UX C6), l'action est partie : Échap et le voile ne ferment plus et « Annuler » est
 * inactif. Fermer ferait croire qu'on l'a arrêtée.
 * Pour une commande, `CommandConfirm` compose le corps, le focus et la description : une page n'écrit pas la sienne.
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
  const occupe = props.busy === true
  const variante = tone === 'attention' ? 'feu' : tone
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
      onClose={occupe ? rien : onCancel}
      alerte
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
          <Button ref={annuler} variant="contour" disabled={occupe} onClick={onCancel}>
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
  /** Élément focalisé à l'ouverture (UX C14) : pour le tiroir, le lien de la page courante. Sinon l'ordre de premierFocus, la croix en dernier. */
  initialFocus?: RefObject<HTMLElement | null>
  /** Nom de la croix : « Fermer » par défaut, « Fermer le menu » pour le tiroir de navigation (RESP 5.1). */
  closeLabel?: string
  /**
   * Fermé sans transition (MVT 10) : après un choix dans le menu, la page change dessous, le tiroir disparaît d'un coup. Lu
   * seulement fermé : la prochaine ouverture glisse.
   */
  instant?: boolean
}

/**
 * Volet latéral ou bas (tiroir, « Sections », exemples, conversations). Toujours monté, fermé en `visibility: hidden` et `inert`,
 * et aria-hidden : hors de l'arbre d'accessibilité même là où la feuille ne s'applique pas (jsdom), comme dans le navigateur.
 */
export function Volet({ side, title, open, onClose, children, hideTitle = false, initialFocus, closeLabel = 'Fermer', instant = false }: VoletProps) {
  const racine = useRef<HTMLDivElement>(null)
  const panneau = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useCalque({ racine, panneau, actif: open, onEchap: onClose, focus: () => initialFocus?.current })
  return createPortal(
    <div ref={racine} className="volet-calque" data-ouvert={open ? '' : undefined} data-instant={!open && instant ? '' : undefined} inert={!open} aria-hidden={open ? undefined : true}>
      <div className="volet-voile" onMouseDown={(e) => { e.preventDefault(); onClose() }} />
      <div ref={panneau} className="volet" data-cote={side} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="volet-tete" data-cache={hideTitle ? '' : undefined}>
          <h2 id={titleId} className={hideTitle ? 't-titre-3 sr' : 't-titre-3'}>
            {fr(title)}
          </h2>
          <IconButton className="volet-fermer" label={closeLabel} icon={<X />} onClick={onClose} data-fermer="" />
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

/** La marque d'une notification est celle de son issue (CD, décision 14) : plein patine, plein rouge, contour cendre. */
const ISSUE_NOTIFICATION: Record<ToastTone, IssueKind> = { ok: 'reussie', erreur: 'echec', info: 'neutre' }

/**
 * Notifications (CD, décision 14) : une seule pièce flottante, ancrée en haut à droite à toutes les largeurs (arbitrage P5-P1
 * §1), qui empile des lignes de journal, la plus ancienne loin du bord. Deux régions vivantes toujours présentes : le reste en
 * `role="status"`, puis les erreurs en `role="alert"`, contre le bord. Elles vivent dans `#calques` : un dialogue ouvert ne les
 * rend pas inertes.
 * Fermer une notification au clavier rend le focus à la suivante, sinon à l'élément qui l'avait avant d'entrer dans la pile
 * (UX C12).
 * Tant qu'un calque est ouvert, fenêtre modale ou volet (N1, B-decisions 14, recette de P1 §2), la pile se replie en une ligne
 * de compte en haut de la fenêtre, et le calque lui laisse sa place : rien ne recouvre la commande à confirmer, son niveau ni
 * ses boutons, ni la navigation du tiroir, quel que soit le nombre d'erreurs. Les notifications restent dans le DOM hors de la
 * vue (une erreur qui arrive est annoncée) et reviennent toutes à la fermeture, puisqu'une erreur n'est jamais évincée.
 * En fenêtre basse, une fenêtre modale porte elle-même la ligne de compte, en tête de son panneau (CD, arbitrage P5-P1 §2 ter) :
 * la pile repliée ne montre plus rien et ne réserve plus rien. Ses deux régions vivantes ne changent pas.
 */
/**
 * Tant que la pile est en haut de la fenêtre et porte une ligne, elle pose deux valeurs sur la racine (CD, arbitrage P6-2 §1).
 * - Le bas de toute la pile, passagères comprises : data-notifications-haut et --notifications-bas, en px. utilitaires.css en
 *   fait la marge de défilement : un élément qui prend le focus en défilant s'arrête sous la pile entière, jamais dessous
 *   (WCAG 2.4.11, recette du QA). Cette marge ne déplace rien à l'écran.
 * - Le bas des erreurs seules : data-notifications-erreurs et --notifications-erreurs-bas, en px. La console en fait la marge de
 *   son contenu (ossature.css). Une erreur reste jusqu'à ce qu'on la ferme : c'est elle qui ne doit rien recouvrir. Une
 *   passagère (réussite, information, 5 s) se pose sous les erreurs, par-dessus le contenu : rien ne bouge à son arrivée ni à
 *   son départ (recette de P6, groupe toast : 62 à 66 px, CLS 0,038 à 0,069 par enregistrement).
 * Les erreurs sont la région du haut de la pièce, contre le bord, les passagères viennent dessous (order, notification.css) :
 * le bas des erreurs est le bas de leur région, borné par celui de la pièce, qui défile à son plafond.
 * La pile est en haut à toutes les largeurs depuis l'arbitrage P5-P1 §1. La mesure le vérifie quand même : une pièce posée
 * ailleurs ne réserverait rien. Mesure de mise en page (top calculé, offsetTop et offsetHeight) : ni le défilement ni le
 * glissement d'entrée ne la faussent. Relue quand la pile change de taille, quand la fenêtre change, quand le nombre de lignes
 * change, et quand elle se replie ou se déplie. Repliée, la pile ne change rien : la page sous le calque ne bouge pas à son
 * ouverture ni à sa fermeture. Elle est relue au dépli.
 */
function useReserveDeDefilement(pile: RefObject<HTMLElement | null>, lignes: number, replie: boolean): void {
  const mesurer = useCallback(() => {
    const el = pile.current
    if (el?.hasAttribute('data-replie')) return
    const racine = document.documentElement
    const haut = el ? Number.parseFloat(getComputedStyle(el).top) : Number.NaN
    const enHaut = el !== null && el.querySelector('.notification:not([data-degagee]), .notifications-compte') !== null && Number.isFinite(haut) && haut < window.innerHeight / 2
    const bas = enHaut ? haut + el.offsetHeight : null
    const erreurs = enHaut ? el.querySelector<HTMLElement>('[role="alert"]') : null
    // Sans passagère, le bas des erreurs est celui de la pièce, son contour compris.
    const basDesErreurs =
      bas === null || !erreurs?.querySelector('.notification')
        ? null
        : el?.querySelector('[role="status"] .notification:not([data-degagee])')
          ? Math.min(bas, haut + el.clientTop + erreurs.offsetTop + erreurs.offsetHeight)
          : bas
    poser(racine, '--notifications-bas', 'data-notifications-haut', bas)
    poser(racine, '--notifications-erreurs-bas', 'data-notifications-erreurs', basDesErreurs)
  }, [pile])
  useLayoutEffect(() => {
    const el = pile.current
    const observateur = el && typeof ResizeObserver === 'function' ? new ResizeObserver(mesurer) : null
    if (el) observateur?.observe(el)
    window.addEventListener('resize', mesurer)
    return () => {
      observateur?.disconnect()
      window.removeEventListener('resize', mesurer)
      poser(document.documentElement, '--notifications-bas', 'data-notifications-haut', null)
      poser(document.documentElement, '--notifications-erreurs-bas', 'data-notifications-erreurs', null)
    }
  }, [pile, mesurer])
  useLayoutEffect(mesurer, [mesurer, lignes, replie])
}

/** Pose une valeur en px et son attribut sur la racine, ou retire les deux. */
function poser(racine: HTMLElement, propriete: string, attribut: string, px: number | null): void {
  if (px === null) {
    racine.style.removeProperty(propriete)
    racine.removeAttribute(attribut)
  } else {
    racine.style.setProperty(propriete, `${Math.ceil(px)}px`)
    racine.setAttribute(attribut, '')
  }
}

/** La boîte d'un élément, en px de la vue. */
interface Boite {
  haut: number
  bas: number
  gauche: number
  droite: number
}

/**
 * La place finale d'une ligne de la pile : sa boîte, moins le glissement d'entrée de la pièce (`entre`, translate de 8 px vers
 * le haut, mouvement.css), qui peut être en cours. Une passagère qui arrive est comparée là où elle s'arrêtera.
 */
function placeFinale(ligne: HTMLElement, piece: HTMLElement): Boite {
  const r = ligne.getBoundingClientRect()
  const glisse = getComputedStyle(piece).translate
  const [dx = '0', dy = '0'] = glisse && glisse !== 'none' ? glisse.split(' ') : []
  const x = Number.parseFloat(dx) || 0
  const y = Number.parseFloat(dy) || 0
  return { haut: r.top - y, bas: r.bottom - y, gauche: r.left - x, droite: r.right - x }
}

const seChevauchent = (a: Boite, b: Boite): boolean => Math.min(a.bas, b.bas) - Math.max(a.haut, b.haut) > 0 && Math.min(a.droite, b.droite) - Math.max(a.gauche, b.gauche) > 0

/**
 * Une passagère ne cache jamais le focus (CD, arbitrage P6-2 §1 point 3 et §3). La marge de défilement compte toute la pile,
 * mais en haut de la page, ou dans une boîte qui défile, un élément peut quand même prendre le focus sous une passagère, ou
 * une passagère arriver sur l'élément qui a le focus, quel que soit le moyen qui le lui a donné. La passagère quitte alors la
 * vue tout de suite, sans sortie, dans l'image même : elle est « dégagée » (data-degagee). L'état qu'elle confirme se lit sur
 * le contrôle.
 * Dégagée, elle reste dans sa région `role="status"`, réduite à un point comme sous un calque, jusqu'à sa minuterie. Retirée
 * du DOM dans l'image où elle arrive, elle ne serait jamais passée dans l'arbre d'accessibilité, et donc jamais annoncée. Sa
 * croix est inerte : on ne tombe pas sur un bouton invisible au clavier.
 * - Comparé quand le focus entre dans un élément, et quand une passagère arrive, puis une seconde fois à l'image suivante :
 *   le défilement du focus et l'entrée de la pièce sont alors faits. Chaque fois sur la place finale de la passagère.
 * - Le focus l'emporte sur la pause au survol : la pause ne suspend que la minuterie (§3, choix 1).
 * - Exclus : un focus dans la pile (la croix d'une notification, la ligne de compte), les erreurs (elles ont leur réserve et ne
 *   recouvrent rien), et la pile repliée (rien ne s'y voit).
 * Rend `degager`, à appeler à l'arrivée d'une passagère, et suit `focusin` lui-même tant qu'une passagère est là.
 */
function useFocusJamaisCache(pile: RefObject<HTMLElement | null>, passageres: boolean, replie: boolean, partir: (id: number) => void): () => void {
  const partirRef = useRef(partir)
  useEffect(() => {
    partirRef.current = partir
  })
  const images = useRef(new Set<number>())
  const comparer = useCallback(() => {
    const piece = pile.current
    const focus = document.activeElement
    if (!piece || piece.hasAttribute('data-replie') || !(focus instanceof Element) || focus === document.body || focus === document.documentElement) return
    if (piece.contains(focus)) return
    const r = focus.getBoundingClientRect()
    const cible: Boite = { haut: r.top, bas: r.bottom, gauche: r.left, droite: r.right }
    for (const ligne of piece.querySelectorAll<HTMLElement>('[role="status"] .notification:not([data-etat="sortie"], [data-degagee])')) {
      const id = Number(ligne.getAttribute('data-notification'))
      if (Number.isFinite(id) && seChevauchent(placeFinale(ligne, piece), cible)) partirRef.current(id)
    }
  }, [pile])
  const degager = useCallback(() => {
    comparer()
    const image = window.requestAnimationFrame(() => {
      images.current.delete(image)
      comparer()
    })
    images.current.add(image)
  }, [comparer])
  useEffect(() => {
    if (!passageres || replie) return
    document.addEventListener('focusin', degager)
    return () => document.removeEventListener('focusin', degager)
  }, [passageres, replie, degager])
  useEffect(() => {
    const enCours = images.current
    return () => {
      for (const image of enCours) window.cancelAnimationFrame(image)
      enCours.clear()
    }
  }, [])
  return degager
}

export function Toasts() {
  const { toasts, dismiss } = useToastList()
  const replie = useCalqueOuvert() && toasts.length > 0
  const auPanneau = useCompteAuPanneau()
  const [pause, setPause] = useState(false)
  const [partantes, setPartantes] = useState<Toast[]>([])
  const [vues, setVues] = useState(toasts)
  if (vues !== toasts) {
    const parties = vues.filter((t) => !toasts.some((n) => n.id === t.id))
    setVues(toasts)
    if (parties.length) setPartantes((p) => [...p, ...parties])
  }
  /** Les passagères dégagées du focus : hors de la vue d'un coup, sans sortie (§3, choix 2). La minuterie et la croix gardent la leur. */
  const [degagees, setDegagees] = useState<ReadonlySet<number>>(() => new Set())
  useEffect(() => {
    setDegagees((s) => {
      const gardees = [...s].filter((id) => toasts.some((t) => t.id === id) || partantes.some((t) => t.id === id))
      return gardees.length === s.size ? s : new Set(gardees)
    })
  }, [toasts, partantes])
  const oublier = useCallback((id: number) => setPartantes((p) => p.filter((t) => t.id !== id)), [])
  const pileRef = useRef<HTMLDivElement>(null)
  useReserveDeDefilement(pileRef, partantes.length + toasts.length, replie)
  const passageres = toasts.filter((t) => t.tone !== 'erreur').map((t) => t.id)
  const degager = useFocusJamaisCache(pileRef, passageres.length > 0, replie, (id) => setDegagees((s) => (s.has(id) ? s : new Set(s).add(id))))
  // Une passagère arrive : comparée à l'élément qui a déjà le focus (§3, choix 3).
  const cleDesPassageres = passageres.join(' ')
  useLayoutEffect(() => {
    if (cleDesPassageres) degager()
  }, [cleDesPassageres, degager])
  const avant = useRef<HTMLElement | null>(null)
  /** Ferme une notification. Si le focus était dans la pile, il passe à la suivante (dans l'ordre du DOM), sinon à celle d'avant, sinon là où il était avant d'y entrer. */
  const fermer = (id: number): void => {
    const racine = pileRef.current
    if (racine && document.activeElement instanceof Node && racine.contains(document.activeElement)) {
      const croix = [...racine.querySelectorAll<HTMLElement>('.notification:not([data-etat="sortie"]) [data-fermer-notification]')]
      const i = croix.findIndex((b) => b.closest('[data-notification]')?.getAttribute('data-notification') === String(id))
      const suivante = i < 0 ? undefined : (croix[i + 1] ?? croix[i - 1])
      const retour = suivante ?? (avant.current?.isConnected ? avant.current : null)
      retour?.focus({ preventScroll: true })
    }
    dismiss(id)
  }
  const toutes = [...toasts.map((t) => ({ t, open: true })), ...partantes.map((t) => ({ t, open: false }))].sort((a, b) => a.t.id - b.t.id)
  const rendre = (erreurs: boolean) =>
    toutes
      .filter(({ t }) => (t.tone === 'erreur') === erreurs)
      .map(({ t, open }) => <Notification key={t.id} toast={t} open={open} pause={pause} degagee={degagees.has(t.id)} onClose={() => fermer(t.id)} onParti={() => oublier(t.id)} />)

  return createPortal(
    <div
      ref={pileRef}
      className="notifications"
      data-notifications=""
      data-replie={replie ? '' : undefined}
      onPointerEnter={() => setPause(true)}
      onPointerLeave={() => setPause(false)}
      onFocus={(e) => {
        setPause(true)
        const dehors = e.relatedTarget instanceof HTMLElement && !e.currentTarget.contains(e.relatedTarget)
        if (dehors) avant.current = e.relatedTarget as HTMLElement
      }}
      onBlur={(e) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setPause(false)
      }}
    >
      {replie && !auPanneau ? <CompteEnAttente /> : null}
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

/**
 * « 3 erreurs en attente », « 2 erreurs et 1 notification en attente », « 1 notification en attente ». Les autres se nomment :
 * « et 2 autres » se lisait « 4 erreurs » (CD, revue de F4).
 */
export function texteDuCompte(erreurs: number, autres: number): string {
  const s = (n: number): string => (n > 1 ? 's' : '')
  if (erreurs > 0 && autres > 0) return `${erreurs} erreur${s(erreurs)} et ${autres} notification${s(autres)} en attente`
  if (erreurs > 0) return `${erreurs} erreur${s(erreurs)} en attente`
  return `${autres} notification${s(autres)} en attente`
}

/** La ligne de compte des notifications en attente, lue dans la liste : dans la pile repliée, ou en tête d'un panneau. Rien sans notification. */
function CompteEnAttente() {
  const { toasts } = useToastList()
  const erreurs = toasts.filter((t) => t.tone === 'erreur').length
  return toasts.length > 0 ? <CompteDesNotifications erreurs={erreurs} autres={toasts.length - erreurs} /> : null
}

/** La ligne de compte qui tient la place de la pile pendant qu'un calque est ouvert. Exportée pour l'atelier. */
export function CompteDesNotifications({ erreurs, autres }: { erreurs: number; autres: number }) {
  return (
    <p className="notifications-compte">
      <MarqueIssue kind={erreurs > 0 ? 'echec' : 'neutre'} />
      <span className="notifications-compte-texte">{texteDuCompte(erreurs, autres)}</span>
    </p>
  )
}

/**
 * Une notification : une ligne de --rangee, la marque de son issue dans la marge, le titre en 500, puis l'objet en --t-donnee,
 * coupé par une ellipse, et la croix. Le corps d'un succès ou d'une information est son objet, un littéral (hôte, fichier,
 * réglage). Celui d'une erreur l'explique : une seconde ligne en --texte-2 (CD, décision 14).
 * Exportée pour l'atelier, qui la montre hors de la pile (`pause`, aucune minuterie).
 */
export function Notification({
  toast,
  open,
  pause,
  degagee = false,
  onClose,
  onParti,
}: {
  toast: Toast
  open: boolean
  pause: boolean
  /** Hors de la vue parce qu'elle recouvrait le focus (useFocusJamaisCache) : encore lue, plus vue. */
  degagee?: boolean
  onClose(): void
  onParti(): void
}) {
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
  const erreur = toast.tone === 'erreur'
  return (
    <div className="notification" data-notification={toast.id} data-etat={etat} data-degagee={degagee ? '' : undefined} inert={!open} onAnimationEnd={onAnimationEnd}>
      <MarqueIssue kind={ISSUE_NOTIFICATION[toast.tone]} />
      <p className="notification-texte">
        <span className="notification-mot">{fr(toast.title)}</span>
        {toast.body && !erreur ? (
          <>
            {' '}
            <span className="notification-objet">{toast.body}</span>
          </>
        ) : null}
      </p>
      <IconButton label="Fermer la notification" icon={<X />} size="s" onClick={onClose} data-fermer-notification="" inert={degagee || undefined} />
      {toast.body && erreur ? <p className="notification-corps">{toast.body}</p> : null}
    </div>
  )
}
