/**
 * Traduction des états du produit vers les signaux de l'interface (B-plan 1.4, ARB 2.1).
 * Deux signaux qui ne se mélangent jamais (décision 9) : le niveau d'une commande (icône et mot, composant Level) et l'issue
 * d'une opération (carré et mot, composant Issue). Un ton n'est qu'une couleur de rôle : il ne porte aucun sens sans son mot.
 */
import type { CatalogLevel, ExecSummary, JournalEntry, JournalOutcome, Proposal, ProposalStatus, RiskLevel, WebSearch } from '@shared/types.ts'

/** Les quatre tons d'ARB 2.1. L'or n'est pas un ton. */
export type Ton = 'sur' | 'attention' | 'danger' | 'eteint'

/** Issue d'une opération : la forme du carré et sa couleur en dépendent (ARB 2.1, tableau des issues). */
export type IssueKind = 'en-cours' | 'a-toi' | 'reussie' | 'echec' | 'refusee' | 'neutre'

export const TON_DU_NIVEAU: Record<CatalogLevel, Ton> = { read: 'sur', sensitive: 'attention', destructive: 'danger', forbidden: 'danger' }

export const TON_DE_L_ISSUE: Record<IssueKind, Ton> = { 'en-cours': 'attention', 'a-toi': 'attention', reussie: 'sur', echec: 'danger', refusee: 'danger', neutre: 'eteint' }

/**
 * Niveau d'une commande vue par la politique. `denied` n'est pas un niveau : c'est un refus, qui se montre par l'issue « refusee ».
 * Le rendre en niveau fondrait les deux signaux.
 */
export function niveauDuRisque(level: RiskLevel): CatalogLevel | null {
  return level === 'denied' ? null : level
}

/**
 * Les mots d'une issue, et eux seuls (UX C11, CD partie 4) : une page ne les écrit pas, elle les prend ici. Le mot commence par
 * une capitale, sauf le littéral « code N ». La durée ou le code s'ajoute après une virgule (`Issue`, prop `detail`).
 */
export type MotDIssue =
  | 'En cours'
  | 'À confirmer'
  | 'Réussie'
  | 'Échec'
  | 'Refusée'
  | 'Annulée'
  | 'Arrêtée'
  | 'Écartée par toi'
  | 'Expirée'
  | 'Délai dépassé'
  | typeof EXPOSEE.mot
  | `Échec, code ${number}`
  | 'Réussie, code 0'

/** Le mot d'une issue quand la page n'en donne pas d'autre. `neutre` vaut « Annulée » : « Écartée par toi » et « Expirée » se demandent. */
export const MOT_DE_L_ISSUE: Record<IssueKind, MotDIssue> = {
  'en-cours': 'En cours',
  'a-toi': 'À confirmer',
  reussie: 'Réussie',
  echec: 'Échec',
  refusee: 'Refusée',
  neutre: 'Annulée',
}

/** Une issue et son mot. Le mot est toujours en texte principal, la marque porte la couleur (CD, décision 4). */
export interface IssueEtMot {
  kind: IssueKind
  mot: MotDIssue
}

/** `info` n'est pas une issue (CD, partie 4) : ni marque ni mot, c'est le titre de l'entrée qui dit ce qui s'est passé. */
const ISSUE_DE_L_ENTREE: Record<Exclude<JournalOutcome, 'info'>, IssueEtMot> = {
  ok: { kind: 'reussie', mot: 'Réussie' },
  error: { kind: 'echec', mot: 'Échec' },
  refused: { kind: 'refusee', mot: 'Refusée' },
  cancelled: { kind: 'neutre', mot: 'Annulée' },
}

/**
 * Le serveur écoute au-delà de cette machine : il n'a pas été lancé comme livré (CD, C-arbitrage-P2-P9 §3). C'est la ligne qui
 * le signale dans les choses à traiter du tableau de bord. Le mot n'est écrit qu'ici : `MotDIssue` le lit, le changer ici le
 * change partout.
 */
export const EXPOSEE = { kind: 'a-toi', mot: 'Exposée' } as const satisfies { kind: IssueKind; mot: string }

/** Ton refus d'une proposition du modèle : ta décision, rien n'a tourné. La famille d'« Annulée », jamais le rouge (CD, décision 5). */
export const ECARTEE_PAR_TOI: IssueEtMot = { kind: 'neutre', mot: 'Écartée par toi' }

/** Une réponse du modèle que tu as arrêtée pendant qu'il l'écrivait : ton geste, pas un échec. La famille d'« Annulée », en neutre. */
export const ARRETEE_PAR_TOI: IssueEtMot = { kind: 'neutre', mot: 'Arrêtée' }

/**
 * Issue d'une entrée du journal. Le serveur écrit `outcome: 'refused'` dans deux cas qui ne se ressemblent pas (UX C9) :
 * un refus de la politique (`kind: 'refusal'`, engine.ts) et ton refus d'une proposition du modèle (`kind: 'ai'`, brain.ts).
 * Le premier est « Refusée », en rouge. Le second est « Écartée par toi », neutre.
 * `null` pour une entrée `info` (réglages modifiés, cible ajoutée, serveur démarré) : la cellule reste vide.
 */
export function issueDuJournal(entree: Pick<JournalEntry, 'kind' | 'outcome'>): IssueEtMot | null {
  if (entree.outcome === 'info') return null
  if (entree.kind === 'ai' && entree.outcome === 'refused') return ECARTEE_PAR_TOI
  return ISSUE_DE_L_ENTREE[entree.outcome]
}

/**
 * Issue d'une proposition du modèle. Attention au vocabulaire du serveur : `refused` est le refus de la politique, `denied` le
 * tien, le contraire de `RiskLevel` où `denied` est la politique. `done` n'est pas ici : son issue est celle de la fin de la
 * commande (`issueDeLaProposition`).
 */
export const ISSUE_DE_LA_PROPOSITION: Record<Exclude<ProposalStatus, 'done'>, IssueEtMot> = {
  pending: { kind: 'a-toi', mot: 'À confirmer' },
  refused: { kind: 'refusee', mot: 'Refusée' },
  denied: ECARTEE_PAR_TOI,
  running: { kind: 'en-cours', mot: 'En cours' },
  failed: { kind: 'echec', mot: 'Échec' },
  expired: { kind: 'neutre', mot: 'Expirée' },
}

/**
 * `done` sans résultat : « Réussie ». Le serveur ne pose `done` que pour un code de sortie 0 (brain.ts) : l'issue est connue, seul le
 * littéral manque. « Terminée » dirait la fin, pas l'issue (CD, partie 4).
 */
export function issueDeLaProposition(proposition: Pick<Proposal, 'status' | 'result'>): IssueEtMot {
  if (proposition.status !== 'done') return ISSUE_DE_LA_PROPOSITION[proposition.status]
  return proposition.result ? issueDeLaFin(proposition.result) : { kind: 'reussie', mot: 'Réussie' }
}

/**
 * Fin d'une commande : l'issue et son mot (« Réussie, code 0 », « Échec, code 1 », « Délai dépassé », « Annulée »). En niveaux de
 * gris, réussie et échec ont le même carré : le mot les sépare (CD, décision 17). Le code reste à côté du mot : il apprend
 * PowerShell (CD, J2). Le journal et le tableau de bord disent « Réussie » seul (issueDuJournal).
 */
export function issueDeLaFin(fin: Pick<ExecSummary, 'exitCode' | 'cancelled' | 'timedOut'>): IssueEtMot {
  if (fin.cancelled) return { kind: 'neutre', mot: 'Annulée' }
  if (fin.timedOut) return { kind: 'echec', mot: 'Délai dépassé' }
  if (fin.exitCode === null) return { kind: 'echec', mot: 'Échec' }
  return fin.exitCode === 0 ? { kind: 'reussie', mot: 'Réussie, code 0' } : { kind: 'echec', mot: `Échec, code ${fin.exitCode}` }
}

/** Le texte que le serveur écrit quand tu arrêtes une recherche web (server/brain/brain.ts) : ton geste, pas un échec. */
export const RECHERCHE_INTERROMPUE = 'Recherche interrompue.'

/**
 * Issue d'une recherche web du cerveau. `enFlux` : le tour qui la porte est en cours. Une recherche restée « running » hors de
 * son tour a été coupée (le serveur s'est arrêté pendant qu'elle tournait) : « Annulée ». Arrêtée par toi : « Arrêtée ».
 */
export function issueDeLaRecherche(recherche: Pick<WebSearch, 'state' | 'error'>, enFlux: boolean): IssueEtMot {
  if (recherche.state === 'running') return enFlux ? { kind: 'en-cours', mot: 'En cours' } : { kind: 'neutre', mot: 'Annulée' }
  if (recherche.state === 'done') return { kind: 'reussie', mot: 'Réussie' }
  return recherche.error === RECHERCHE_INTERROMPUE ? ARRETEE_PAR_TOI : { kind: 'echec', mot: 'Échec' }
}
