/**
 * Confirmation d'une commande (UX C4, CD partie 3 F4-3), la même pour le terminal (P3) et le Cerveau (P4). Une page ne compose
 * pas la sienne : l'ordre, le focus et ce qui est lu à l'ouverture viennent d'ici.
 *
 * Dans l'ordre (ARB 3.3 point 6, CD C-revue-F4 partie 2, B-decisions 15 bis) : la question, puis la tête (la commande en
 * --t-commande et la ligne du niveau), « Proposée par le modèle. », ce qui rend la commande sensible (« Écrit dans »,
 * « Contacte »), la case si le niveau l'exige, puis le reste (explication du modèle, dossier, détail par commande, notes de la
 * politique), enfin « Exécuter » et « Annuler ». Aucun sous-titre entre la question et la commande (UX C5), aucune croix,
 * role alertdialog (UX C8).
 *
 * À l'écran à l'ouverture, à toute taille (B-decisions 15) : la commande, la ligne du niveau et l'élément qui a le focus.
 * La tête reste collée en haut de la zone qui défile, la commande y tient au plus 28 % de la hauteur de la fenêtre (18 % quand
 * il faut aussi voir « Écrit dans » ou « Contacte », deux lignes au moins) et défile dans sa boîte au-delà, où le clavier peut
 * entrer pour la lire entière. Pour une commande sensible, avant que le focus se pose sur la case : « Écrit dans » et
 * « Contacte » juste sous la tête, jamais dessous, et la case à l'écran avec l'air de son anneau. Si les chemins écrits ne
 * tiennent pas avec la case, leur liste se replie sur ceux qui tiennent entiers et défile dans sa boîte, et le titre dit leur
 * nombre exact (« Écrit dans 6 chemins », B-decisions 20).
 *
 * Focus à l'ouverture (ARB U7) : « Exécuter » pour une lecture tapée par toi et seulement elle, « Annuler » pour une lecture
 * proposée par le modèle, la case pour une commande sensible, d'où qu'elle vienne.
 * Lu à l'ouverture (UX C3, B-decisions 20) : la question, puis la commande, la ligne du niveau, et ce que la commande écrit et
 * qui elle contacte, chaque chemin en entier, par une copie en texte brut que seule la description lit (faitsLus). Pas la case :
 * son libellé et son aide sont lus quand elle prend le focus, une seule fois (QA, recette F3 §6).
 */
import { Play } from 'lucide-react'
import { Fragment, useEffect, useId, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react'
import type { Preview, RiskLevel, Verdict } from '@shared/types.ts'
import { frRaison } from '@/lib/litteraux.ts'
import { niveauDuRisque } from '@/lib/tons.ts'
import { Ps } from './Code.tsx'
import { Checkbox } from './Field.tsx'
import { Button } from './Button.tsx'
import { ConfirmDialog, PanneauCalque } from './Overlay.tsx'
import { Level } from './Status.tsx'

/** Un niveau qui se confirme. Un refus (denied) n'a rien à confirmer : il n'arrive jamais ici. */
export type NiveauAConfirmer = Exclude<RiskLevel, 'denied'>

/** Une prévisualisation que le serveur laisse exécuter : lecture ou sensible. */
export type PreviewAConfirmer = Omit<Preview, 'verdict'> & { verdict: Verdict & { level: NiveauAConfirmer } }

/** Vrai si la prévisualisation se confirme. Faux pour un refus, qui se montre par son issue, sans dialogue. */
export function aConfirmer(preview: Preview): preview is PreviewAConfirmer {
  return preview.verdict.level !== 'denied'
}

/** La phrase qui suit le mot du niveau. Elle ne le répète pas : « Lecture », puis « Elle lit sans rien modifier. » */
export const PHRASE_DU_NIVEAU: Record<NiveauAConfirmer, string> = {
  read: 'Elle lit sans rien modifier.',
  sensitive: 'Elle écrit, contacte le réseau ou agit sur le système.',
}

/**
 * Une commande de ta liste personnelle prend le niveau que tu lui donnes, et la politique ne contrôle pas ses arguments
 * (raison `custom`, server/engine/policy.ts). Classée en lecture, « Elle lit sans rien modifier. » serait faux (relecture D §4.1,
 * B-decisions 43). Seule, la phrase dit ce que disait la note, qui disparaît. Dans une chaîne, la note reste : elle nomme la commande.
 */
export const PHRASE_LECTURE_PERSONNELLE = 'Tu l’as classée en lecture. Ses arguments ne sont pas contrôlés.'

const personnelles = (verdict: Pick<Verdict, 'reasons'>): number => verdict.reasons.filter((r) => r.code === 'custom').length

/** La phrase du niveau pour ce verdict : celle du niveau, sauf pour une lecture qui vient de ta liste personnelle. */
export function phraseDuNiveau(verdict: Pick<Verdict, 'reasons' | 'commands'> & { level: NiveauAConfirmer }): string {
  const n = personnelles(verdict)
  if (verdict.level !== 'read' || n === 0) return PHRASE_DU_NIVEAU[verdict.level]
  if (verdict.commands.length <= 1) return PHRASE_LECTURE_PERSONNELLE
  return n === 1 ? 'Elle contient une commande que tu as classée en lecture.' : 'Elle contient des commandes que tu as classées en lecture.'
}

/** Les notes de la politique à montrer sous le détail. La note `custom` d'une lecture seule est déjà dite par la phrase du niveau. */
export function notesDuVerdict(verdict: Pick<Verdict, 'reasons' | 'commands' | 'level'>): Verdict['reasons'] {
  const ditParLaPhrase = verdict.level === 'read' && verdict.commands.length <= 1
  return verdict.reasons.filter((r) => r.severity === 'info' && !(ditParLaPhrase && r.code === 'custom'))
}

export const CASE_SENSIBLE = 'J’ai lu la commande et je confirme qu’elle peut modifier ma machine ou contacter le réseau.'
/** Pourquoi « Exécuter » est éteint (UX C7). Toujours sur la case. */
export const AIDE_CASE = '« Exécuter » reste éteint tant que la case est vide.'
/** La note d'une proposition du modèle (CD, C-revue-F4 partie 2 point 2). */
export const PROPOSEE_PAR_LE_MODELE = 'Proposée par le modèle.'

/** Qui propose la commande : toi dans le terminal, ou le modèle dans le Cerveau. */
export type OrigineCommande = 'toi' | 'modele'

export interface CommandConfirmProps {
  preview: PreviewAConfirmer
  origine: OrigineCommande
  /** Ce que le modèle dit de sa proposition. Sous la case, avec les autres détails (CD, C-revue-F4 partie 2 point 1). */
  explication?: string
  /** L'exécution est partie : l'indicateur à la place de l'icône, Échap, le voile et « Annuler » ne ferment plus (UX C6). */
  busy?: boolean
  open?: boolean
  /** acquitte : la case est cochée. Le serveur l'exige pour une commande sensible. */
  onConfirm(acquitte: boolean): void
  onCancel(): void
}

const alias = (c: { name: string; resolved: string | null }): boolean => c.resolved !== null && c.resolved.toLowerCase() !== c.name.toLowerCase()

/**
 * Le détail par commande apprend quelque chose quand un alias se résout en un autre nom (c'est ce qui s'exécute vraiment) ou
 * quand les niveaux diffèrent dans la chaîne. Il disparaît pour une chaîne sans alias dont toutes les commandes ont le même
 * niveau : il répéterait la ligne du niveau (B-decisions 15 bis).
 */
export function detailUtile(verdict: Pick<Verdict, 'commands'>): boolean {
  const niveaux = new Set(verdict.commands.map((c) => c.level))
  return verdict.commands.some(alias) || niveaux.size > 1
}

export function CommandConfirm({ preview, origine, explication, busy = false, open = true, onConfirm, onCancel }: CommandConfirmProps) {
  const sensible = preview.verdict.level === 'sensitive'
  const [acquitte, setAcquitte] = useState(false)
  // La case repart vide à chaque ouverture et pour chaque commande.
  const [vue, setVue] = useState({ open, command: preview.command })
  if (vue.open !== open || vue.command !== preview.command) {
    setVue({ open, command: preview.command })
    if (open) setAcquitte(false)
  }
  const idCommande = useId()
  const idNiveau = useId()
  const idFaits = useId()
  return (
    <ConfirmDialog
      open={open}
      title={QUESTION}
      confirmLabel="Exécuter"
      confirmIcon={<Play aria-hidden="true" />}
      busy={busy}
      confirmDisabled={sensible && !acquitte}
      initialFocus={sensible ? 'field' : origine === 'toi' ? 'confirm' : 'cancel'}
      placement="bas"
      size="l"
      lintel
      describedBy={decrit(preview, idCommande, idNiveau, idFaits)}
      onConfirm={() => onConfirm(acquitte)}
      onCancel={onCancel}
    >
      <Corps {...{ preview, origine, explication, acquitte, idCommande, idNiveau, idFaits }} onAcquitte={setAcquitte} />
    </ConfirmDialog>
  )
}

const QUESTION = 'Exécuter cette commande ?'

/** Ce qu'il faut lire avant de cocher (B-decisions 15 bis et 20) : « Écrit dans » et « Contacte ». */
const aDesFaits = (verdict: Verdict): boolean => verdict.writes.length > 0 || verdict.network.length > 0

/**
 * « Écrit dans » et « Contacte » en texte brut, pour la description du dialogue (B-decisions 20, seconde recette de P3) : le titre
 * tel qu'il est écrit, puis chaque chemin, puis les hôtes. Quand la liste des chemins se replie, elle devient une région nommée,
 * et le nom d'une région remplace son contenu dans une description : le lecteur d'écran n'entendait aucun chemin. Le texte brut
 * est dans un élément caché (hidden), que la description lit parce qu'elle le désigne, et que la lecture de la page ne lit pas :
 * les chemins sont lus une fois, entiers, à toute taille, dans l'ordre commande, niveau, « Écrit dans », « Contacte ».
 */
export function faitsLus(verdict: Pick<Verdict, 'writes' | 'network'>): string {
  const parties: string[] = []
  if (verdict.writes.length > 0) parties.push(verdict.writes.length > 1 ? `Écrit dans ${verdict.writes.length} chemins` : 'Écrit dans', ...verdict.writes)
  if (verdict.network.length > 0) parties.push('Contacte', verdict.network.join(', '))
  return parties.join(' ')
}

/** La description du dialogue : la commande, la ligne du niveau, puis « Écrit dans » et « Contacte » s'il y en a. */
function decrit(preview: PreviewAConfirmer, idCommande: string, idNiveau: string, idFaits: string): string {
  return aDesFaits(preview.verdict) ? `${idCommande} ${idNiveau} ${idFaits}` : `${idCommande} ${idNiveau}`
}

/**
 * La même confirmation, posée dans la page sans calque ni action : pour l'atelier, qui la montre à côté des autres panneaux.
 * Le corps est celui de CommandConfirm, au caractère près.
 */
export function ApercuCommandConfirm({ preview, origine, explication }: Pick<CommandConfirmProps, 'preview' | 'origine' | 'explication'>) {
  const [acquitte, setAcquitte] = useState(false)
  const idCommande = useId()
  const idNiveau = useId()
  const idFaits = useId()
  return (
    <PanneauCalque
      title={QUESTION}
      onClose={() => undefined}
      question
      alerte
      lintel
      size="l"
      describedBy={decrit(preview, idCommande, idNiveau, idFaits)}
      footer={
        <>
          <Button variant="feu" icon={<Play aria-hidden="true" />} disabled={preview.verdict.level === 'sensitive' && !acquitte}>
            Exécuter
          </Button>
          <Button>Annuler</Button>
        </>
      }
    >
      <div className="calque-pile">
        <Corps {...{ preview, origine, explication, acquitte, idCommande, idNiveau, idFaits }} onAcquitte={setAcquitte} />
      </div>
    </PanneauCalque>
  )
}

interface CorpsProps extends Pick<CommandConfirmProps, 'preview' | 'origine' | 'explication'> {
  acquitte: boolean
  onAcquitte(acquitte: boolean): void
  idCommande: string
  idNiveau: string
  idFaits: string
}

/** Le premier ancêtre qui défile vraiment. Le corps du dialogue, ou le panneau entier sous 30 rem de haut. */
function zoneQuiDefile(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p
  }
  return null
}

/** Sous la case : son anneau de focus (2 px, décalé de 2 px) et un peu d'air (recette P3, 1.3). */
const AIR_SOUS_LA_CASE = 8

/**
 * Sous le bouton qui prendra le focus (« Exécuter » pour une lecture tapée, « Annuler » pour une lecture proposée) : le même air
 * que sous la case (seconde recette de P3). Le dialogue pose le focus après cet effet, et focus() ne fait défiler que le
 * nécessaire, au ras du bord : à 320 × 256, l'anneau d'« Exécuter » sortait par le bas. La zone défile d'abord de quoi laisser
 * l'anneau et l'air à l'écran, le focus ne la fait plus bouger. La tête reste collée en haut.
 */
function airSousLeBouton(bouton: HTMLElement | null): void {
  if (!bouton) return
  const zone = zoneQuiDefile(bouton)
  if (!zone) return
  const basDeLaZone = zone.getBoundingClientRect().bottom - Number.parseFloat(getComputedStyle(zone).borderBottomWidth)
  const exces = bouton.getBoundingClientRect().bottom + AIR_SOUS_LA_CASE - basDeLaZone
  if (exces > 0) zone.scrollTop += exces
}

interface Placement {
  rangee: HTMLElement | null
  tete: HTMLElement | null
  /** Le premier bloc de faits : « Écrit dans », « Contacte ». */
  faits: HTMLElement | null
  /** La liste des chemins écrits, qui peut se replier. */
  chemins: HTMLElement | null
}

/**
 * Avant que le focus se pose sur la case (l'effet du dialogue passe après celui-ci), place le corps (B-decisions 15 bis et 20).
 * 1. Si les faits, de leur titre à la case et l'air de son anneau, ne tiennent pas sous la tête collée, la liste des chemins se
 *    replie sur les chemins qui tiennent entiers (un au moins) et défile dans sa boîte. Son titre en dit le nombre exact.
 * 2. La zone défile pour que la case soit à l'écran avec son air, sans faire passer le titre des faits sous la tête. Puis, si la
 *    place le permet, jusqu'au bas de la rangée (l'aide sous la case). Le focus, posé ensuite, ne fait plus défiler.
 */
function placer({ rangee, tete, faits, chemins }: Placement): void {
  if (!rangee || !tete) return
  chemins?.style.removeProperty('--chemins-max')
  const zone = zoneQuiDefile(rangee)
  if (!zone) return
  const z = zone.getBoundingClientRect()
  // La tête colle au bord de la boîte de contenu de la zone : bordure et remplissage du haut compris.
  const style = getComputedStyle(zone)
  const sousLaTete = z.top + Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.paddingTop) + tete.offsetHeight
  const basDeLaZone = z.bottom - Number.parseFloat(style.borderBottomWidth)
  const laCase = (): DOMRect => (rangee.querySelector('input') ?? rangee).getBoundingClientRect()
  const titreDesFaits = (): number => (faits ?? rangee).getBoundingClientRect().top
  const exces = laCase().bottom + AIR_SOUS_LA_CASE - titreDesFaits() - (basDeLaZone - sousLaTete)
  if (chemins && exces > 0) {
    const liste = chemins.getBoundingClientRect()
    const bordures = liste.height - chemins.clientHeight
    const bas = [...chemins.children].map((l) => l.getBoundingClientRect().bottom - liste.top)
    const tiennent = bas.filter((b) => b <= liste.height - bordures - exces)
    const garde = tiennent.length > 0 ? Math.max(...tiennent) : (bas[0] ?? 0)
    chemins.style.setProperty('--chemins-max', `${Math.ceil(garde + bordures)}px`)
  }
  const plafond = titreDesFaits() - sousLaTete
  const pourLaCase = laCase().bottom + AIR_SOUS_LA_CASE - basDeLaZone
  const pourLaRangee = rangee.getBoundingClientRect().bottom - basDeLaZone
  const d = Math.max(Math.min(pourLaRangee, plafond), pourLaCase)
  if (d > 0) zone.scrollTop += d
}

/**
 * Vrai quand la commande dépasse sa boîte (28 % de la hauteur de la fenêtre) : la boîte devient alors un arrêt du clavier,
 * pour la faire défiler et lire la commande entière avant de cocher. Une boîte qui ne déborde pas n'ajoute aucun arrêt.
 */
function useDeborde(boite: RefObject<HTMLElement | null>): boolean {
  const [deborde, setDeborde] = useState(false)
  useEffect(() => {
    const el = boite.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const mesurer = (): void => setDeborde(el.scrollHeight > el.clientHeight + 1)
    const ro = new ResizeObserver(mesurer)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    mesurer()
    return () => ro.disconnect()
  }, [boite])
  return deborde
}

function Corps({ preview, origine, explication, acquitte, onAcquitte, idCommande, idNiveau, idFaits }: CorpsProps) {
  const { command, cwd, verdict } = preview
  const sensible = verdict.level === 'sensitive'
  const avis = verdict.reasons.filter((r) => r.severity === 'warn')
  const notes = notesDuVerdict(verdict)
  const detail = detailUtile(verdict)
  const tete = useRef<HTMLDivElement>(null)
  const rangee = useRef<HTMLDivElement>(null)
  const faits = useRef<HTMLDListElement>(null)
  const boite = useRef<HTMLDivElement>(null)
  const chemins = useRef<HTMLDivElement>(null)
  const deborde = useDeborde(boite)
  const cheminsDebordent = useDeborde(chemins)
  useEffect(() => {
    if (sensible) placer({ rangee: rangee.current, tete: tete.current, faits: faits.current, chemins: chemins.current })
    else {
      // Le bouton qui prendra le focus : « Exécuter » pour une lecture tapée par toi, « Annuler » pour celle du modèle (U7).
      const boutons = [...(tete.current?.closest('[role="alertdialog"]')?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
      airSousLeBouton(boutons.find((b) => b.textContent?.trim() === (origine === 'toi' ? 'Exécuter' : 'Annuler')) ?? null)
    }
  }, [sensible, command, origine])
  return (
    <div className="confirmation-corps">
      <div ref={tete} className="confirmation-tete" data-faits={aDesFaits(verdict) ? '' : undefined}>
        <div
          ref={boite}
          className="confirmation-commande"
          {...(deborde ? { tabIndex: 0, role: 'region', 'aria-label': 'Commande entière', 'data-deborde': '' } : {})}
        >
          <Ps as="commande" id={idCommande} code={command} />
        </div>
        <div id={idNiveau} className="confirmation-niveau">
          <Level level={verdict.level} />
          <p className="confirmation-phrase">{phraseDuNiveau(verdict)}</p>
          {avis.map((r) => (
            <p key={r.code + r.message} className="confirmation-phrase">
              {frRaison(r)}
            </p>
          ))}
        </div>
      </div>
      {origine === 'modele' ? <p className="phrase-note">{PROPOSEE_PAR_LE_MODELE}</p> : null}
      {aDesFaits(verdict) ? (
        <Faits ref={faits}>
          {verdict.writes.length > 0 ? (
            <Fait
              label={
                verdict.writes.length > 1 ? (
                  <>
                    Écrit dans <span className="confirmation-compte">{verdict.writes.length} chemins</span>
                  </>
                ) : (
                  'Écrit dans'
                )
              }
            >
              <div
                ref={chemins}
                className="confirmation-chemins"
                {...(cheminsDebordent ? { tabIndex: 0, role: 'region', 'aria-label': `Les ${verdict.writes.length} chemins écrits`, 'data-deborde': '' } : {})}
              >
                {/* Une espace entre deux chemins : la grille l'ignore, la description du dialogue les sépare. */}
                {verdict.writes.map((chemin) => (
                  <Fragment key={chemin}>
                    <span className="confirmation-ligne">{chemin}</span>{' '}
                  </Fragment>
                ))}
              </div>
            </Fait>
          ) : null}
          {verdict.network.length > 0 ? <Fait label="Contacte">{verdict.network.join(', ')}</Fait> : null}
        </Faits>
      ) : null}
      {aDesFaits(verdict) ? (
        <span id={idFaits} hidden>
          {faitsLus(verdict)}
        </span>
      ) : null}
      {sensible ? (
        <div ref={rangee} className="confirmation-acquit">
          <Checkbox label={CASE_SENSIBLE} description={AIDE_CASE} checked={acquitte} onChange={onAcquitte} />
        </div>
      ) : null}
      {explication ? <p className="phrase-note">{explication}</p> : null}
      {cwd || detail ? (
        <Faits>
          {cwd ? <Fait label="Dossier">{cwd}</Fait> : null}
          {detail ? (
            <Fait label="Commandes">
              {verdict.commands.map((c, i) => {
                const niveau = niveauDuRisque(c.level)
                return (
                  <span key={`${c.name}-${i}`} className="confirmation-ligne">
                    {alias(c) ? `${c.name} → ${c.resolved}` : c.name}
                    {niveau ? <Level level={niveau} /> : null}
                  </span>
                )
              })}
            </Fait>
          ) : null}
        </Faits>
      ) : null}
      {notes.map((r) => (
        <p key={r.code + r.message} className="phrase-note">
          {frRaison(r)}
        </p>
      ))}
    </div>
  )
}

/** Faits de la confirmation : sur une ligne chacun à partir de 28 rem de corps, libellé dessus en dessous (CD, partie 2 point 4). */
function Faits({ ref, id, children }: { ref?: Ref<HTMLDListElement>; id?: string; children: ReactNode }) {
  return (
    <dl ref={ref} id={id} className="confirmation-faits">
      {children}
    </dl>
  )
}

function Fait({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="confirmation-fait">
      <dt>{label}</dt>
      <dd className="t-donnee">{children}</dd>
    </div>
  )
}
