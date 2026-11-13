/**
 * Traduction des états du produit vers les signaux de l'interface (B-plan 1.4, ARB 2.1).
 * Deux signaux qui ne se mélangent jamais (décision 9) : le niveau d'une commande (icône et mot, composant Level) et l'issue
 * d'une opération (carré et mot, composant Issue). Un ton n'est qu'une couleur de rôle : il ne porte aucun sens sans son mot.
 */
import type { AuditCheck, CatalogLevel, ExecSummary, JournalOutcome, RiskLevel } from '@shared/types.ts'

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

export const ISSUE_DU_JOURNAL: Record<JournalOutcome, IssueKind> = { ok: 'reussie', error: 'echec', refused: 'refusee', cancelled: 'neutre', info: 'neutre' }

export const TON_DE_LA_VERIFICATION: Record<AuditCheck['status'], Ton> = { pass: 'sur', fail: 'danger', warn: 'attention', info: 'eteint', skip: 'eteint' }

/** Fin d'une commande : l'issue et son mot (« code 0 », « code 1 », « délai dépassé », « annulée »). */
export function issueDeLaFin(fin: Pick<ExecSummary, 'exitCode' | 'cancelled' | 'timedOut'>): { kind: IssueKind; mot: string } {
  if (fin.cancelled) return { kind: 'neutre', mot: 'annulée' }
  if (fin.timedOut) return { kind: 'echec', mot: 'délai dépassé' }
  if (fin.exitCode === null) return { kind: 'echec', mot: 'échec' }
  return { kind: fin.exitCode === 0 ? 'reussie' : 'echec', mot: `code ${fin.exitCode}` }
}
