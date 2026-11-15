/** Mise en forme : dates, durées, tailles, typographie française. */
import type { Severity } from '@shared/types.ts'

export const cx = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(' ')

/**
 * Espaces insécables avant : ; ! ? » et après «, espaces fines dans les milliers, et insécable entre un nombre et son unité
 * (relecture D, décision D1 : « 12 s », « 72 Ko », « 100 % »). Une lettre qui suit l'unité l'annule : « 3 sur 4 » reste libre.
 */
export const fr = (s: string): string => s.replace(/ ([:;!?»])/g, ' $1').replace(/« /g, '« ').replace(/(\d) (\d{3})(?!\d)/g, '$1 $2').replace(/(\d) (%|ms|s|min|h|j|o|Ko|Mo|Go|To|bits|tokens)(?![\p{L}\d])/gu, '$1\u00a0$2')

/** `fr` pour un contenu de primitive : une chaîne passe par `fr`, le reste (un nœud, un littéral en mono) reste tel quel. */
export const frTexte = <T,>(n: T): T => (typeof n === 'string' ? (fr(n) as T) : n)

const number = new Intl.NumberFormat('fr-FR')
export const num = (n: number): string => number.format(n)

export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 5) return 'à l’instant'
  if (s < 60) return `il y a ${s}\u00a0s`
  const m = Math.round(s / 60)
  if (m < 60) return `il y a ${m}\u00a0min`
  const h = Math.round(m / 60)
  if (h < 24) return `il y a ${h}\u00a0h`
  const d = Math.round(h / 24)
  return d < 31 ? `il y a ${d}\u00a0j` : new Date(iso).toLocaleDateString('fr-FR')
}

export const dateTime = (iso: string): string =>
  new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
export const dayLabel = (isoDay: string): string => new Date(`${isoDay}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })

export function duration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}\u00a0ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0).replace('.', ',')}\u00a0s`
  return `${Math.floor(ms / 60_000)}\u00a0min ${Math.round((ms % 60_000) / 1000)}\u00a0s`
}

export function bytes(n: number): string {
  if (n < 1024) return `${n}\u00a0o`
  const units = ['Ko', 'Mo', 'Go', 'To']
  let v = n / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(v < 10 ? 1 : 0).replace('.', ',')}\u00a0${units[i] ?? 'Ko'}`
}

export const plural = (n: number, one: string, many: string): string => `${num(n)} ${n > 1 ? many : one}`

export const SEVERITY_LABEL: Record<Severity, string> = { critical: 'Critique', high: 'Élevée', medium: 'Moyenne', low: 'Faible', info: 'Information' }
export const SEVERITY_COLOR: Record<Severity, string> = {
  critical: 'var(--sev-critical)',
  high: 'var(--sev-high)',
  medium: 'var(--sev-medium)',
  low: 'var(--sev-low)',
  info: 'var(--sev-info)',
}
