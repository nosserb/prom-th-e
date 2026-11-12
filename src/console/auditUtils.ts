import type { Finding, Severity } from '@shared/types.ts'

export function countBySeverity(findings: readonly Finding[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
  for (const f of findings) counts[f.severity]++
  return counts
}

/** Nombre de constats à corriger (tout sauf les simples informations). */
export const actionable = (counts: Record<Severity, number>): number => counts.critical + counts.high + counts.medium + counts.low
