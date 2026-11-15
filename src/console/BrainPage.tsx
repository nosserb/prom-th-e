/**
 * Cerveau (P4 : ARB 3.4, U3, V3, UX 4.3, DEC 6, RESP 5.2, MVT 18 et 19).
 * La même ossature que le terminal : la page tient dans la fenêtre, le fil prend la hauteur restante, le champ est la dernière
 * rangée. En tête du fil, le modèle sur une ligne : son nom, s'il est chargé, ce qu'il sait faire, et son détail qui s'ouvre
 * depuis cette ligne. Changer de modèle passe par une confirmation (DEC 6) : le réglage vaut pour toutes les conversations.
 * Les conversations, puis les sessions de la TUI : une colonne à partir de 44 rem de page, un volet en dessous, ouvert par
 * « Conversations » (dans la barre haute en forme étroite). Supprimer une conversation passe par une confirmation (DEC 6).
 * Le modèle propose des commandes : elles passent par la même politique et la même confirmation que le terminal
 * (CommandConfirm, origine « modele » : le focus s'ouvre sur « Annuler » pour une lecture, sur la case pour une commande
 * sensible). Rien ne s'exécute sans ton accord. « Écarter » est ta décision (« Écartée par toi », neutre), « Refusée » reste à
 * la politique (le message du refus, le même qu'au terminal).
 * Le feu : sur « Relire et exécuter » quand une proposition attend, sinon sur « Envoyer » (U3). Une flamme pour Prométhée, sur
 * sa dernière réponse (deux flammes au plus par vue avec celle du menu, critère 12) : elle vacille avant le premier jeton, avec
 * son libellé, puis un curseur ambre plein suit le texte jusqu'à la fin (MVT 19). La flamme du menu vacille tant que le modèle
 * travaille (MVT 18).
 * Le fil ne colle au bas que si tu y es. Chaque tour est mémorisé : un jeton ne redessine que la réponse qui s'écrit.
 */
import { Brain, ChevronDown, CircleStop, Eye, FileText, MessagesSquare, Plus, Send, Trash2, X } from 'lucide-react'
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type RefObject } from 'react'
import type { BrainEvent, ChatMessage, Conversation, ConversationSummary, PlatformStatus, PromptAttachment, Proposal, ProposalStatus, TuiSession, WebSource } from '@shared/types.ts'
import { Flame } from '@/components/brand.tsx'
import { Button, IconButton } from '@/components/Button.tsx'
import { Output, Ps } from '@/components/Code.tsx'
import { aConfirmer, CommandConfirm, type PreviewAConfirmer } from '@/components/CommandConfirm.tsx'
import { Field, Select, Textarea } from '@/components/Field.tsx'
import { ErrorBlock, Message, Skeleton } from '@/components/Message.tsx'
import { ConfirmDialog, Modal, Volet } from '@/components/Overlay.tsx'
import { DataList, Fact } from '@/components/Register.tsx'
import { Issue, Level } from '@/components/Status.tsx'
import { Label } from '@/components/Text.tsx'
import { ago, bytes, duration, fr, num, plural } from '@/lib/format.ts'
import { Markdown } from '@/lib/markdown.tsx'
import { PAS_CONTENEUR_REM, pxParRem, SEUILS_FENETRE_REM, useAuMoins } from '@/lib/seuils.ts'
import { ARRETEE_PAR_TOI, issueDeLaFin, issueDeLaProposition, niveauDuRisque } from '@/lib/tons.ts'
import { useSecondes } from '@/lib/useSecondes.ts'
import { api, apiStream, errorMessage } from '@/services/api.ts'
import { commencerActivite, useConnection, useLoad, useStatus, useToast } from '@/services/stores.tsx'
import { ActionDeBarre, useActionDeBarre } from './actionDeBarre.tsx'
import { Refus, VerdictDetails } from './command.tsx'
import { RappelDuSavoir, RechercheWeb, sourcesCitables } from './recherche.tsx'
import '@/styles/console/cerveau.css'

type Modeles = PlatformStatus['models']

const CAPACITE: Record<string, string> = { tools: 'propose des commandes', vision: 'lit les images', thinking: 'raisonne à part', embedding: 'vecteurs' }

const AIDE_DU_CHAMP = 'Entrée pour envoyer, Maj + Entrée pour aller à la ligne.'
/** Au-delà de ce nombre de caractères, un collage devient une pièce jointe au lieu de remplir le champ (comme ChatGPT). */
const SEUIL_PIECE_JOINTE = 1800
/** Caractères au plus dans un message, texte tapé et pièces jointes réunis. Suit MAX_MESSAGE_CHARS de shared/schemas.ts. */
const MAX_MESSAGE_CHARS = 16000
const SUGGESTIONS = ['Quels ports écoutent sur ma machine ?', 'Mon pare-feu Windows est-il activé ?', 'Explique ce qu’est une attaque par force brute.', 'Quels comptes locaux existent sur ce PC ?']

/** Le texte que le serveur écrit quand tu arrêtes une réponse (server/brain/ollama.ts) : une annulation, pas un échec. */
const REPONSE_INTERROMPUE = 'Réponse interrompue.'

/**
 * Le titre d'une proposition suit son état (UX 4.3). « Commande proposée » tant qu'elle attend, et seulement alors. Le refus de la
 * politique et ton choix d'écarter se nomment différemment : l'un est la politique, l'autre est toi.
 */
const TITRE_DE_LA_PROPOSITION: Record<ProposalStatus, string> = {
  pending: 'Commande proposée',
  running: 'Commande lancée',
  done: 'Commande exécutée',
  failed: 'Commande exécutée',
  refused: 'Commande refusée par la politique',
  denied: 'Commande écartée',
  expired: 'Commande expirée',
}

/**
 * Vrai quand la boîte de contenu de l'élément fait au moins 44 rem (un pas de conteneur), suivi. Sur la page (.vue-contenu, le
 * conteneur « page » de cerveau.css) : les conversations sont une colonne (RESP 5.2). Sur le poste : l'indication des touches
 * tient sur la ligne du champ. Sans ResizeObserver (jsdom) : vrai.
 */
function useColonne(conteneur: RefObject<HTMLElement | null>): boolean {
  const [large, setLarge] = useState(() => typeof ResizeObserver === 'undefined')
  useLayoutEffect(() => {
    const el = conteneur.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const seuil = (): number => PAS_CONTENEUR_REM[1] * pxParRem()
    const style = getComputedStyle(el)
    setLarge(el.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight) >= seuil())
    const ro = new ResizeObserver(([e]) => {
      if (e) setLarge(e.contentRect.width >= seuil())
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [conteneur])
  return large
}

// ------------------------------------------------------------------ Le modèle

/** Un nom de modèle qui, faute de place, revient à la ligne avant son étiquette : « foundation-sec » puis « :latest ». */
function NomDuModele({ nom }: { nom: string }) {
  const deux = nom.indexOf(':')
  return deux > 0 ? (
    <>
      {nom.slice(0, deux)}
      <wbr />
      {nom.slice(deux)}
    </>
  ) : (
    nom
  )
}

/**
 * Le modèle sur une ligne, en tête du fil (UX 4.3) : nom, « chargé » ou « non chargé », ce qu'il sait faire. « Détails » ouvre
 * sa fiche et le choix d'un autre modèle. Un modèle sans outils le dit à toute largeur : il ne proposera aucune commande.
 */
function LigneDuModele({ modeles, occupe, fullCyber, auto, onChanger }: { modeles: Modeles; occupe: boolean; fullCyber: boolean; auto: boolean; onChanger(): void }) {
  const [ouvert, setOuvert] = useState(false)
  const fiche = useId()
  const modele = modeles.installed.find((m) => m.name === modeles.selected)
  const charge = modeles.loaded.find((m) => m.name === modeles.selected)
  const outils = modele?.capabilities.includes('tools') ?? false
  const capacites = (modele?.capabilities ?? []).flatMap((c) => (CAPACITE[c] ? [CAPACITE[c]] : []))
  return (
    <div className="cerveau-modele">
      <p className="cerveau-modele-ligne">
        <Brain aria-hidden="true" />
        <span className="sr">Modèle : </span>
        <span className="cerveau-modele-nom">{modeles.selected ? <NomDuModele nom={modeles.selected} /> : 'aucun'}</span>
        <span className="cerveau-modele-etat" data-charge={charge ? '' : undefined}>
          {charge ? 'chargé' : 'non chargé'}
        </span>
        <span className="cerveau-modele-capacite" data-outils={outils ? '' : undefined}>
          {outils ? 'propose des commandes' : 'répond en texte seulement'}
        </span>
        {fullCyber ? (
          <a className="cerveau-cyber" href="#console-reglages" title="Mode full cyber actif. Réponses offensives sans retenue, pour un usage white hat autorisé. Régler dans les Réglages, Cerveau.">
            full cyber{auto ? ' · auto' : ''}
          </a>
        ) : null}
        <Button variant="nu" size="s" className="cerveau-modele-details" aria-expanded={ouvert} aria-controls={fiche} iconEnd={<ChevronDown aria-hidden="true" />} onClick={() => setOuvert((o) => !o)}>
          <span className="cerveau-modele-details-mot">Détails</span>
        </Button>
      </p>
      {ouvert ? (
        <div id={fiche} className="cerveau-modele-fiche">
          {modele ? (
            <DataList>
              <Fact label="Taille" literal>
                {modele.parameterSize || '?'}, {modele.quantization || '?'}
              </Fact>
              <Fact label="Famille" literal>
                {modele.family || '?'}
              </Fact>
              <Fact label="Contexte" literal>
                {modele.contextLength ? `${num(modele.contextLength)} tokens` : 'inconnu'}
              </Fact>
              <Fact label="Sur le disque" literal>
                {bytes(modele.sizeBytes)}
              </Fact>
              <Fact label="En mémoire" literal>
                {charge ? `${bytes(charge.sizeVram)} sur le GPU` : 'non chargé'}
              </Fact>
              {capacites.length > 0 ? <Fact label="Sait">{capacites.join(', ')}</Fact> : null}
            </DataList>
          ) : null}
          <Button size="s" icon={<Brain aria-hidden="true" />} onClick={onChanger} disabled={occupe || modeles.installed.length < 2}>
            Changer de modèle
          </Button>
        </div>
      ) : null}
    </div>
  )
}

// ------------------------------------------------------------------ Conversations

interface ConversationsProps {
  /** Dans le volet, son titre nomme déjà la liste. */
  rubrique: boolean
  conversations: readonly ConversationSummary[] | null
  chargement: boolean
  sessions: readonly TuiSession[]
  courante: string | null
  occupe: boolean
  courant: RefObject<HTMLButtonElement | null>
  onNouvelle(): void
  onOuvrir(id: string): void
  onSupprimer(c: ConversationSummary): void
  onSession(s: TuiSession): void
}

/**
 * Les conversations d'abord, les sessions de la TUI ensuite (UX 4.3). La corbeille d'une conversation : au survol ou au focus de
 * sa ligne dans la colonne, toujours visible dans le volet (au doigt). La suppression se confirme.
 */
function Conversations({ rubrique, conversations, chargement, sessions, courante, occupe, courant, onNouvelle, onOuvrir, onSupprimer, onSession }: ConversationsProps) {
  return (
    <div className="cerveau-conversations">
      <div className="cerveau-conv-tete">
        {rubrique ? <Label as="h2">Conversations</Label> : null}
        <Button size="s" icon={<Plus aria-hidden="true" />} className="cerveau-nouvelle" onClick={onNouvelle}>
          Nouvelle conversation
        </Button>
      </div>
      {conversations && conversations.length > 0 ? (
        <ul className="cerveau-conv-liste">
          {conversations.map((c) => (
            <li key={c.id} className="cerveau-conv">
              <button
                ref={c.id === courante ? courant : undefined}
                type="button"
                className="cerveau-conv-ouvrir"
                aria-current={c.id === courante ? 'true' : undefined}
                onClick={() => onOuvrir(c.id)}
                disabled={occupe}
              >
                <span className="cerveau-conv-nom">{c.title}</span>
                <span className="cerveau-conv-meta">
                  {plural(c.count, 'message', 'messages')} · {ago(c.updatedAt)}
                </span>
              </button>
              <IconButton className="cerveau-conv-supprimer" label={`Supprimer la conversation « ${c.title} »`} icon={<Trash2 aria-hidden="true" />} onClick={() => onSupprimer(c)} disabled={occupe} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="cerveau-conv-vide">{chargement ? 'Chargement des conversations…' : 'Aucune conversation enregistrée.'}</p>
      )}
      {sessions.length > 0 ? (
        <>
          <Label as="h2">Sessions de la TUI</Label>
          <ul className="cerveau-conv-liste">
            {sessions.map((s) => (
              <li key={s.id} className="cerveau-conv">
                <button type="button" className="cerveau-conv-ouvrir" aria-haspopup="dialog" onClick={() => onSession(s)}>
                  <span className="cerveau-conv-nom">{s.title}</span>
                  <span className="cerveau-conv-meta">lecture seule{s.updated ? ` · ${ago(s.updated)}` : ''}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  )
}

// ------------------------------------------------------------------ Le fil

interface PropositionProps {
  proposal: Proposal
  live: string | undefined
  /** Cette proposition attend et porte le feu : une seule à la fois (critère 1). */
  enTete: boolean
  occupe: boolean
  /** Le refus vient d'arriver : il retombe une fois (MVT 16). Jamais à la relecture d'une conversation. */
  frais: boolean
  onRelire(p: Proposal): void
  onEcarter(p: Proposal): void
}

/**
 * Une proposition du modèle : un objet à bordure fermée (V3). Son titre, la commande, ce que la politique en dit, l'explication du
 * modèle, la sortie, puis la ligne d'état sans boîte (l'issue et sa marque, la durée, le niveau) comme au terminal. Un refus de
 * la politique est le message du refus, sans ligne d'état.
 */
function Proposition({ proposal, live, enTete, occupe, frais, onRelire, onEcarter }: PropositionProps) {
  const titre = useId()
  const { status, verdict, result } = proposal
  const [debut, setDebut] = useState<number | null>(null)
  if (status === 'running' && debut === null) setDebut(Date.now())
  const ecoule = useSecondes(status === 'running' ? debut : null)
  const sortie = result?.output ?? live ?? ''
  const niveau = niveauDuRisque(verdict.level)
  // Une commande qui a tourné : l'issue de sa fin (« Réussie, code 0 », « Échec, code 1 », « Annulée »), sinon celle de la proposition.
  const issue = (status === 'done' || status === 'failed') && result ? issueDeLaFin(result) : issueDeLaProposition(proposal)
  return (
    <section className="cerveau-prop" data-etat={status} aria-labelledby={titre} aria-busy={status === 'running' ? true : undefined}>
      <h2 id={titre} className="t-interface cerveau-prop-titre">
        {TITRE_DE_LA_PROPOSITION[status]}
      </h2>
      <Ps as="bloc" code={proposal.command} />
      {status === 'pending' ? <VerdictDetails verdict={verdict} /> : null}
      {status === 'refused' ? <Refus verdict={verdict} frais={frais} /> : null}
      {proposal.explanation ? <p className="cerveau-prop-explication">{proposal.explanation}</p> : null}
      {sortie ? <Output className="cerveau-sortie">{sortie}</Output> : null}
      {status !== 'refused' ? (
        <p className="cerveau-prop-etat">
          <Issue kind={issue.kind} mot={issue.mot} detail={status === 'running' && ecoule !== null && ecoule >= 1 ? `${ecoule}\u00a0s` : undefined} />
          {result && !(result.cancelled && result.durationMs === 0) ? <span>{duration(result.durationMs)}</span> : null}
          {status !== 'pending' && niveau ? <Level level={niveau} /> : null}
          {result?.truncated ? <span>sortie coupée à 1{'\u00a0'}Mo</span> : null}
          {result && !result.cancelled && !result.output ? <span>aucune sortie</span> : null}
        </p>
      ) : null}
      {status === 'pending' ? (
        <div className="cerveau-prop-actions">
          <Button variant={enTete ? 'feu' : 'contour'} icon={<Eye aria-hidden="true" />} onClick={() => onRelire(proposal)} disabled={occupe}>
            Relire et exécuter
          </Button>
          <Button icon={<X aria-hidden="true" />} onClick={() => onEcarter(proposal)} disabled={occupe}>
            Écarter
          </Button>
          <p className="phrase-note cerveau-prop-note">Rien ne s’exécute sans ton accord. Si tu envoies un autre message, cette proposition expire.</p>
        </div>
      ) : null}
    </section>
  )
}

/**
 * Entre ta question et le premier événement du modèle : rien n'existe encore de sa réponse (le serveur ne crée le message qu'au
 * premier morceau), et le premier appel charge le modèle en mémoire. Le tour qui attend porte la flamme du fil, qui vacille, et
 * dit ce qui se passe (MVT 12 et 19, le libellé après --attente).
 */
function AttenteDuModele({ charge }: { charge: boolean }) {
  return (
    <div className="cerveau-tour" data-qui="modele" aria-busy="true">
      <span className="cerveau-marge">
        <Flame animated className="cerveau-flamme" />
        <span className="sr">Prométhée</span>
      </span>
      <div className="cerveau-reponse">
        <p className="cerveau-attente">{charge ? 'Réflexion du modèle' : 'Chargement du modèle en mémoire'}</p>
      </div>
    </div>
  )
}

interface TourProps {
  message: ChatMessage
  /** Ce message s'écrit en ce moment. */
  enFlux: boolean
  /** La flamme du tour : sur la dernière réponse de Prométhée seulement. */
  flamme: boolean
  live: string | undefined
  enTete: boolean
  occupe: boolean
  frais: boolean
  /** Les sources de la recherche web de ce tour, pour les renvois [n] de la réponse. */
  sources: readonly WebSource[] | undefined
  onRelire(p: Proposal): void
  onEcarter(p: Proposal): void
}

/**
 * Un long texte collé, montré comme une pièce jointe (comme ChatGPT) : son nom, sa taille, et son texte à l'ouverture. Dans le
 * composeur, un bouton la retire. Dans l'historique, elle se lit seulement. Elle garde son aperçu ouvert chez elle.
 */
function PieceJointe({ attachment, onRetirer }: { attachment: PromptAttachment; onRetirer?: () => void }) {
  const [ouvert, setOuvert] = useState(false)
  return (
    <span className="piece-jointe">
      <button type="button" className="piece-jointe-ouvrir" onClick={() => setOuvert(true)} aria-haspopup="dialog" aria-label={`Voir ${attachment.name}`}>
        <FileText aria-hidden="true" />
        <span className="piece-jointe-nom">{attachment.name}</span>
        <span className="piece-jointe-taille">{num(attachment.text.length)} caractères</span>
      </button>
      {onRetirer ? <IconButton className="piece-jointe-retirer" size="s" label={`Retirer ${attachment.name}`} icon={<X aria-hidden="true" />} onClick={onRetirer} /> : null}
      {ouvert ? (
        <Modal title={attachment.name} size="l" onClose={() => setOuvert(false)}>
          <pre className="piece-jointe-texte">{attachment.text}</pre>
        </Modal>
      ) : null}
    </span>
  )
}

/** Un tour de parole : la marge de 48 px (« Toi », ou la flamme de Prométhée), puis le texte. Mémorisé (B-plan P4). */
const Tour = memo(function Tour({ message, enFlux, flamme, live, enTete, occupe, frais, sources, onRelire, onEcarter }: TourProps) {
  if (message.role === 'user') {
    return (
      <div className="cerveau-tour" data-qui="toi">
        <span className="cerveau-marge cerveau-toi">Toi</span>
        <div className="cerveau-question-bloc">
          {message.content ? <p className="cerveau-question">{message.content}</p> : null}
          {message.attachments && message.attachments.length > 0 ? (
            <ul className="piece-jointe-liste" aria-label="Pièces jointes">
              {message.attachments.map((a, i) => (
                <li key={i}>
                  <PieceJointe attachment={a} />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    )
  }
  const attend = enFlux && !message.content && !message.proposal && !message.error && !message.search && !message.recall
  // Une recherche web en cours : la flamme vacille comme avant le premier jeton.
  const cherche = enFlux && message.search?.state === 'running'
  const stats = message.stats && message.stats.tokens > 0 ? message.stats : null
  return (
    <div className="cerveau-tour" data-qui="modele" aria-busy={enFlux ? true : undefined}>
      <span className="cerveau-marge">
        {flamme ? <Flame animated={attend || cherche} className="cerveau-flamme" /> : null}
        <span className="sr">Prométhée</span>
      </span>
      <div className="cerveau-reponse">
        {attend ? <p className="cerveau-attente">Réflexion du modèle</p> : null}
        {message.search ? <RechercheWeb search={message.search} enFlux={enFlux} /> : null}
        {message.recall ? <RappelDuSavoir recall={message.recall} /> : null}
        {message.content ? <Markdown source={message.content} curseur={enFlux && !message.proposal && !stats} sources={sources} /> : null}
        {message.proposal ? <Proposition proposal={message.proposal} live={live} enTete={enTete} occupe={occupe} frais={frais} onRelire={onRelire} onEcarter={onEcarter} /> : null}
        {message.unverified && message.unverified.length > 0 ? (
          <Message issue="a-toi" word="À vérifier">
            Ces valeurs n’apparaissent dans aucune sortie de commande, le modèle a pu les inventer{'\u00a0'}: <span className="cerveau-litteral">{message.unverified.join(', ')}</span>
          </Message>
        ) : null}
        {message.error ? (
          message.error === REPONSE_INTERROMPUE ? (
            <Message issue={ARRETEE_PAR_TOI.kind} word={ARRETEE_PAR_TOI.mot}>
              Tu as arrêté la réponse.
            </Message>
          ) : (
            <Message issue="echec" word="Échec">
              {message.error}
            </Message>
          )
        ) : null}
        {stats ? (
          <p className="cerveau-stats">
            {message.model} · {num(stats.tokens)} tokens · {num(stats.tokensPerSec)} tokens/s · {duration(stats.totalMs)}
          </p>
        ) : null}
      </div>
    </div>
  )
})

// ------------------------------------------------------------------ La page

export default function BrainPage() {
  const { status, refresh } = useStatus()
  const { report } = useConnection()
  const toast = useToast()
  const list = useLoad<{ conversations: ConversationSummary[] }>('/api/brain/conversations')
  const tui = useLoad<{ sessions: TuiSession[] }>('/api/tui/sessions')
  const recharger = list.reload
  const [cwd, setCwd] = useState('')
  const [current, setCurrent] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [streamingId, setStreamingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [live, setLive] = useState<Record<string, string>>({})
  const [text, setText] = useState('')
  const [attachments, setAttachments] = useState<PromptAttachment[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  // Les calques restent montés le temps de leur sortie (MVT 8) : l'objet est gardé, `…Ouvert` dit s'il attend.
  const [dialogue, setDialogue] = useState<{ proposal: Proposal; preview: PreviewAConfirmer } | null>(null)
  const [ouvert, setOuvert] = useState(false)
  const [aSupprimer, setASupprimer] = useState<ConversationSummary | null>(null)
  const [suppressionOuverte, setSuppressionOuverte] = useState(false)
  const [suppression, setSuppression] = useState(false)
  const [choix, setChoix] = useState('')
  const [choixOuvert, setChoixOuvert] = useState(false)
  const [changement, setChangement] = useState(false)
  const [session, setSession] = useState<TuiSession | null>(null)
  const [sessionOuverte, setSessionOuverte] = useState(false)
  const [volet, setVolet] = useState(false)
  const page = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const courant = useRef<HTMLButtonElement>(null)
  const stick = useRef(true)
  const auChamp = useRef(false)
  // Les refus arrivés pendant cette visite : seuls eux retombent (MVT 16).
  const fraiches = useRef(new Set<string>())
  const poste = useRef<HTMLDivElement>(null)
  const large = useColonne(page)
  // L'indication des touches dans le champ, quand elle y tient sur une ligne (à 1024 de large, le poste fait 466 px : non).
  const aideVisible = useColonne(poste)
  const pasEtroit = useAuMoins(SEUILS_FENETRE_REM.etroit)
  const dansLaBarre = useActionDeBarre()
  const aideDuChamp = useId()

  const ollamaDown = status !== null && !status.ollama.available
  const noModel = status !== null && status.ollama.available && status.models.installed.length === 0
  const ready = status !== null && status.ollama.available && status.models.installed.length > 0

  // Le dossier où le modèle lance ses commandes (le dossier par défaut du moteur, server/brain/brain.ts) : la confirmation le montre.
  useEffect(() => {
    api<{ cwd: string }>('GET', '/api/engine/cwd')
      .then((r) => setCwd(r.cwd))
      .catch(() => setCwd(''))
  }, [])

  // Focus sur le champ dès qu'il s'active (UX 4.3, critère 22).
  useEffect(() => {
    if (ready) composer.current?.focus()
  }, [ready])

  // Un calque fermé a rendu le focus à ce qui l'avait avant lui : on le rend au champ quand l'action l'a fait disparaître.
  useEffect(() => {
    if (!ouvert && !volet && !suppressionOuverte && auChamp.current) {
      auChamp.current = false
      composer.current?.focus()
    }
  }, [ouvert, volet, suppressionOuverte])

  // Le volet n'existe pas en mise en page large.
  useEffect(() => {
    if (large) setVolet(false)
  }, [large])

  // Le fil suit la réponse, sauf si tu es remonté pour lire (MVT 19).
  useEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [messages, live])

  const open = useCallback(
    async (id: string) => {
      setLoadError(null)
      try {
        const conversation = await api<Conversation>('GET', `/api/brain/conversations/${id}`)
        stick.current = true
        fraiches.current.clear()
        setCurrent(id)
        setMessages(conversation.messages)
        setLive({})
      } catch (err) {
        report(err)
        setLoadError(errorMessage(err))
      }
    },
    [report],
  )

  const onEvent = useCallback((event: BrainEvent) => {
    switch (event.type) {
      case 'message':
        setMessages((all) => (all.some((m) => m.id === event.message.id) ? all.map((m) => (m.id === event.message.id ? event.message : m)) : [...all, event.message]))
        if (event.message.role === 'assistant') setStreamingId(event.message.id)
        // Ta question est enregistrée : une nouvelle conversation prend son titre, la liste la montre tout de suite.
        else if (event.message.role === 'user') recharger()
        break
      case 'token':
        setMessages((all) => all.map((m) => (m.id === event.messageId ? { ...m, content: m.content + event.text } : m)))
        break
      case 'proposal':
        if (event.proposal.status === 'refused') fraiches.current.add(event.proposal.id)
        setMessages((all) => all.map((m) => (m.id === event.messageId ? { ...m, proposal: event.proposal } : m)))
        break
      case 'exec':
        if (event.event.type === 'out') {
          const chunk = event.event.text
          setLive((all) => ({ ...all, [event.proposalId]: ((all[event.proposalId] ?? '') + chunk).slice(-60_000) }))
        }
        break
      case 'stats':
        setMessages((all) => all.map((m) => (m.id === event.messageId ? { ...m, stats: event.stats } : m)))
        break
      case 'search':
        setMessages((all) => all.map((m) => (m.id === event.messageId ? { ...m, search: event.search } : m)))
        break
      case 'recall':
        setMessages((all) => all.map((m) => (m.id === event.messageId ? { ...m, recall: event.recall } : m)))
        break
      case 'error':
      case 'done':
        break
    }
  }, [recharger])

  /** Un échange avec le serveur. La flamme du menu vacille pendant ce temps (MVT 18), l'état est relu à la fin. */
  const stream = useCallback(
    async (conversation: string, path: string, body: unknown) => {
      setBusy(true)
      const finActivite = commencerActivite()
      try {
        await apiStream<BrainEvent>(path, body, onEvent)
      } catch (err) {
        report(err)
        toast('erreur', 'Le cerveau n’a pas pu répondre', errorMessage(err))
        // Le serveur a pu changer la proposition (délai dépassé) : la conversation est relue telle qu'il la garde.
        void open(conversation)
      } finally {
        finActivite()
        setBusy(false)
        setStreamingId(null)
        recharger()
      }
    },
    [onEvent, report, toast, open, recharger],
  )

  const send = useCallback(
    async (raw: string, joints: PromptAttachment[]) => {
      const content = raw.trim()
      if ((!content && joints.length === 0) || busy || !ready) return
      if (content.length + joints.reduce((n, a) => n + a.text.length, 0) > MAX_MESSAGE_CHARS) {
        toast('erreur', 'Message trop long', `Texte et pièces jointes réunis, ${MAX_MESSAGE_CHARS} caractères au plus.`)
        return
      }
      setText('')
      setAttachments([])
      // Envoyé par le bouton : il s'éteint avec le champ vide et perdrait le focus. Le champ le reprend.
      composer.current?.focus()
      stick.current = true
      let id = current
      if (!id) {
        try {
          const created = await api<Conversation>('POST', '/api/brain/conversations', {})
          id = created.id
          fraiches.current.clear()
          setCurrent(id)
          setMessages([])
          setLive({})
        } catch (err) {
          report(err)
          setText(raw)
          setAttachments(joints)
          toast('erreur', 'Conversation impossible à créer', errorMessage(err))
          return
        }
      }
      // Comme le serveur à l'envoi (server/brain/brain.ts) : une proposition qui attendait expire, sans attendre de relire.
      setMessages((all) => all.map((m) => (m.proposal?.status === 'pending' || m.proposal?.status === 'running' ? { ...m, proposal: { ...m.proposal, status: 'expired', ticket: null } } : m)))
      await stream(id, `/api/brain/conversations/${id}/send`, { text: content, ...(joints.length > 0 ? { attachments: joints } : {}) })
    },
    [busy, ready, current, report, stream, toast],
  )

  const decide = useCallback(
    async (proposal: Proposal, decision: 'approve' | 'deny', acknowledge = false) => {
      if (!current) return
      stick.current = true
      await stream(current, `/api/brain/conversations/${current}/decision`, { proposalId: proposal.id, decision, acknowledge })
    },
    [current, stream],
  )

  /** « Relire et exécuter » : la confirmation commune, avec ce que la politique a vu à la proposition. Rien ne part d'ici. */
  const relire = useCallback(
    (proposal: Proposal) => {
      if (!proposal.ticket) return
      const preview = { ticket: proposal.ticket, command: proposal.command, cwd, verdict: proposal.verdict, expiresAt: null }
      if (!aConfirmer(preview)) return
      setDialogue({ proposal, preview })
      setOuvert(true)
    },
    [cwd],
  )

  /** « Écarter » : ta décision, le modèle en est informé et conclut. Le bouton disparaît : le focus va au champ. */
  const ecarter = useCallback(
    (proposal: Proposal) => {
      composer.current?.focus()
      void decide(proposal, 'deny')
    },
    [decide],
  )

  const stop = async (): Promise<void> => {
    if (!current) return
    // « Arrêter » redevient « Envoyer », éteint tant que le champ est vide : le focus va au champ.
    composer.current?.focus()
    try {
      await api('POST', `/api/brain/conversations/${current}/stop`)
    } catch (err) {
      toast('erreur', 'Arrêt impossible', errorMessage(err))
    }
  }

  const nouvelle = (): void => {
    fraiches.current.clear()
    setCurrent(null)
    setMessages([])
    setLive({})
    setLoadError(null)
    if (volet) {
      auChamp.current = true
      setVolet(false)
    } else composer.current?.focus()
  }

  const ouvrir = (id: string): void => {
    void open(id)
    if (volet) {
      auChamp.current = true
      setVolet(false)
    }
  }

  const supprimer = async (): Promise<void> => {
    if (!aSupprimer) return
    setSuppression(true)
    try {
      await api('DELETE', `/api/brain/conversations/${aSupprimer.id}`)
      if (aSupprimer.id === current) {
        setCurrent(null)
        setMessages([])
        setLive({})
      }
      toast('ok', 'Conversation supprimée', aSupprimer.title)
      recharger()
    } catch (err) {
      toast('erreur', 'Suppression impossible', errorMessage(err))
    } finally {
      setSuppression(false)
      auChamp.current = true
      setSuppressionOuverte(false)
    }
  }

  const changerDeModele = async (): Promise<void> => {
    setChangement(true)
    try {
      await api('PUT', '/api/settings', { model: choix })
      refresh()
      toast('ok', 'Modèle changé', `${choix} répondra à tes prochains messages.`)
    } catch (err) {
      toast('erreur', 'Changement de modèle impossible', errorMessage(err))
    } finally {
      setChangement(false)
      setChoixOuvert(false)
    }
  }

  /** Une suggestion remplit le champ, comme un exemple du terminal (UX I5) : rien ne part sans Entrée. */
  const remplir = (suggestion: string): void => {
    setText(suggestion)
    composer.current?.focus()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void send(text, attachments)
    }
  }

  /** Un collage plus long que le seuil devient une pièce jointe (comme ChatGPT) au lieu de remplir le champ. */
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>): void => {
    const colle = e.clipboardData.getData('text') || e.clipboardData.getData('text/plain')
    if (colle.length < SEUIL_PIECE_JOINTE) return
    e.preventDefault()
    setAttachments((liste) => {
      const n = liste.filter((a) => /^Texte collé( \d+)?\.txt$/.test(a.name)).length
      return [...liste, { name: n === 0 ? 'Texte collé.txt' : `Texte collé ${n + 1}.txt`, text: colle }]
    })
    toast('info', 'Texte collé en pièce jointe', 'Trop long pour le champ, il part avec ton message.')
  }
  const retirerPiece = (i: number): void => {
    setAttachments((liste) => liste.filter((_, k) => k !== i))
    composer.current?.focus()
  }
  const peutEnvoyer = ready && (text.trim().length > 0 || attachments.length > 0)

  // La proposition qui attend ta décision : la dernière, elle porte le feu (U3).
  const attente = [...messages].reverse().find((m) => m.proposal?.status === 'pending')?.proposal?.id ?? null
  const modeles = status && status.ollama.available && status.models.installed.length > 0 ? status.models : null
  const autoActif = (status?.fullCyber ?? false) && (status?.autoRun ?? false)
  // Le modèle doit parler et n'a encore rien envoyé : ni réponse en cours, ni commande qui attend ou qui tourne.
  const enAttente = busy && streamingId === null && !messages.some((m) => m.proposal?.status === 'pending' || m.proposal?.status === 'running')
  const charge = modeles?.loaded.some((m) => m.name === modeles.selected) ?? false
  // Une flamme dans le fil (critère 12) : sur le tour qui attend, sinon sur la dernière réponse.
  const derniereReponse = enAttente ? null : ([...messages].reverse().find((m) => m.role === 'assistant')?.id ?? null)
  // Les sources d'une recherche web, et les pages du savoir relues, valent pour les réponses de leur tour, jusqu'à ta question
  // suivante : leurs renvois [n] y sont des liens.
  const renvois = useMemo(() => {
    const parReponse = new Map<string, readonly WebSource[]>()
    let courantes: readonly WebSource[] = []
    for (const m of messages) {
      if (m.role === 'user') courantes = []
      else if (m.search || m.recall) courantes = sourcesCitables(m) ?? []
      else if (courantes.length > 0) parReponse.set(m.id, courantes)
    }
    return parReponse
  }, [messages])

  const conversations = (
    <Conversations
      rubrique={large}
      conversations={list.data?.conversations ?? null}
      chargement={list.loading}
      sessions={tui.data?.sessions ?? []}
      courante={current}
      occupe={busy}
      courant={courant}
      onNouvelle={nouvelle}
      onOuvrir={ouvrir}
      onSupprimer={(c) => {
        setASupprimer(c)
        setSuppressionOuverte(true)
      }}
      onSession={(s) => {
        setSession(s)
        setSessionOuverte(true)
      }}
    />
  )

  // Un seul bouton : dans la barre haute en forme étroite, dans l'en-tête sinon, et aucun quand la colonne est là. Dans la barre,
  // le mot seul : avec l'icône, il ne laisse que 52 px au nom de la page à 320 de large, qui en demande 55.
  const boutonConversations = large ? null : (
    <Button size={dansLaBarre ? undefined : 's'} icon={dansLaBarre ? undefined : <MessagesSquare aria-hidden="true" />} className="cerveau-ouvrir" aria-haspopup="dialog" aria-expanded={volet} onClick={() => setVolet(true)}>
      Conversations
    </Button>
  )

  return (
    <div className="vue cerveau-vue">
      <div ref={page} className="vue-contenu cerveau-page">
        <ActionDeBarre>{boutonConversations}</ActionDeBarre>
        {dansLaBarre ? (
          <h1 className="t-titre-2 sr" tabIndex={-1}>
            Cerveau
          </h1>
        ) : (
          <header className="cerveau-entete">
            <h1 className="t-titre-2 cerveau-titre" tabIndex={-1}>
              Cerveau
            </h1>
            <p className="cerveau-moteur">{status?.ollama.available ? `Ollama${status.ollama.version ? ` ${status.ollama.version}` : ''}, sur ta machine` : null}</p>
            {boutonConversations}
          </header>
        )}

        {ollamaDown ? (
          <ErrorBlock
            message={
              <>
                Ollama ne répond pas sur <span className="cerveau-litteral">{status.ollama.baseUrl}</span>. Lance-le (l’application Ollama, ou <Ps code="ollama serve" />
                ), la page se mettra à jour seule.
              </>
            }
            onRetry={refresh}
          />
        ) : null}
        {noModel ? (
          <Message issue="a-toi" word="Aucun modèle">
            Installe un modèle dans Ollama, par exemple avec <Ps code="ollama pull qwen3.5:4b" />, ou crée «{'\u00a0'}promethee{'\u00a0'}» à partir de son Modelfile.
          </Message>
        ) : null}

        <div className="cerveau-corps">
          {large ? (
            <aside className="cerveau-colonne" aria-label="Conversations">
              {conversations}
            </aside>
          ) : null}

          <div ref={poste} className="cerveau-poste">
            {modeles ? (
              <LigneDuModele
                modeles={modeles}
                occupe={busy}
                fullCyber={status?.fullCyber ?? false}
                auto={(status?.fullCyber ?? false) && (status?.autoRun ?? false)}
                onChanger={() => {
                  setChoix(modeles.selected ?? modeles.installed[0]?.name ?? '')
                  setChoixOuvert(true)
                }}
              />
            ) : status === null ? (
              <p className="cerveau-modele-ligne">
                <Skeleton signs={16} />
              </p>
            ) : (
              <span />
            )}

            <div
              ref={scroller}
              className="cerveau-fil"
              role="log"
              aria-label="Fil de la conversation"
              onScroll={(e) => {
                const el = e.currentTarget
                stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
              }}
            >
              {loadError ? <ErrorBlock message={loadError} /> : null}
              {messages.length === 0 && !loadError ? (
                <div className="cerveau-accueil">
                  <p className="cerveau-accueil-phrase">
                    Pose une question à Prométhée. Sur ta machine, il peut proposer une commande{'\u00a0'}: tu la relis, puis tu l’exécutes ou tu l’écartes. Une question de cours reçoit une réponse directe.
                  </p>
                  {ready ? (
                    <ul className="cerveau-suggestions" aria-label="Exemples de questions">
                      {SUGGESTIONS.map((s) => (
                        <li key={s}>
                          <button type="button" className="cerveau-suggestion" onClick={() => remplir(s)}>
                            {fr(s)}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
              {messages.map((m) => (
                <Tour
                  key={m.id}
                  message={m}
                  enFlux={busy && m.id === streamingId}
                  flamme={m.id === derniereReponse}
                  live={m.proposal ? live[m.proposal.id] : undefined}
                  enTete={m.proposal !== undefined && m.proposal.id === attente}
                  occupe={busy}
                  frais={m.proposal !== undefined && fraiches.current.has(m.proposal.id)}
                  sources={renvois.get(m.id)}
                  onRelire={relire}
                  onEcarter={ecarter}
                />
              ))}
              {enAttente ? <AttenteDuModele charge={charge} /> : null}
            </div>

            {attachments.length > 0 ? (
              <ul className="piece-jointe-liste piece-jointe-composeur" aria-label="Pièces jointes à envoyer">
                {attachments.map((a, i) => (
                  <li key={i}>
                    <PieceJointe attachment={a} onRetirer={() => retirerPiece(i)} />
                  </li>
                ))}
              </ul>
            ) : null}

            {/* Un appui sur le bord de la rangée donne le focus au champ, comme au terminal. */}
            <div
              className="cerveau-saisie"
              onClick={(e) => {
                if (!(e.target as Element).closest('button, textarea')) composer.current?.focus()
              }}
            >
              <Textarea
                ref={composer}
                className="cerveau-champ"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={onKeyDown}
                onPaste={onPaste}
                rows={Math.min(6, Math.max(1, text.split('\n').length))}
                placeholder={ready ? (autoActif ? 'Ton but. Prométhée exécutera les commandes autorisées jusqu’à l’atteindre.' : aideVisible ? `Ta question. ${AIDE_DU_CHAMP}` : 'Ta question') : status === null ? 'Connexion au modèle…' : 'Le cerveau n’est pas disponible.'}
                disabled={!ready}
                aria-label="Message pour Prométhée"
                aria-describedby={ready && !aideVisible ? aideDuChamp : undefined}
                enterKeyHint="send"
              />
              {/* Quand le champ ne montre que « Ta question », les touches restent dites au lecteur d'écran. */}
              {ready && !aideVisible ? (
                <span id={aideDuChamp} hidden>
                  {AIDE_DU_CHAMP}
                </span>
              ) : null}
              {busy ? (
                <Button className="cerveau-envoyer" icon={<CircleStop aria-hidden="true" />} onClick={() => void stop()}>
                  <span className="cerveau-envoyer-mot">Arrêter</span>
                </Button>
              ) : (
                <Button className="cerveau-envoyer" variant={attente ? 'contour' : 'feu'} icon={<Send aria-hidden="true" />} onClick={() => void send(text, attachments)} disabled={!peutEnvoyer}>
                  <span className="cerveau-envoyer-mot">Envoyer</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      {large ? null : (
        <Volet side={pasEtroit ? 'gauche' : 'bas'} title="Conversations" open={volet} onClose={() => setVolet(false)} initialFocus={courant}>
          {conversations}
        </Volet>
      )}

      {dialogue ? (
        <CommandConfirm
          open={ouvert}
          preview={dialogue.preview}
          origine="modele"
          explication={dialogue.proposal.explanation || undefined}
          onCancel={() => setOuvert(false)}
          onConfirm={(acquitte) => {
            auChamp.current = true
            setOuvert(false)
            void decide(dialogue.proposal, 'approve', acquitte)
          }}
        />
      ) : null}

      {aSupprimer ? (
        <ConfirmDialog
          open={suppressionOuverte}
          title="Supprimer cette conversation ?"
          tone="danger"
          confirmLabel="Supprimer"
          confirmIcon={<Trash2 aria-hidden="true" />}
          busy={suppression}
          onConfirm={() => void supprimer()}
          onCancel={() => setSuppressionOuverte(false)}
        >
          <p className="cerveau-objet">
            « {aSupprimer.title} », {plural(aSupprimer.count, 'message', 'messages')}, {ago(aSupprimer.updatedAt)}.
          </p>
          <p>Ses messages sont effacés du disque. Le journal garde les lignes de ses réponses et de ses commandes.</p>
        </ConfirmDialog>
      ) : null}

      {modeles ? (
        <ConfirmDialog
          open={choixOuvert}
          title="Changer de modèle ?"
          confirmLabel="Changer de modèle"
          confirmIcon={<Brain aria-hidden="true" />}
          busy={changement}
          confirmDisabled={choix === modeles.selected}
          initialFocus="field"
          onConfirm={() => void changerDeModele()}
          onCancel={() => setChoixOuvert(false)}
        >
          <Field label="Modèle">
            <Select value={choix} onChange={(e) => setChoix(e.target.value)}>
              {modeles.installed.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.name}
                </option>
              ))}
            </Select>
          </Field>
          <p>Le modèle choisi répondra à tes prochains messages, dans toutes les conversations. Le même réglage est dans Réglages.</p>
        </ConfirmDialog>
      ) : null}

      {session ? (
        <Modal
          open={sessionOuverte}
          title={session.title}
          litteraux={[session.title]}
          subtitle={`Session de la TUI, ${session.model}${session.updated ? `, ${ago(session.updated)}` : ''}`}
          onClose={() => setSessionOuverte(false)}
          footer={<Button onClick={() => setSessionOuverte(false)}>Fermer</Button>}
        >
          <div className="cerveau-session">
            <p className="cerveau-litteral">{session.cwd}</p>
            {session.summary ? <Markdown source={session.summary} /> : <p>Cette session n’a pas de résumé enregistré.</p>}
            <p className="phrase-note">
              Pour la reprendre, lance <Ps code="prmt -r" /> dans un terminal. La console ne fait que lire ces sessions.
            </p>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
