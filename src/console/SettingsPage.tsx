/**
 * Réglages (P6 : ARB 3.4 et 1.1 ligne 11, U1, critère 16, UX 4.8, DEC 6, RESP 5.3 et 5.4 ligne 3, MVT 5, C-arbitrage-P6).
 * Moteur d'exécution, cerveau, dossiers autorisés, liste blanche, serveur local, accès depuis le téléphone.
 *
 * Sur un téléphone appairé, ce qui élargirait la politique se règle sur le PC (PC_ONLY_SETTINGS, shared/types.ts) : les
 * protections du moteur, les dossiers autorisés, la liste blanche, les adresses d'Ollama et de SearXNG. Leurs contrôles y sont
 * désactivés, avec la note « Se règle sur le PC ». Le serveur refuse de toute façon ces changements venus du téléphone.
 *
 * Frictions alignées sur le risque (DEC 6, UX 4.8) : désactiver le mode contraint ou la confirmation des lectures, retirer un
 * dossier autorisé, débloquer une commande ouvrent une confirmation, qui dit ce qu'on perd. Débloquer garde la saisie du nom.
 * Réactiver une protection, reverrouiller une commande, retirer une commande de ta liste : tout de suite.
 * Ce qui touche à la sécurité s'affiche tel que le serveur l'a enregistré : le pouce d'une bascule bouge à la réponse (MVT 5).
 * Le modèle, l'adresse et les délais s'affichent tout de suite et reviennent en arrière si le serveur refuse. Un délai part
 * au relâchement de la glissière, ou 400 ms après la dernière flèche : un seul enregistrement, un seul toast.
 *
 * Liste blanche (ARB 1.1 ligne 11) : groupes par catégorie repliables, lignes mémorisées, aucune boîte à défilement. Sa barre de
 * filtres et l'en-tête des colonnes collent à la page tant qu'ils tiennent dans le budget du Responsive (20 % de la hauteur).
 * Un seul tableau aux rôles écrits, que reglages.css empile sous 44 rem de page (RESP 5.4).
 */
import { ArrowRight, ChevronRight, Lock, LockOpen, Plus, Trash2, X } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import type { CatalogItem, CatalogLevel, ModelInfo, PlatformStatus, Settings } from '@shared/types.ts'
import type { SettingsPatch } from '@shared/schemas.ts'
import { Button, ButtonLink } from '@/components/Button.tsx'
import { Field, Input, Range, SearchField, Select, Switch } from '@/components/Field.tsx'
import { Empty, ErrorBlock, Loading, Message } from '@/components/Message.tsx'
import { ConfirmDialog } from '@/components/Overlay.tsx'
import { Band, DataList, Fact } from '@/components/Register.tsx'
import { Level } from '@/components/Status.tsx'
import { Segmented } from '@/components/Tabs.tsx'
import { PageHead } from '@/components/Text.tsx'
import { fr, num, plural } from '@/lib/format.ts'
import { gesteVu } from '@/lib/geste.ts'
import { frProse } from '@/lib/litteraux.ts'
import { enLocal, sansSchema } from '@/lib/reseau.ts'
import { href, type PartieDesReglages } from '@/lib/router.ts'
import { pxParRem, SEUIL_HAUTEUR_REM } from '@/lib/seuils.ts'
import { api, errorMessage } from '@/services/api.ts'
import { useConnection, useLoad, useStatus, useToast, type ToastTone } from '@/services/stores.tsx'
import { ATTRIBUTS_DE_L_HABILLAGE, hauteurDeLHabillage } from './habillage.ts'
import { TelephoneDistant, TelephoneDuPc } from './telephone.tsx'
import '@/styles/console/reglages.css'

type Bascule = 'constrainedLanguage' | 'confirmRead'
type FiltreNiveau = CatalogLevel | 'all'
type Partie = 'cerveau' | 'recherche' | 'moteur' | 'dossiers' | 'blanche' | 'serveur' | 'telephone'

const PARTIES: readonly { id: Partie; label: string }[] = [
  { id: 'moteur', label: 'Moteur' },
  { id: 'cerveau', label: 'Cerveau' },
  { id: 'recherche', label: 'Recherche web' },
  { id: 'dossiers', label: 'Dossiers' },
  { id: 'blanche', label: 'Liste blanche' },
  { id: 'serveur', label: 'Serveur' },
  { id: 'telephone', label: 'Téléphone' },
]
const NIVEAUX: readonly { level: CatalogLevel; label: string; effet: string }[] = [
  { level: 'read', label: 'Lecture', effet: 'Confirmation simple.' },
  { level: 'sensitive', label: 'Sensible', effet: 'Confirmation renforcée.' },
  { level: 'destructive', label: 'Destructrice', effet: 'Refusée tant que tu ne la débloques pas.' },
  { level: 'forbidden', label: 'Interdite', effet: 'Jamais exécutable depuis Prométhée.' },
]
const EFFET = Object.fromEntries(NIVEAUX.map((n) => [n.level, n.effet])) as Record<CatalogLevel, string>
/** Une lecture quand la confirmation des lectures est décochée : tapée, elle part sans dialogue (Terminal), proposée, elle attend
 * toujours ton accord (server/engine/engine.ts). La colonne le dit sur la page même où l'on décoche (relecture D §4.1). */
const EFFET_LECTURE_AUSSITOT = 'Sans dialogue si tu la tapes. Avec ton accord si le modèle la propose.'
const effetDuNiveau = (level: CatalogLevel, lectureAussitot: boolean): string => (level === 'read' && lectureAussitot ? EFFET_LECTURE_AUSSITOT : EFFET[level])

/** Ce que coûte la désactivation d'une protection, dit avant (UX 4.8). Les toasts gardent les mots des parcours e2e. */
const DESACTIVER: Record<Bascule, { titre: string; perte: string; fait: string }> = {
  constrainedLanguage: {
    titre: 'Désactiver le mode contraint ?',
    perte: 'PowerShell ne bloquera plus lui-même les appels .NET pendant l’exécution. La liste blanche reste appliquée.',
    fait: 'Mode contraint désactivé',
  },
  confirmRead: {
    titre: 'Ne plus confirmer les lectures ?',
    perte: 'Une commande de lecture tapée dans le terminal partira sans dialogue. Les commandes proposées par le modèle demandent toujours ton accord.',
    fait: 'Lectures du terminal sans confirmation',
  },
}
const ACTIVER: Record<Bascule, string> = { constrainedLanguage: 'Mode contraint activé', confirmRead: 'Confirmation des lectures activée' }

interface Enregistrement {
  toutDeSuite?: boolean
  ton?: Extract<ToastTone, 'ok' | 'info'>
  /** Le message du serveur quand il refuse, pour le champ qui l'a envoyé. */
  surRefus?(message: string): void
}
const TOUT_DE_SUITE: Enregistrement = { toutDeSuite: true }
/**
 * Un changement qui élargit ce que Prométhée peut exécuter ou écrire : sa notification prend le ton neutre, pas le vert d'une
 * réussite (C-arbitrage-P6 §3). Désactiver le mode contraint ou la confirmation des lectures, débloquer une commande, ajouter
 * un dossier autorisé, ajouter une commande à ta liste. Le reste, protections rendues comprises, garde le vert.
 */
const RELACHE: Enregistrement = { ton: 'info' }
/** La catégorie des commandes que tu ajoutes (server/status.ts) : son groupe vient en premier, ouvert. */
const TA_LISTE = 'liste personnelle'
/** La phrase d'en-tête, la même pendant la lecture, en cas d'erreur et une fois les réglages lus. */
const PHRASE = fr('Les réglages sont enregistrés sur cette machine, et chaque changement est écrit au journal.')

const cle = (name: string): string => name.replace(/\.exe$/, '')
const capitale = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * Barres collantes dans le budget du Responsive (RESP 5.3, mesure 10) : rien ne colle sous 30 rem de haut, et l'habillage (la
 * barre haute et la réserve des erreurs, hauteurDeLHabillage, habillage.ts), la barre de filtres et l'en-tête des colonnes font
 * 20 % de la hauteur de la fenêtre au plus. Les passagères n'y sont pas : elles passent par-dessus (CD, arbitrage P6-2 §1).
 * Relu quand les erreurs arrivent, changent de taille ou partent : Toasts pose alors data-notifications-erreurs et
 * --notifications-erreurs-bas sur la racine (Overlay.tsx).
 * L'en-tête ne compte que s'il est affiché (il est caché à la vue sous 28 rem de page).
 * Rend la hauteur de la barre de filtres : l'en-tête se pose dessous, les lignes s'en servent comme marge de défilement.
 */
const PART_COLLANTE = 0.2
function useCollante(el: HTMLElement | null, entete: HTMLElement | null): { collante: boolean; hauteur: number } {
  const [etat, setEtat] = useState({ collante: false, hauteur: 0 })
  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return
    const mesurer = (): void => {
      const haut = window.innerHeight
      const habillage = hauteurDeLHabillage()
      const hauteur = Math.ceil(el.getBoundingClientRect().height)
      const tete = entete?.getBoundingClientRect().height ?? 0
      const colonnes = tete > 1 ? Math.ceil(tete) : 0
      const collante = haut >= SEUIL_HAUTEUR_REM * pxParRem() && habillage + hauteur + colonnes <= haut * PART_COLLANTE
      setEtat((e) => (e.collante === collante && e.hauteur === hauteur ? e : { collante, hauteur }))
    }
    mesurer()
    const obs = new ResizeObserver(mesurer)
    obs.observe(el)
    if (entete) obs.observe(entete)
    const pile = new MutationObserver(mesurer)
    pile.observe(document.documentElement, { attributes: true, attributeFilter: [...ATTRIBUTS_DE_L_HABILLAGE] })
    window.addEventListener('resize', mesurer)
    return () => {
      obs.disconnect()
      pile.disconnect()
      window.removeEventListener('resize', mesurer)
    }
  }, [el, entete])
  return etat
}

/**
 * Délai réglé à la glissière. La valeur suit le geste, l'enregistrement part au relâchement (événement `change` natif), ou
 * 400 ms après la dernière flèche du clavier. Bornes dans l'aide (UX 4.8).
 */
function Delai({ label, help, value, min, max, step, onCommit }: { label: string; help: string; value: number; min: number; max: number; step: number; onCommit(v: number): Promise<boolean> }) {
  const [brouillon, setBrouillon] = useState<number | null>(null)
  const glissiere = useRef<HTMLInputElement>(null)
  const commit = useRef(onCommit)
  useEffect(() => {
    commit.current = onCommit
  })
  useEffect(() => {
    const el = glissiere.current
    if (!el) return
    let minuterie = 0
    const fini = (): void => {
      window.clearTimeout(minuterie)
      minuterie = window.setTimeout(() => {
        void commit.current(Number(el.value)).then((ok) => ok || setBrouillon(null))
      }, 400)
    }
    el.addEventListener('change', fini)
    return () => {
      el.removeEventListener('change', fini)
      window.clearTimeout(minuterie)
    }
  }, [])
  useEffect(() => {
    if (brouillon === value) setBrouillon(null)
  }, [value, brouillon])
  const v = brouillon ?? value
  return (
    <Field label={label} help={help}>
      <Range ref={glissiere} min={min} max={max} step={step} value={v} valueText={`${v} s`} onChange={(e) => setBrouillon(Number(e.target.value))} />
    </Field>
  )
}

interface LigneProps {
  item: CatalogItem
  /** La confirmation des lectures est décochée. */
  lectureAussitot: boolean
  onDebloquer(item: CatalogItem): void
  onReverrouiller(item: CatalogItem): void
  onRetirer(item: CatalogItem): void
  /** Sur un téléphone : la liste blanche se règle sur le PC, les actions sont désactivées. */
  duPc: boolean
}

/** Une commande de la liste blanche. Un seul arrêt du clavier par ligne : son action, s'il y en a une (UX 4.8). */
const LigneBlanche = memo(function LigneBlanche({ item, lectureAussitot, onDebloquer, onReverrouiller, onRetirer, duPc }: LigneProps) {
  return (
    <tr role="row" className="blanche-ligne">
      <td role="cell" className="blanche-nom">
        <span className="t-donnee">{item.name}</span>
      </td>
      <td role="cell" className="blanche-niveau">
        <Level level={item.level} />
        {item.unlocked ? <span className="blanche-etat">Débloquée</span> : null}
      </td>
      <td role="cell" className="blanche-effet">
        {item.note ? capitale(item.note) : effetDuNiveau(item.level, lectureAussitot)}
      </td>
      <td role="cell" className="blanche-action">
        {item.unlocked === false ? (
          <Button size="s" icon={<LockOpen aria-hidden="true" />} aria-label={`Débloquer ${item.name}`} disabled={duPc} onClick={() => onDebloquer(item)}>
            Débloquer
          </Button>
        ) : item.unlocked ? (
          <Button size="s" icon={<Lock aria-hidden="true" />} aria-label={`Reverrouiller ${item.name}`} disabled={duPc} onClick={() => onReverrouiller(item)}>
            Reverrouiller
          </Button>
        ) : item.custom ? (
          <Button variant="nu" size="s" icon={<Trash2 aria-hidden="true" />} aria-label={`Retirer ${item.name}`} disabled={duPc} onClick={() => onRetirer(item)}>
            Retirer
          </Button>
        ) : null}
      </td>
    </tr>
  )
})

/** Ce que fait la recherche web, et où partent les requêtes (CONTRAT.md §1 et §5). */
const PHRASE_DE_LA_RECHERCHE = fr(
  'Quand une question le demande, Prométhée cherche sur internet avant de répondre, et la conversation montre la requête et les sources. La requête part vers SearXNG, sur cette machine, qui interroge Google, Bing, DuckDuckGo et Brave. La carte d’un lieu vient d’OpenStreetMap.',
)

/** Ce que fait l'apprentissage (shared/types.ts, Settings.search.learn), et ce que voient les sites lus. */
const APPRENDRE =
  'Après chaque recherche, Prométhée lit en entier les 3 premières pages et garde leur texte dans data/savoir.db, pour le relire avant de répondre. Ces sites voient ton adresse IP, comme quand tu les ouvres.'

/** Mode full cyber (shared/types.ts, Settings.fullCyber). Ne change que ce que le modèle explique, pas l'exécution. */
const CYBER_DESCRIPTION =
  'Le modèle répond alors sans retenue sur l’offensif : exploitation, payloads, élévation de privilèges, post-exploitation, contournement de protections. Il reste exact et ne touche pas aux protections d’exécution.'
/** Le rappel affiché sous l'interrupteur quand le mode est actif : à qui il s'adresse, et qui est responsable. */
const CYBER_CADRE =
  'Pour un usage white hat autorisé : tes machines, un CTF, ou un pentest pour lequel tu as une autorisation écrite. Le créateur de Prométhée décline toute responsabilité. Tu es seul responsable de la légalité de ce que tu fais.'

/** Politique souple (shared/types.ts, Settings.policy). Désactive la liste blanche : ce qu'elle refusait passe à ta validation. */
const SOUPLE_DESCRIPTION =
  'La liste blanche ne refuse plus : une commande hors liste, un interpréteur, un appel .NET ou un programme lancé par son chemin passent en « sensible », à toi de valider. Les garde-fous durs tiennent (destruction, cible hors périmètre, protections de Windows, chemins réseau). Vaut aussi pour le mode auto.'
/** Le rappel affiché sous l'interrupteur quand la politique souple est active. */
const SOUPLE_CADRE =
  'Tu valides toi-même chaque commande que la liste blanche aurait refusée (en mode auto, elles s’enchaînent toutes seules). Tu es seul responsable de ce que tu exécutes.'

/** Commandes au plus qu'un tour auto enchaîne tout seul (suit MAX_AUTO_STEPS de server/brain/brain.ts). */
const AUTO_MAX = 20
/** Mode auto (shared/types.ts, Settings.autoRun). Visible seulement quand full cyber est actif. */
const AUTO_DESCRIPTION = `À partir d’un but, Prométhée exécute lui-même les commandes autorisées, les unes après les autres, sans validation à chaque fois, jusqu’à ${AUTO_MAX} commandes. Tu peux l’arrêter à tout moment.`

/**
 * L'état de SearXNG, tel que le serveur l'a relevé (PlatformStatus.search, relu toutes les 5 s) : désactivée, sa latence, ou
 * l'erreur du serveur, qui dit quoi lancer. `etat` null : le premier relevé n'est pas arrivé.
 */
function EtatDeLaRecherche({ active, etat }: { active: boolean; etat: PlatformStatus['search'] | null }) {
  if (active && etat?.enabled && !etat.available) {
    return (
      <Message issue="echec" word="Injoignable">
        {frProse(etat.error ?? 'SearXNG ne répond pas.')}
      </Message>
    )
  }
  return (
    <DataList>
      <Fact label="État de SearXNG">
        {!active ? (
          'Désactivée'
        ) : etat?.enabled && etat.available ? (
          <>
            Répond en <span className="t-donnee">{etat.latencyMs ?? '?'}{' '}ms</span>
          </>
        ) : (
          <span className="t-donnee">…</span>
        )}
      </Fact>
    </DataList>
  )
}

/** La note des réglages qui se changent sur le PC seulement, sur un téléphone appairé. */
const SUR_LE_PC = 'Se règle sur le PC.'

/**
 * Un formulaire qui élargirait la politique, sur un téléphone : désactivé en entier (le fieldset désactive ses champs et ses
 * boutons), sans changer la mise en page (display: contents, reglages.css).
 */
function DuPc({ distant, children }: { distant: boolean; children: ReactNode }) {
  return (
    <fieldset className="reglages-du-pc" disabled={distant}>
      {children}
    </fieldset>
  )
}

/** Titre d'une partie : cible des ancres, il reçoit le focus quand on y va. */
function Titre({ partie, children }: { partie: Partie; children: string }) {
  return (
    <h2 id={`reglages-${partie}`} className="t-titre-3 reglages-titre" tabIndex={-1}>
      {children}
    </h2>
  )
}

/** `partie` : la partie de l'adresse (`#console-reglages-liste-blanche`), posée par Shell.tsx depuis la route. */
export default function SettingsPage({ partie }: { partie?: PartieDesReglages }) {
  const settings = useLoad<Settings>('/api/settings')
  const policy = useLoad<{ items: CatalogItem[] }>('/api/policy')
  const { status, refresh } = useStatus()
  const { remote: distant, device } = useConnection()
  const models = useLoad<{ installed: ModelInfo[]; selected: string | null }>(status?.ollama.available ? '/api/models' : null, [status?.ollama.available])
  const toast = useToast()

  const [local, setLocal] = useState<Settings | null>(null)
  const s = local ?? settings.data
  const sequence = useRef(0)

  const [aDesactiver, setADesactiver] = useState<Bascule | null>(null)
  const [cyberAActiver, setCyberAActiver] = useState(false)
  const [autoAActiver, setAutoAActiver] = useState(false)
  const [soupleAActiver, setSoupleAActiver] = useState(false)
  const [aRetirer, setARetirer] = useState<string | null>(null)
  const [aDebloquer, setADebloquer] = useState<CatalogItem | null>(null)
  const [tape, setTape] = useState('')
  const [url, setUrl] = useState<string | null>(null)
  const [urlRecherche, setUrlRecherche] = useState<string | null>(null)
  const [refusRecherche, setRefusRecherche] = useState<string | null>(null)
  const [dossier, setDossier] = useState('')
  const [commande, setCommande] = useState('')
  const [niveauAjoute, setNiveauAjoute] = useState<'read' | 'sensitive'>('sensitive')
  const [ajout, setAjout] = useState<'dossier' | 'commande' | null>(null)
  const [niveau, setNiveau] = useState<FiltreNiveau>('all')
  const [query, setQuery] = useState('')
  // Groupes dont l'état est l'inverse de celui par défaut : fermés sans filtre (ta liste exceptée), ouverts avec un filtre.
  const [inverses, setInverses] = useState<ReadonlySet<string>>(() => new Set())

  const champDossier = useRef<HTMLInputElement>(null)
  const champCommande = useRef<HTMLInputElement>(null)
  // Éléments mesurés par useCollante, posés à leur montage : la barre n'existe qu'une fois les réglages lus, l'en-tête qu'avec la liste.
  const [barre, setBarre] = useState<HTMLDivElement | null>(null)
  const [entete, setEntete] = useState<HTMLTableSectionElement | null>(null)
  const { collante, hauteur } = useCollante(barre, entete)

  // Arrivée par l'adresse d'une partie : le lien d'un refus vers la liste blanche (C-arbitrage-P6 §1), celui du tableau de bord
  // vers le serveur. Une fois les réglages lus, le titre de la partie en haut de la vue, et le focus sur lui après un geste, comme
  // le titre d'une page (lib/geste.ts). Une image plus tard : App.tsx remet la page en haut à chaque changement d'adresse, après
  // les effets de la page. Le titre de la liste blanche s'appelle `reglages-blanche`, les autres `reglages-<partie>`.
  const lus = s !== undefined && s !== null
  useEffect(() => {
    if (!partie || !lus) return
    const image = requestAnimationFrame(() => {
      const titre = document.getElementById(partie === 'liste-blanche' ? 'reglages-blanche' : `reglages-${partie}`)
      if (!titre) return
      if (gesteVu()) titre.focus({ preventScroll: true })
      titre.scrollIntoView({ block: 'start' })
    })
    return () => cancelAnimationFrame(image)
  }, [partie, lus])

  /**
   * Enregistre un changement. La réponse du serveur fait foi ; seule la dernière requête partie l'écrit, pour qu'une réponse
   * lente n'efface pas une plus récente. `toutDeSuite` : l'écran prend la valeur avant la réponse (modèle, adresse, délais), et
   * revient en arrière sur un refus. Jamais pour une protection. `ton` : celui du toast de réussite, `info` quand le changement
   * relâche une protection (`RELACHE`), le vert sinon.
   */
  const save = async (patch: SettingsPatch, fait: string, { toutDeSuite = false, ton = 'ok', surRefus }: Enregistrement = {}): Promise<boolean> => {
    const n = ++sequence.current
    if (toutDeSuite) {
      setLocal((avant) => {
        const base = avant ?? settings.data
        return base ? { model: patch.model === undefined ? base.model : patch.model, engine: { ...base.engine, ...patch.engine }, allowlist: { ...base.allowlist, ...patch.allowlist }, policy: patch.policy ?? base.policy, ollama: { ...base.ollama, ...patch.ollama }, search: { ...base.search, ...patch.search }, fullCyber: patch.fullCyber ?? base.fullCyber, autoRun: patch.autoRun ?? base.autoRun } : avant
      })
    }
    try {
      const apres = await api<Settings>('PUT', '/api/settings', patch)
      if (n === sequence.current) setLocal(apres)
      toast(ton, fait)
      if (patch.allowlist) policy.reload()
      if (patch.model !== undefined) models.reload()
      refresh()
      return true
    } catch (err) {
      if (n === sequence.current) {
        setLocal(null)
        settings.reload()
      }
      toast('erreur', 'Réglage refusé', errorMessage(err))
      surRefus?.(errorMessage(err))
      return false
    }
  }

  // Les actions des lignes de la liste blanche restent les mêmes d'un rendu à l'autre : les lignes mémorisées ne se redessinent pas.
  const courant = useRef({ s, save })
  useEffect(() => {
    courant.current = { s, save }
  })
  const debloquer = useCallback((item: CatalogItem) => {
    setTape('')
    setADebloquer(item)
  }, [])
  const reverrouiller = useCallback((item: CatalogItem) => {
    const { s, save } = courant.current
    if (s) void save({ allowlist: { unlocked: s.allowlist.unlocked.filter((u) => u !== cle(item.name)) } }, `${item.name} reverrouillée`)
  }, [])
  const retirerCommande = useCallback((item: CatalogItem) => {
    const { s, save } = courant.current
    if (s) void save({ allowlist: { custom: s.allowlist.custom.filter((c) => c.name !== item.name) } }, `${item.name} retirée de ta liste`).then((ok) => ok && champCommande.current?.focus())
  }, [])

  const items = useMemo(() => policy.data?.items ?? [], [policy.data])
  const filtre = niveau !== 'all' || query.trim() !== ''
  const montres = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter((i) => (niveau === 'all' || i.level === niveau) && (!q || i.name.toLowerCase().includes(q) || i.category.toLowerCase().includes(q) || i.note.toLowerCase().includes(q)))
  }, [items, query, niveau])
  const groupes = useMemo(() => {
    const parCategorie = new Map<string, CatalogItem[]>()
    for (const i of montres) {
      const g = parCategorie.get(i.category)
      if (g) g.push(i)
      else parCategorie.set(i.category, [i])
    }
    return [...parCategorie].sort(([a], [b]) => Number(b === TA_LISTE) - Number(a === TA_LISTE))
  }, [montres])
  const comptes = useMemo(() => {
    const c: Record<CatalogLevel, number> = { read: 0, sensitive: 0, destructive: 0, forbidden: 0 }
    for (const i of items) c[i.level]++
    return c
  }, [items])

  if (!s) {
    return (
      <div className="vue">
        <div className="vue-contenu reglages-page">
          <PageHead title="Réglages">{PHRASE}</PageHead>
          {settings.error ? <ErrorBlock message={settings.error} onRetry={settings.reload} /> : <Loading label="Lecture des réglages" />}
        </div>
      </div>
    )
  }

  const ouvert = (categorie: string): boolean => (filtre || categorie === TA_LISTE) !== inverses.has(categorie)
  const aller = (partie: Partie): void => {
    const titre = document.getElementById(`reglages-${partie}`)
    titre?.focus({ preventScroll: true })
    titre?.scrollIntoView({ block: 'start' })
  }
  const basculer = (quoi: Bascule, voulu: boolean): void => {
    if (voulu) void save({ engine: { [quoi]: true } }, ACTIVER[quoi])
    else setADesactiver(quoi)
  }
  const ajouterDossier = (e: FormEvent): void => {
    e.preventDefault()
    const root = dossier.trim()
    if (!root) return
    setAjout('dossier')
    void save({ engine: { roots: [...s.engine.roots, root] } }, 'Dossier autorisé ajouté', RELACHE).then((ok) => {
      setAjout(null)
      if (ok) setDossier('')
    })
  }
  const ajouterCommande = (e: FormEvent): void => {
    e.preventDefault()
    const name = commande.trim()
    if (!name) return
    setAjout('commande')
    void save({ allowlist: { custom: [...s.allowlist.custom.filter((c) => c.name.toLowerCase() !== name.toLowerCase()), { name, level: niveauAjoute }] } }, `${name} ajoutée à ta liste`, RELACHE).then((ok) => {
      setAjout(null)
      if (ok) setCommande('')
    })
  }
  const filtrer = (n: FiltreNiveau, q: string): void => {
    setNiveau(n)
    setQuery(q)
    setInverses(new Set())
  }
  const replier = (categorie: string): void =>
    setInverses((avant) => {
      const apres = new Set(avant)
      if (!apres.delete(categorie)) apres.add(categorie)
      return apres
    })

  const modeles = models.data?.installed ?? []
  const options = [{ value: 'all', label: 'Toutes', count: items.length }, ...NIVEAUX.map((n) => ({ value: n.level, label: n.label, count: comptes[n.level] }))]
  const compte = policy.data ? (filtre ? plural(montres.length, 'commande trouvée', 'commandes trouvées') : plural(items.length, 'commande', 'commandes')) : null

  return (
    <div className="vue">
      <div className="vue-contenu reglages-page" style={{ '--blanche-collant': collante ? `${hauteur}px` : '0px' } as CSSProperties}>
        <PageHead title="Réglages">{PHRASE}</PageHead>

        <nav className="reglages-ancres" aria-label="Parties des réglages">
          {PARTIES.map((p) => (
            <Button key={p.id} variant="nu" size="s" onClick={() => aller(p.id)}>
              {p.label}
            </Button>
          ))}
        </nav>

        {/* Moteur d'abord (C-arbitrage-P6 §1) : la première vue montre les deux protections qui décident de ce qui s'exécute. En
            deux colonnes, l'ordre du DOM est celui de la lecture : le Moteur en entier, puis le Cerveau (§2). Ni `order` ni
            `tabindex` positif. */}
        <div className="reglages-colonnes">
          <Band labelledBy="reglages-moteur" className="reglages-partie" head={<Titre partie="moteur">Moteur d’exécution</Titre>}>
            <Switch
              label="Mode de langage contraint"
              description={`PowerShell bloque lui-même les appels .NET pendant l’exécution, en plus de la liste blanche.${distant ? ` ${SUR_LE_PC}` : ''}`}
              checked={s.engine.constrainedLanguage}
              disabled={distant}
              onChange={(v) => basculer('constrainedLanguage', v)}
            />
            <Switch
              label="Confirmer aussi les commandes de lecture"
              description={`Sans cette option, une lecture tapée dans le terminal part directement. Les commandes proposées par le modèle demandent toujours ton accord.${distant ? ` ${SUR_LE_PC}` : ''}`}
              checked={s.engine.confirmRead}
              disabled={distant}
              onChange={(v) => basculer('confirmRead', v)}
            />
            <Delai label="Délai maximal d’une commande" help="De 10 à 300 s." value={s.engine.timeoutSec} min={10} max={300} step={10} onCommit={(v) => save({ engine: { timeoutSec: v } }, 'Délai enregistré', TOUT_DE_SUITE)} />
          </Band>

          <Band labelledBy="reglages-cerveau" className="reglages-partie" head={<Titre partie="cerveau">Cerveau</Titre>}>
            <div className="reglages-cyber" data-actif={s.fullCyber ? '' : undefined}>
              <Switch
                label="Mode full cyber"
                description={`${CYBER_DESCRIPTION}${distant ? ` ${SUR_LE_PC}` : ''}`}
                checked={s.fullCyber}
                disabled={distant}
                onChange={(v) => (v ? setCyberAActiver(true) : void save({ fullCyber: false }, 'Mode full cyber désactivé'))}
              />
              {s.fullCyber ? (
                <>
                  <p className="reglages-cyber-cadre">{CYBER_CADRE}</p>
                  <Switch
                    label="Exécuter les commandes automatiquement (mode auto)"
                    description={AUTO_DESCRIPTION}
                    checked={s.autoRun}
                    disabled={distant}
                    onChange={(v) => (v ? setAutoAActiver(true) : void save({ autoRun: false }, 'Mode auto désactivé'))}
                  />
                </>
              ) : null}
            </div>
            <Field label="Modèle utilisé" help="Seuls les modèles qui gèrent les outils peuvent proposer des commandes.">
              <Select value={s.model ?? models.data?.selected ?? ''} disabled={modeles.length === 0} onChange={(e) => void save({ model: e.target.value }, 'Modèle changé', TOUT_DE_SUITE)}>
                {modeles.length === 0 ? <option value="">{status?.ollama.available ? 'Chargement des modèles' : 'Ollama injoignable'}</option> : null}
                {modeles.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.capabilities.includes('tools') ? m.name : `${m.name} (texte seulement)`}
                  </option>
                ))}
              </Select>
            </Field>
            <form
              className="reglages-rangee"
              onSubmit={(e) => {
                e.preventDefault()
                if (url !== null) void save({ ollama: { baseUrl: url.trim() } }, 'Adresse d’Ollama enregistrée', TOUT_DE_SUITE).then((ok) => ok && setUrl(null))
              }}
            >
              <Field label="Adresse d’Ollama" help={`Par défaut, la variable OLLAMA_HOST, sinon 127.0.0.1:11434.${distant ? ` ${SUR_LE_PC}` : ''}`} className="reglages-champ">
                <Input mono value={url ?? s.ollama.baseUrl} onChange={(e) => setUrl(e.target.value)} spellCheck={false} autoComplete="off" disabled={distant} />
              </Field>
              <span className="reglages-action">
                <Button type="submit" disabled={distant || url === null || url.trim() === s.ollama.baseUrl}>
                  Enregistrer
                </Button>
              </span>
            </form>
            <Delai
              label="Délai avant la première réponse"
              help="De 30 à 600 s. Il couvre le chargement du modèle en mémoire."
              value={s.ollama.replyTimeoutSec}
              min={30}
              max={600}
              step={30}
              onCommit={(v) => save({ ollama: { replyTimeoutSec: v } }, 'Délai enregistré', TOUT_DE_SUITE)}
            />
          </Band>
        </div>

        <Band labelledBy="reglages-recherche" className="reglages-partie" head={<Titre partie="recherche">Recherche web</Titre>}>
          <p className="phrase-note">{PHRASE_DE_LA_RECHERCHE}</p>
          <Switch
            label="Chercher sur internet quand une question le demande"
            description="Désactivée, aucune requête ne part et aucune carte ne s’affiche."
            checked={s.search.enabled}
            onChange={(v) => void save({ search: { enabled: v } }, v ? 'Recherche web activée' : 'Recherche web désactivée', v ? RELACHE : {})}
          />
          <Switch
            label="Apprendre des pages lues"
            description={APPRENDRE}
            checked={s.search.learn}
            onChange={(v) => void save({ search: { learn: v } }, v ? 'Apprentissage activé' : 'Apprentissage coupé', v ? RELACHE : {})}
          />
          <ButtonLink variant="nu" size="s" className="reglages-vers-savoir" href={href({ page: 'savoir' })} iconEnd={<ArrowRight aria-hidden="true" />}>
            Voir le savoir
          </ButtonLink>
          <form
            className="reglages-rangee"
            onSubmit={(e) => {
              e.preventDefault()
              if (urlRecherche === null) return
              setRefusRecherche(null)
              void save({ search: { url: urlRecherche.trim() } }, 'Adresse de SearXNG enregistrée', { toutDeSuite: true, surRefus: (m) => setRefusRecherche(m.replace(/^search\.url : /, '')) }).then((ok) => ok && setUrlRecherche(null))
            }}
          >
            <Field
              label="Adresse de SearXNG"
              help={
                <>
                  Sur cette machine seulement. <span className="t-donnee">npm run searxng</span> l’installe et le démarre sur <span className="t-donnee">http://127.0.0.1:8888</span>.
                  {distant ? ` ${SUR_LE_PC}` : null}
                </>
              }
              error={refusRecherche ?? undefined}
              className="reglages-champ"
            >
              <Input
                mono
                value={urlRecherche ?? s.search.url}
                onChange={(e) => {
                  setUrlRecherche(e.target.value)
                  setRefusRecherche(null)
                }}
                spellCheck={false}
                autoComplete="off"
                disabled={distant}
              />
            </Field>
            <span className="reglages-action">
              <Button type="submit" disabled={distant || urlRecherche === null || urlRecherche.trim() === s.search.url}>
                Enregistrer
              </Button>
            </span>
          </form>
          <EtatDeLaRecherche active={s.search.enabled} etat={status?.search ?? null} />
        </Band>

        <Band labelledBy="reglages-dossiers" className="reglages-partie" head={<Titre partie="dossiers">Dossiers autorisés</Titre>}>
          <p className="phrase-note">Les commandes s’exécutent dans ces dossiers, et la politique refuse les écritures en dehors, sauf pour une commande ajoutée à la main.</p>
          {distant ? <p className="phrase-note">{SUR_LE_PC}</p> : null}
          <ul className="reglages-dossiers">
            {s.engine.roots.map((root) => (
              <li key={root} className="reglages-dossier">
                <span className="t-donnee">{root}</span>
                <Button variant="nu" size="s" icon={<Trash2 aria-hidden="true" />} aria-label={`Retirer ${root}`} disabled={distant || s.engine.roots.length === 1} onClick={() => setARetirer(root)}>
                  Retirer
                </Button>
              </li>
            ))}
          </ul>
          {s.engine.roots.length === 1 ? <p className="phrase-note">Il faut garder au moins un dossier.</p> : null}
          <DuPc distant={distant}>
          <form className="reglages-rangee" onSubmit={ajouterDossier}>
            <Field label="Ajouter un dossier" className="reglages-champ">
              <Input ref={champDossier} mono value={dossier} onChange={(e) => setDossier(e.target.value)} placeholder="D:\Labo" spellCheck={false} autoComplete="off" />
            </Field>
            <span className="reglages-action">
              <Button type="submit" icon={<Plus aria-hidden="true" />} busy={ajout === 'dossier'} disabled={!dossier.trim()}>
                Ajouter
              </Button>
            </span>
          </form>
          </DuPc>
        </Band>

        <Band
          labelledBy="reglages-blanche"
          className="reglages-partie reglages-blanche"
          head={
            <div className="reglages-tete">
              <Titre partie="blanche">Liste blanche</Titre>
              <p className="phrase-note">Tout ce qui n’y figure pas est refusé.{distant ? ` ${SUR_LE_PC}` : ''}</p>
            </div>
          }
        >
          <div className="reglages-cyber" data-actif={s.policy === 'souple' ? '' : undefined}>
            <Switch
              label="Désactiver la liste blanche (politique souple)"
              description={`${SOUPLE_DESCRIPTION}${distant ? ` ${SUR_LE_PC}` : ''}`}
              checked={s.policy === 'souple'}
              disabled={distant}
              onChange={(v) => (v ? setSoupleAActiver(true) : void save({ policy: 'stricte' }, 'Liste blanche réactivée (politique stricte)'))}
            />
            {s.policy === 'souple' ? <p className="reglages-cyber-cadre">{SOUPLE_CADRE}</p> : null}
          </div>
          <DuPc distant={distant}>
          <form className="reglages-ajout" onSubmit={ajouterCommande}>
            <Field label="Ajouter une commande à ta liste" className="reglages-champ">
              <Input ref={champCommande} mono value={commande} onChange={(e) => setCommande(e.target.value)} placeholder="cargo, git, Get-Clipboard…" spellCheck={false} autoComplete="off" />
            </Field>
            <span className="reglages-action">
              <Segmented
                label="Niveau de la commande ajoutée"
                value={niveauAjoute}
                onChange={(v) => setNiveauAjoute(v === 'read' ? 'read' : 'sensitive')}
                options={[
                  { value: 'read', label: 'Lecture' },
                  { value: 'sensitive', label: 'Sensible' },
                ]}
              />
            </span>
            <span className="reglages-action">
              <Button type="submit" icon={<Plus aria-hidden="true" />} busy={ajout === 'commande'} disabled={!commande.trim()}>
                Ajouter
              </Button>
            </span>
            <p className="phrase-note reglages-ajout-note">
              Les arguments d’une commande ajoutée à la main ne sont pas contrôlés. Les commandes interdites (interpréteurs, code dynamique) restent refusées même si tu les ajoutes.
            </p>
          </form>
          </DuPc>

          <div ref={setBarre} className="blanche-filtres" data-collante={collante ? '' : undefined}>
            <Segmented label="Niveau" value={niveau} onChange={(v) => filtrer(v as FiltreNiveau, query)} options={options} collapse />
            <div className="blanche-outils">
              <Field label="Rechercher une commande" hideLabel className="blanche-recherche">
                <SearchField value={query} onChange={(e) => filtrer(niveau, e.target.value)} placeholder="get-content, réseau, nmap…" />
              </Field>
              <p className="blanche-compte" role="status">
                {compte}
              </p>
              {/* Quand rien ne correspond, le seul « Effacer les filtres » est celui de l'état vide, dessous. */}
              {filtre && montres.length > 0 ? (
                <Button variant="nu" size="s" icon={<X aria-hidden="true" />} onClick={() => filtrer('all', '')}>
                  Effacer les filtres
                </Button>
              ) : null}
            </div>
          </div>

          {policy.error ? <ErrorBlock message={policy.error} onRetry={policy.reload} /> : null}
          {!policy.data ? (
            policy.loading ? (
              <Loading label="Lecture de la liste blanche" />
            ) : null
          ) : montres.length === 0 ? (
            <Empty action={{ label: 'Effacer les filtres', onClick: () => filtrer('all', ''), icon: <X aria-hidden="true" /> }}>Aucune commande ne correspond à ces filtres.</Empty>
          ) : (
            <table role="table" className="blanche-table" data-collante={collante ? '' : undefined}>
              <caption className="sr">Liste blanche, par catégorie</caption>
              <thead ref={setEntete} role="rowgroup">
                <tr role="row">
                  <th role="columnheader" scope="col" className="t-etiquette blanche-nom">
                    Commande
                  </th>
                  <th role="columnheader" scope="col" className="t-etiquette blanche-niveau">
                    Niveau
                  </th>
                  <th role="columnheader" scope="col" className="t-etiquette blanche-effet">
                    Effet
                  </th>
                  <th role="columnheader" scope="col" className="t-etiquette blanche-action">
                    Action
                  </th>
                </tr>
              </thead>
              {groupes.map(([categorie, liste]) => {
                const deplie = ouvert(categorie)
                return (
                  <tbody role="rowgroup" key={categorie}>
                    <tr role="row" className="blanche-groupe">
                      <th role="rowheader" scope="rowgroup" colSpan={4}>
                        <button type="button" className="blanche-groupe-bouton" aria-expanded={deplie} onClick={() => replier(categorie)}>
                          <ChevronRight className="blanche-chevron" aria-hidden="true" />
                          <span>{capitale(categorie)}</span>{' '}
                          <span className="blanche-groupe-compte">{num(liste.length)}</span>
                        </button>
                      </th>
                    </tr>
                    {deplie ? liste.map((item) => <LigneBlanche key={`${item.name}-${item.custom ? 'c' : 'b'}`} item={item} lectureAussitot={!s.engine.confirmRead} onDebloquer={debloquer} onReverrouiller={reverrouiller} onRetirer={retirerCommande} duPc={distant} />) : null}
                  </tbody>
                )
              })}
            </table>
          )}
        </Band>

        <Band labelledBy="reglages-serveur" className="reglages-partie" head={<Titre partie="serveur">Serveur local</Titre>}>
          <DataList>
            <Fact label="Version" literal>
              {status?.server.version ?? '…'}
            </Fact>
            <Fact label="Écoute">
              {/* Le même test que le tableau de bord (lib/reseau.ts) : « inaccessible » seulement pour la boucle locale. */}
              {status ? (
                <>
                  <span className="t-donnee">{status.server.listen}</span>, {enLocal(status.server.listen) ? 'inaccessible' : 'accessible'} depuis le réseau
                </>
              ) : (
                <span className="t-donnee">…</span>
              )}
            </Fact>
            <Fact label="Données" literal>
              {status?.server.dataDir ?? '…'}
            </Fact>
            <Fact label="Protection de l’API">Jeton de session, contrôle de l’hôte et de l’origine</Fact>
            <Fact label="Téléphone">
              {!status ? (
                <span className="t-donnee">…</span>
              ) : status.server.phone.active ? (
                <>
                  Ouvert sur <span className="t-donnee">{sansSchema(status.server.phone.urls[0] ?? '')}</span>, {plural(status.server.phone.devices, 'appareil appairé', 'appareils appairés')}
                </>
              ) : (
                'Fermé'
              )}
            </Fact>
          </DataList>
        </Band>

        <Band labelledBy="reglages-telephone" className="reglages-partie" head={<Titre partie="telephone">Téléphone</Titre>}>
          {distant ? <TelephoneDistant appareil={device} /> : <TelephoneDuPc />}
        </Band>

        {aDesactiver ? (
          <ConfirmDialog
            title={DESACTIVER[aDesactiver].titre}
            tone="contour"
            confirmLabel="Désactiver"
            onCancel={() => setADesactiver(null)}
            onConfirm={() => {
              const quoi = aDesactiver
              setADesactiver(null)
              void save({ engine: { [quoi]: false } }, DESACTIVER[quoi].fait, RELACHE)
            }}
          >
            <p>{DESACTIVER[aDesactiver].perte}</p>
          </ConfirmDialog>
        ) : null}

        {cyberAActiver ? (
          <ConfirmDialog
            title="Activer le mode full cyber ?"
            tone="contour"
            confirmLabel="Activer"
            onCancel={() => setCyberAActiver(false)}
            onConfirm={() => {
              setCyberAActiver(false)
              void save({ fullCyber: true }, 'Mode full cyber activé', RELACHE)
            }}
          >
            <p>Prométhée répondra comme un assistant de sécurité offensive sans retenue, et détaillera l’exploitation, les payloads, l’élévation de privilèges, la post-exploitation et le contournement de protections.</p>
            <p>C’est fait pour un usage white hat : tes propres machines, un CTF, ou un pentest pour lequel tu as une autorisation écrite. Le créateur de Prométhée décline toute responsabilité, et tu es seul responsable de la légalité de ce que tu fais.</p>
            <p>Ce mode change ce que le modèle explique. Il ne touche pas aux protections d’exécution : la liste blanche, la confirmation de chaque commande et le périmètre réseau restent en place.</p>
          </ConfirmDialog>
        ) : null}

        {soupleAActiver ? (
          <ConfirmDialog
            title="Désactiver la liste blanche ?"
            tone="contour"
            confirmLabel="Désactiver"
            onCancel={() => setSoupleAActiver(false)}
            onConfirm={() => {
              setSoupleAActiver(false)
              void save({ policy: 'souple' }, 'Liste blanche désactivée (politique souple)', RELACHE)
            }}
          >
            <p>La liste blanche ne refusera plus. Une commande hors liste, un interpréteur (cmd, powershell), un appel .NET ou un programme lancé par son chemin passeront en « sensible » : tu les valideras toi-même au lieu qu’ils soient refusés.</p>
            <p>Les garde-fous durs tiennent dans tous les cas : une commande destructrice, une cible hors du périmètre déclaré, les protections de Windows et les chemins réseau restent refusés. En mode auto, les commandes devenues sensibles s’enchaînent toutes seules, sans validation à chaque fois.</p>
            <p>Tu es seul responsable de ce que tu exécutes.</p>
          </ConfirmDialog>
        ) : null}

        {autoAActiver ? (
          <ConfirmDialog
            title="Activer le mode auto ?"
            tone="contour"
            confirmLabel="Activer"
            onCancel={() => setAutoAActiver(false)}
            onConfirm={() => {
              setAutoAActiver(false)
              void save({ autoRun: true }, 'Mode auto activé', RELACHE)
            }}
          >
            <p>À partir d’un but que tu donnes dans le Cerveau, Prométhée exécutera lui-même les commandes, les unes après les autres, sans te les faire valider une par une, jusqu’à {AUTO_MAX} commandes. Tu peux l’arrêter à tout moment avec « Arrêter ».</p>
            <p>Les garde-fous durs tiennent : une commande destructrice, interdite ou visant une cible hors du périmètre déclaré n’est jamais lancée automatiquement, elle reste refusée. En revanche, les commandes de lecture et les commandes sensibles, qui écrivent dans tes dossiers autorisés ou contactent le réseau, partent sans confirmation.</p>
          </ConfirmDialog>
        ) : null}

        {aRetirer ? (
          <ConfirmDialog
            title="Retirer ce dossier autorisé ?"
            tone="contour"
            confirmLabel="Retirer"
            confirmIcon={<Trash2 aria-hidden="true" />}
            onCancel={() => setARetirer(null)}
            onConfirm={() => {
              const root = aRetirer
              setARetirer(null)
              void save({ engine: { roots: s.engine.roots.filter((r) => r !== root) } }, 'Dossier retiré').then((ok) => ok && champDossier.current?.focus())
            }}
          >
            <p className="t-donnee reglages-objet">{aRetirer}</p>
            <p>Les commandes ne pourront plus s’y exécuter, et la politique y refusera les écritures.</p>
          </ConfirmDialog>
        ) : null}

        {aDebloquer ? (
          <ConfirmDialog
            title={`Débloquer ${aDebloquer.name} ?`}
            tone="contour"
            confirmLabel="Débloquer"
            confirmIcon={<LockOpen aria-hidden="true" />}
            confirmDisabled={tape.trim().toLowerCase() !== aDebloquer.name.toLowerCase()}
            initialFocus="field"
            onCancel={() => setADebloquer(null)}
            onConfirm={() => {
              const item = aDebloquer
              setADebloquer(null)
              void save({ allowlist: { unlocked: [...s.allowlist.unlocked, cle(item.name)] } }, `${item.name} débloquée`, RELACHE)
            }}
          >
            <Message level={aDebloquer.level}>{aDebloquer.note ? capitale(aDebloquer.note) : EFFET[aDebloquer.level]}</Message>
            <p>Une fois débloquée, elle pourra s’exécuter après une confirmation renforcée, y compris quand c’est le modèle qui la propose. Les écritures restent limitées à tes dossiers autorisés.</p>
            <Field
              label="Nom de la commande"
              help={
                <>
                  Tape <span className="t-donnee">{aDebloquer.name}</span> pour confirmer.
                </>
              }
            >
              <Input mono value={tape} onChange={(e) => setTape(e.target.value)} spellCheck={false} autoComplete="off" />
            </Field>
          </ConfirmDialog>
        ) : null}
      </div>
    </div>
  )
}
