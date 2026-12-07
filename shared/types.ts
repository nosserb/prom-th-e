/**
 * Contrats partagés entre le serveur local et l'interface.
 * Des types, et une seule constante (SEVERITIES).
 */

// ------------------------------------------------------------------ Moteur d'exécution

/** Niveau de risque décidé par la politique pour une commande. */
export type RiskLevel = 'read' | 'sensitive' | 'denied'

export type CommandKind = 'Cmdlet' | 'Function' | 'Application' | 'ExternalScript' | 'Alias' | 'NotFound' | 'Dynamic' | 'Other'

export interface PolicyReason {
  /** Identifiant stable, utilisé par les tests et le journal. */
  code: string
  message: string
  /** block : refus. warn : à lire avant de confirmer. info : contexte. */
  severity: 'block' | 'warn' | 'info'
  /** Plancher : ce refus tient aussi en politique souple (destruction, cible hors périmètre, protections de Windows). */
  floor?: true
  /** Le constat seul, sans le renvoi vers un écran de la console (la TUI y ajoute ses propres commandes). */
  plain?: string
  /** Ce qu'il faudrait autoriser pour lever le refus : un nom de commande, ou un hôte. */
  subject?: string
}

/**
 * Politique de la TUI « prmt ». stricte : tout refus de la liste blanche est appliqué (comme la console).
 * souple : seuls les planchers refusent ; le reste est montré comme « hors politique » et demande une validation.
 */
export type PolicyMode = 'stricte' | 'souple'

/** read et sensitive : autorisée. outside : hors politique, à valider (souple seulement). refused : non exécutable. */
export type PolicyOutcome = 'read' | 'sensitive' | 'outside' | 'refused'

export interface CommandFinding {
  /** Nom tel que tapé. */
  name: string
  /** Nom réel après résolution des alias. */
  resolved: string | null
  kind: CommandKind
  /** Chemin de l'exécutable pour une application. */
  source: string | null
  level: RiskLevel
  /** Catégorie de la liste blanche (« réseau », « fichiers »…), ou raison du refus. */
  note: string
}

export interface Verdict {
  level: RiskLevel
  reasons: PolicyReason[]
  commands: CommandFinding[]
  /** Chemins qui seront écrits ou modifiés. */
  writes: string[]
  /** Hôtes contactés par la commande. */
  network: string[]
}

export interface Preview {
  /** Jeton à usage unique exigé pour exécuter. Absent si la commande est refusée. */
  ticket: string | null
  command: string
  cwd: string
  verdict: Verdict
  expiresAt: number | null
}

/** terminal et ai : la console web. audit : un module d'audit. tui : la TUI « prmt », qui tient son propre journal. */
export type ExecOrigin = 'terminal' | 'ai' | 'audit' | 'tui'

export type ExecEvent =
  | { type: 'start'; execId: string; startedAt: string }
  | { type: 'out'; stream: 'stdout' | 'stderr'; text: string }
  | { type: 'end'; exitCode: number | null; durationMs: number; cancelled: boolean; timedOut: boolean; truncated: boolean }
  | { type: 'error'; code: string; message: string }

export interface ExecSummary {
  exitCode: number | null
  durationMs: number
  cancelled: boolean
  timedOut: boolean
  truncated: boolean
  output: string
}

// ------------------------------------------------------------------ Journal

export type JournalKind = 'command' | 'refusal' | 'audit' | 'ai' | 'search' | 'scope' | 'settings' | 'security' | 'system'
export type JournalOutcome = 'ok' | 'error' | 'refused' | 'cancelled' | 'info'

export interface JournalEntry {
  id: string
  at: string
  kind: JournalKind
  outcome: JournalOutcome
  title: string
  detail?: string
  data?: Record<string, unknown>
}

// ------------------------------------------------------------------ Réglages et politique

export interface CustomCommand {
  name: string
  level: 'read' | 'sensitive'
}

export interface Settings {
  /** Modèle sélectionné pour le cerveau. null : aucun choisi. */
  model: string | null
  engine: {
    timeoutSec: number
    /** Mode de langage contraint de PowerShell pendant l'exécution. */
    constrainedLanguage: boolean
    /** Demander confirmation même pour une commande de lecture tapée dans le terminal. */
    confirmRead: boolean
    /** Dossiers dans lesquels les écritures sont permises. */
    roots: string[]
  }
  allowlist: {
    custom: CustomCommand[]
    /** Commandes destructrices explicitement débloquées. */
    unlocked: string[]
  }
  /**
   * Politique d'exécution. « stricte » : la liste blanche entière s'applique (défaut, comme la console l'a toujours fait).
   * « souple » : la liste blanche est désactivée — ce qu'elle refuserait d'ordinaire (commande hors liste, interpréteur,
   * type ou appel .NET, programme lancé par son chemin…) passe en « sensible » et demande ta validation au lieu d'être
   * refusé. Les planchers tiennent dans les deux modes : destruction, cible hors périmètre, protections de Windows,
   * chemins réseau, syntaxe. S'applique à la console ET au mode auto (en souple, le mode auto enchaîne aussi ces
   * commandes devenues sensibles). C'est le même mode « stricte/souple » que la TUI « prmt ».
   */
  policy: PolicyMode
  ollama: { baseUrl: string; replyTimeoutSec: number }
  /**
   * Recherche web par SearXNG, installé chez l'utilisateur (npm run searxng). enabled : le cerveau cherche de lui-même quand
   * une question le demande, et montre la requête et les sources. Coupée, aucune requête ne part, ni carte.
   */
  /** learn : après une recherche, lire en entier les meilleures pages et les retenir dans le savoir local (data/savoir.db). */
  search: { enabled: boolean; url: string; learn: boolean }
  /**
   * Mode full cyber : le modèle répond comme un assistant de sécurité offensive sans retenue (exploitation, payloads,
   * élévation de privilèges, post-exploitation, contournement de protections), pour un usage white hat autorisé. Ne change
   * que ce que le modèle explique, pas les protections d'exécution (liste blanche, confirmation, périmètre réseau).
   */
  fullCyber: boolean
  /**
   * Mode auto (effet seulement si fullCyber est actif) : à partir d'un but, le modèle exécute lui-même les commandes que la
   * politique autorise (lecture et sensible), les unes après les autres, sans validation à chaque fois, jusqu'à atteindre le
   * but ou la limite de pas. Les garde-fous durs tiennent : une commande destructrice, interdite ou hors périmètre n'est
   * jamais lancée automatiquement, elle est refusée comme d'habitude.
   */
  autoRun: boolean
}

export type CatalogLevel = 'read' | 'sensitive' | 'destructive' | 'forbidden'

export interface CatalogItem {
  name: string
  level: CatalogLevel
  category: string
  note: string
  /** Présent si la commande peut être débloquée : destructrice, ou dont certains arguments le sont (winget install). */
  unlocked?: boolean
  custom?: boolean
}

export interface ScopeTarget {
  id: string
  host: string
  note: string
  includeSubdomains: boolean
  attestedAt: string
}

// ------------------------------------------------------------------ Audits

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info'
export const SEVERITIES: readonly Severity[] = ['critical', 'high', 'medium', 'low', 'info']

export type ModuleId = 'surface' | 'ports' | 'headers' | 'tls' | 'web' | 'exposure' | 'config' | 'files'

export interface Finding {
  id: string
  severity: Severity
  title: string
  detail: string
  evidence?: string
  recommendation?: string
}

export interface AuditCheck {
  label: string
  status: 'pass' | 'fail' | 'warn' | 'info' | 'skip'
  value: string
}

export type ModuleInputKind = 'target' | 'url' | 'path' | 'none'

export interface ModuleField {
  key: string
  label: string
  help: string
  placeholder: string
  required: boolean
}

export interface ModuleInfo {
  id: ModuleId
  /** Lettre grecque : simple repère d'ordre dans la liste des modules. */
  letter: string
  title: string
  objective: string
  /** Ce que le module fait concrètement, et ce qu'il envoie sur le réseau. */
  perimeter: string
  /** Ce que contiennent les résultats. */
  results: string
  input: ModuleInputKind
  fields: ModuleField[]
  /** Commandes PowerShell exactes exécutées, pour les modules locaux. */
  commands?: string[]
}

export interface AuditRun {
  id: string
  module: ModuleId
  target: string
  startedAt: string
  durationMs: number
  status: 'done' | 'error'
  error?: string
  summary: string
  findings: Finding[]
  checks: AuditCheck[]
}

export type AuditEvent =
  | { type: 'progress'; label: string; done: number; total: number }
  | { type: 'result'; run: AuditRun }
  | { type: 'error'; code: string; message: string }

export interface AuditSummary {
  id: string
  module: ModuleId
  target: string
  startedAt: string
  durationMs: number
  status: 'done' | 'error'
  counts: Record<Severity, number>
}

// ------------------------------------------------------------------ Cerveau (IA locale)

export interface ModelInfo {
  name: string
  family: string
  parameterSize: string
  quantization: string
  contextLength: number | null
  sizeBytes: number
  capabilities: string[]
  modifiedAt: string
}

export interface LoadedModel {
  name: string
  sizeVram: number
  sizeTotal: number
  expiresAt: string | null
}

export type ProposalStatus = 'pending' | 'refused' | 'denied' | 'running' | 'done' | 'failed' | 'expired'

export interface Proposal {
  id: string
  command: string
  explanation: string
  verdict: Verdict
  status: ProposalStatus
  ticket: string | null
  result?: ExecSummary
}

export interface ReplyStats {
  tokens: number
  tokensPerSec: number
  totalMs: number
  loadMs: number
}

/** Un résultat de la recherche web. n : son numéro, celui que le modèle cite entre crochets ([1]). */
export interface WebSource {
  n: number
  title: string
  url: string
  snippet: string
  /** Moteurs qui l'ont donné, tels que SearXNG les nomme (« google cse », « brave »…). */
  engines: string[]
  publishedDate: string | null
}

/** Un lieu trouvé sur OpenStreetMap, pour la carte. bbox : [sud, nord, ouest, est], en degrés. */
export interface Place {
  name: string
  address: string | null
  lat: number
  lon: number
  bbox: [number, number, number, number] | null
  /** Lien vers la fiche OpenStreetMap du lieu. */
  osmUrl: string
  /** L'objet OpenStreetMap, « node/123 », « way/45 » ou « relation/6 », pour sa fiche. Absent des recherches plus anciennes. */
  osm?: string | null
  /** La ville du lieu si Photon la donne, pour chercher sa fiche. */
  city?: string | null
}

/** Un des points d'une carte à plusieurs lieux. osm : « node/123 », « way/45 » ou « relation/6 ». */
export interface MapPoint {
  name: string
  lat: number
  lon: number
  address: string | null
  osm: string
}

/**
 * Où Overpass cherche : dans une zone OpenStreetMap (id d'aire Overpass, boîte de secours), dans une boîte
 * [sud, nord, ouest, est], ou dans un rayon en mètres autour d'un point.
 */
export type ZoneSpec =
  | { kind: 'area'; id: number; bbox: [number, number, number, number] | null }
  | { kind: 'bbox'; bbox: [number, number, number, number] }
  | { kind: 'around'; lat: number; lon: number; radius: number }

/** La demande des points d'une carte à plusieurs lieux, que l'interface envoie à GET /api/map/places. */
export interface PlacesRequest {
  /** Le libellé d'une catégorie connue du serveur (server/search/categories.ts) : « hôtels ». */
  category: string
  where: ZoneSpec
}

/**
 * Une carte à plusieurs lieux : « tous les hôtels de Paris », « une pharmacie près de la cathédrale ». Le message ne porte
 * que la demande : les points se chargent à part (GET /api/map/places), pour que la réponse n'attende pas OpenStreetMap.
 */
export interface PlaceSet {
  /** La catégorie au pluriel, en minuscules : « hôtels », « pharmacies ». */
  label: string
  /** La zone : « Paris » (dans ses limites) ou « Tour Eiffel » (autour, dans un rayon). */
  zone: string
  mode: 'area' | 'around'
  /** Le rayon en mètres quand mode vaut « around », sinon null. */
  radius: number | null
  request: PlacesRequest
}

/** GET /api/map/places : total trouvé, et les points (MAX_POINTS au plus, total peut être plus grand). */
export interface PlacesResult {
  total: number
  points: MapPoint[]
}

/** D'où vient un morceau de fiche. label : « Wikipédia » ou le domaine du site ; via : le moteur (« Google »), s'il y en a un. */
export interface CardSource {
  label: string
  url: string
  via: string | null
}

/**
 * La fiche d'un lieu, ouverte d'un clic sur son point : GET /api/map/card. L'article Wikipédia du lieu s'il en a un, sinon
 * l'extrait et l'image trouvés par SearXNG. image.id se lit par GET /api/map/image/:id (jeton requis, comme les tuiles).
 * note : pourquoi la fiche est vide ou incomplète (SearXNG arrêté…), sinon null.
 */
export interface PlaceCard {
  name: string
  description: string | null
  descriptionSource: CardSource | null
  image: { id: string; source: CardSource } | null
  website: string | null
  note: string | null
}

/**
 * Une recherche web faite par le cerveau avant de répondre. Portée par un message de l'assistant sans texte, juste avant la
 * réponse. placeQuery : le lieu que le modèle a demandé à voir sur une carte ; place : ce qui a été trouvé (null : rien).
 */
export interface WebSearch {
  query: string
  state: 'running' | 'done' | 'failed'
  sources: WebSource[]
  placeQuery: string | null
  place: Place | null
  /** Plusieurs lieux d'une catégorie (« tous les hôtels de Paris ») : alors place reste null. Absent des recherches plus anciennes. */
  places?: PlaceSet | null
  /** Pourquoi la carte des lieux manque (zone introuvable, Overpass injoignable…), sinon null. */
  placesNote?: string | null
  error: string | null
  durationMs: number | null
  /** Les meilleures pages des résultats, lues en entier et retenues dans le savoir local. Absent si l'apprentissage est coupé. */
  pages?: PageRead[]
  /** Les passages du savoir donnés au modèle pour sa réponse : pages lues à l'instant et pages retenues avant. */
  extracts?: KnowledgeExtract[]
}

/**
 * Un long texte collé dans le message, rangé à part pour ne pas encombrer la zone de saisie (comme un fichier joint). Son
 * contenu est donné au modèle à la suite du texte tapé, sous un en-tête qui le nomme.
 */
export interface PromptAttachment {
  /** Nom affiché, par exemple « Texte collé.txt ». */
  name: string
  text: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  at: string
  /** Pièces jointes d'un message de l'utilisateur : de longs textes collés, gardés hors du champ de saisie. */
  attachments?: PromptAttachment[]
  model?: string
  proposal?: Proposal
  search?: WebSearch
  /** Tour sans recherche web : ce que le modèle a relu dans son savoir avant de répondre (message sans texte, comme search). */
  recall?: Recall
  stats?: ReplyStats
  error?: string
  /** Adresses IP et nombres cités dans la réponse mais absents de toutes les sorties de commandes. */
  unverified?: string[]
}

export interface Conversation {
  id: string
  title: string
  model: string
  createdAt: string
  updatedAt: string
  messages: ChatMessage[]
}

export interface ConversationSummary {
  id: string
  title: string
  model: string
  updatedAt: string
  count: number
}

export type BrainEvent =
  | { type: 'message'; message: ChatMessage }
  | { type: 'token'; messageId: string; text: string }
  | { type: 'proposal'; messageId: string; proposal: Proposal }
  | { type: 'exec'; proposalId: string; event: ExecEvent }
  | { type: 'stats'; messageId: string; stats: ReplyStats }
  | { type: 'search'; messageId: string; search: WebSearch }
  | { type: 'recall'; messageId: string; recall: Recall }
  | { type: 'done' }
  | { type: 'error'; code: string; message: string }

/** Session de la TUI « prmt », lue en lecture seule dans Documents\Promethee\sessions. */
export interface TuiSession {
  id: string
  title: string
  model: string
  cwd: string
  updated: string
  summary: string
}

// ------------------------------------------------------------------ Tableau de bord

export interface Alert {
  id: string
  at: string
  severity: Severity
  title: string
  detail: string
  source: 'policy' | 'audit' | 'guard' | 'system'
}

export interface DayStat {
  date: string
  executed: number
  failed: number
  refused: number
}

export interface PlatformStatus {
  server: {
    version: string
    startedAt: string
    listen: string
    dataDir: string
    /** Accès depuis le téléphone (Réglages, Téléphone) : ouvert ou non, ses adresses sur le réseau local, ses appareils appairés. */
    phone: { active: boolean; urls: string[]; devices: number }
  }
  /** La TUI « prmt ». linked : elle sait où trouver la politique de la console. lastAt et actions viennent de son journal. */
  tui: { linked: boolean; lastAt: string | null; actions: number }
  ollama: { available: boolean; version: string | null; latencyMs: number | null; error: string | null; baseUrl: string }
  models: { installed: ModelInfo[]; loaded: LoadedModel[]; selected: string | null }
  /** SearXNG : available vient de /healthz. Coupée dans les réglages, elle n'est pas interrogée (available false, error null). */
  search: { enabled: boolean; url: string; available: boolean; latencyMs: number | null; error: string | null }
  /** Mode full cyber actif (Réglages, Cerveau) : le modèle répond sans retenue sur l'offensif. L'interface le signale. */
  fullCyber: boolean
  /** Mode auto actif (seulement si fullCyber) : le modèle exécute lui-même les commandes autorisées jusqu'au but. */
  autoRun: boolean
  /** Politique d'exécution active : « stricte » (liste blanche entière) ou « souple » (liste blanche désactivée). L'interface le signale. */
  policyMode: PolicyMode
  engine: {
    available: boolean
    version: string | null
    codePage: number | null
    constrained: boolean
    running: number
    timeoutSec: number
    error: string | null
  }
  policy: Record<CatalogLevel, number> & { custom: number; targets: number }
  stats: {
    days: DayStat[]
    executed: number
    refused: number
    failed: number
    audits: number
    aiReplies: number
    /** Vitesse des dernières réponses du modèle, en tokens par seconde. */
    speeds: number[]
    findings: Record<Severity, number>
  }
  recent: JournalEntry[]
  alerts: Alert[]
  audits: { module: ModuleId; title: string; last: AuditSummary | null }[]
}

export interface ApiErrorBody {
  error: { code: string; message: string }
}

// ------------------------------------------------------------------ Téléphone

/**
 * Un téléphone appairé. Il joint la console par le réseau local, en HTTPS, avec un cookie d'appareil que le serveur lui a
 * remis à l'appairage (HttpOnly : la page ne le lit pas). Le serveur n'en garde que l'empreinte.
 */
export interface PhoneDevice {
  id: string
  /** Tiré du navigateur : « Chrome sur Android », « Safari sur iPhone »… */
  name: string
  pairedAt: string
  lastSeenAt: string | null
}

/** Code d'appairage à usage unique, valable 10 minutes. Cinq essais faux le grillent. */
export interface PhonePairing {
  /** 8 caractères sans ambiguïté (ni O, ni 0, ni I, ni 1, ni L), affichés « ABCD-EFGH ». */
  code: string
  expiresAt: string
  /** Adresse à ouvrir sur le téléphone, code compris dans l'ancre (#appairer=CODE) : il ne part jamais dans l'adresse demandée. */
  url: string
  /** QR code de url : des lignes de même longueur, « 1 » pour un module foncé. Sans la marge blanche, à ajouter (4 modules). */
  qr: string[]
}

/** GET /api/telephone, depuis le PC seulement. */
export interface PhoneState {
  active: boolean
  /** Adresses https du réseau local où la console répond au téléphone. Vide si l'accès est fermé ou n'a pas pu s'ouvrir. */
  urls: string[]
  port: number
  /** Empreinte SHA-256 du certificat, « AB:CD:… » (32 octets). null tant qu'aucun certificat n'existe. */
  fingerprint: string | null
  /** Pourquoi l'écoute n'a pas pu s'ouvrir (port pris, aucune adresse sur un réseau local). */
  error: string | null
  pairing: PhonePairing | null
  devices: PhoneDevice[]
}

/**
 * Réglages qui se changent sur le PC seulement : depuis le téléphone, la politique ne peut pas être élargie. Le serveur
 * refuse (403, pc_only) tout changement de ces champs venu du téléphone, l'interface les y montre désactivés.
 */
export const PC_ONLY_SETTINGS = ['engine.roots', 'engine.constrainedLanguage', 'engine.confirmRead', 'allowlist.custom', 'allowlist.unlocked', 'policy', 'ollama.baseUrl', 'search.url', 'fullCyber', 'autoRun'] as const
export type PcOnlySetting = (typeof PC_ONLY_SETTINGS)[number]

// ------------------------------------------------------------------ Savoir : les pages lues et retenues

/**
 * Une page de résultat lue en entier après une recherche. Le serveur la télécharge lui-même (https ou http, ports 80 et 443,
 * jamais une adresse de ton réseau), en extrait le texte et le range dans data/savoir.db.
 */
export interface PageRead {
  /** Numéro de la source dans la recherche. */
  n: number
  url: string
  /**
   * reading : en cours ; learned : lue et retenue ; known : déjà retenue il y a moins de 7 jours, pas relue ;
   * failed : illisible ou refusée, error dit pourquoi.
   */
  state: 'reading' | 'learned' | 'known' | 'failed'
  title: string | null
  /** Caractères de texte retenus (0 tant que la page n'est pas lue). */
  chars: number
  error: string | null
}

/** Un passage du savoir local donné au modèle, avec le numéro qu'il cite. */
export interface KnowledgeExtract {
  /** Numéro cité dans la réponse : celui de la source quand la page vient de cette recherche, sinon à la suite des sources. */
  n: number
  pageId: string
  url: string
  title: string
  host: string
  /** Quand la page a été lue. */
  learnedAt: string
  /** true : page lue pendant ce tour ; false : retenue lors d'une recherche précédente. */
  fresh: boolean
  /** Le passage tel que le modèle l'a reçu (1 200 caractères au plus). */
  text: string
}

/** Tour sans recherche web : les passages du savoir que le modèle a relus. Seulement quand ils collent à la question. */
export interface Recall {
  query: string
  extracts: KnowledgeExtract[]
}

/** Une page du savoir local (GET /api/savoir). */
export interface KnowledgePage {
  id: string
  url: string
  host: string
  title: string
  learnedAt: string
  /** Dernière fois qu'un de ses passages a été donné au modèle. */
  usedAt: string | null
  uses: number
  chars: number
  /** La requête de la recherche qui l'a fait lire. */
  query: string | null
}

/**
 * GET /api/savoir?q=…&limit=… : les pages, de la plus récemment lue ou utilisée à la plus ancienne (q filtre sur le titre,
 * l'adresse et le texte). total et chars portent sur tout le savoir, limit sur la liste rendue.
 * GET /api/savoir/:id → { page: KnowledgePage, text: string } ; DELETE /api/savoir/:id → { ok } ; DELETE /api/savoir → { removed }.
 */
export interface KnowledgeList {
  pages: KnowledgePage[]
  total: number
  chars: number
  /** Taille du fichier de la base, en octets. */
  bytes: number
}

