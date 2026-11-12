/**
 * Politique de la TUI « prmt » : ce qu'elle fait d'un verdict selon son mode.
 *
 * La console web applique toujours la liste blanche entière. La TUI a un second mode, « souple », pour ce
 * que l'analyse ne sait pas vérifier (scripts, compilateurs, programmes lancés par leur chemin) : la
 * commande est alors montrée comme hors politique et tu la valides toi-même. Les planchers, eux,
 * refusent dans les deux modes.
 */
import type { PolicyMode, PolicyOutcome, PolicyReason, Verdict } from '../../shared/types.ts'

export interface Decision {
  outcome: PolicyOutcome
  /** Raisons qui refusent la commande (vide si elle est exécutable). */
  blocking: PolicyReason[]
}

export const isPolicyMode = (value: unknown): value is PolicyMode => value === 'stricte' || value === 'souple'

export function decide(verdict: Verdict, mode: PolicyMode): Decision {
  const blocks = verdict.reasons.filter((r) => r.severity === 'block')
  if (blocks.length === 0) return { outcome: verdict.level === 'read' ? 'read' : 'sensitive', blocking: [] }
  if (mode === 'stricte') return { outcome: 'refused', blocking: blocks }
  const floors = blocks.filter((r) => r.floor === true)
  return floors.length > 0 ? { outcome: 'refused', blocking: floors } : { outcome: 'outside', blocking: [] }
}
