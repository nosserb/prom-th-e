import { SEVERITIES, type AuditCheck, type AuditSummary, type Finding, type ModuleInputKind, type Severity } from '@shared/types.ts'
import { num, plural } from '@/lib/format.ts'
import type { IssueKind } from '@/lib/tons.ts'

export function countBySeverity(findings: readonly Finding[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
  for (const f of findings) counts[f.severity]++
  return counts
}

/** Nombre de constats à corriger (tout sauf les simples informations). */
export const actionable = (counts: Record<Severity, number>): number => counts.critical + counts.high + counts.medium + counts.low

/** Ce que vise un module : la colonne « Cible » de la liste (ARB T36). */
export const TYPE_DE_CIBLE: Record<ModuleInputKind, string> = {
  none: 'Cette machine',
  path: 'Fichier local',
  target: 'Cible réseau',
  url: 'Site web',
}

/** Un module qui envoie du trafic vers une cible : le périmètre autorisé s'applique, le refus aussi. */
/** « Cette machine » : la cible que le serveur écrit pour les modules sans cible. Un mot de l'interface, pas un littéral. */
export const CIBLE_LOCALE = (target: string): boolean => target.toLowerCase() === TYPE_DE_CIBLE.none.toLowerCase()
/** La cible au milieu d'une phrase : « sur cette machine », « sur 127.0.0.1 ». */
export const cibleEnPhrase = (target: string): string => (CIBLE_LOCALE(target) ? target.toLowerCase() : target)

export const VISE_LE_RESEAU = (input: ModuleInputKind): boolean => input === 'target' || input === 'url'

const NOM_GREC: Record<string, string> = { α: 'alpha', β: 'bêta', γ: 'gamma', δ: 'delta', ε: 'epsilon', ζ: 'zêta', η: 'êta', θ: 'thêta' }

/** Le nom lu de l'ordinal d'un module (critère 30) : « module bêta ». */
export const nomDuModule = (letter: string): string => `module ${NOM_GREC[letter] ?? letter}`

/** « 3 constats à corriger », « Rien à corriger ». */
export const resteACorriger = (n: number): string => (n === 0 ? 'Rien à corriger' : plural(n, 'constat à corriger', 'constats à corriger'))

/**
 * La phrase d'en-tête des Audits (modules d'abord) et des Rapports (points d'abord), avec ses formes pour zéro (C-libelles-P5
 * §3) : « Aucun des 8 modules d’audit n’a été lancé. », « 3 modules lancés sur 8, rien à corriger. », « Rien à corriger, 3 modules
 * lancés sur 8. ». Pour zéro, la forme du tableau de bord : « lancé sur 8 », sans nombre devant, se lisait comme une cible.
 */
export function bilan(lances: number, total: number, aCorriger: number, ordre: 'modules' | 'points'): string {
  if (lances === 0) return total === 1 ? 'Le module d’audit n’a pas été lancé.' : `Aucun des ${num(total)} modules d’audit n’a été lancé.`
  const modules = `${plural(lances, 'module lancé', 'modules lancés')} sur ${total}`
  const points = aCorriger === 0 ? 'rien à corriger' : plural(aCorriger, 'constat à corriger', 'constats à corriger')
  if (ordre === 'modules') return `${modules}, ${points}.`
  return `${points.charAt(0).toUpperCase()}${points.slice(1)}, ${modules}.`
}

/** Un champ obligatoire vide, en phrase : l'article vient avec le libellé (C-libelles-P5 §2.2). Les clés connues du serveur. */
const CHAMP_EN_PHRASE: Record<string, string> = {
  target: 'la cible',
  url: 'l’adresse du site',
  path: 'le fichier ou le dossier',
  ports: 'les ports à tester',
  expected: 'les ports attendus ouverts',
}
const etEntre = (mots: readonly string[]): string => (mots.length < 2 ? (mots[0] ?? '') : `${mots.slice(0, -1).join(', ')} et ${mots.at(-1)}`)

/**
 * « Indique la cible pour lancer le module. » Une clé inconnue garde son libellé entre guillemets : « Remplis le champ « Note »
 * pour lancer le module. » Les deux formes se joignent quand les deux sortes manquent.
 */
export function champsManquants(champs: readonly { key: string; label: string }[]): string {
  const connus = champs.filter((c) => CHAMP_EN_PHRASE[c.key]).map((c) => CHAMP_EN_PHRASE[c.key]!)
  const autres = champs.filter((c) => !CHAMP_EN_PHRASE[c.key]).map((c) => `«\u00a0${c.label}\u00a0»`)
  const remplis = autres.length === 0 ? '' : `${autres.length > 1 ? 'les champs' : 'le champ'} ${etEntre(autres)}`
  if (connus.length && remplis) return `Indique ${etEntre(connus)} et remplis ${remplis} pour lancer le module.`
  if (connus.length) return `Indique ${etEntre(connus)} pour lancer le module.`
  return `Remplis ${remplis} pour lancer le module.`
}

/** L'issue d'un passage : le module est allé au bout, ou non. Ce qu'il a trouvé se dit à côté, en mots. */
export const issueDuPassage = (run: Pick<AuditSummary, 'status'>): IssueKind => (run.status === 'error' ? 'echec' : 'reussie')

type Passage = Pick<AuditSummary, 'id' | 'module' | 'target' | 'status' | 'startedAt'>

/**
 * Le passage dont les rapports et le tableau de bord lisent les constats, pour un couple module + cible. C'est la règle de
 * `latest()` (server/audits/registry.ts:145), reprise à l'identique : seuls les passages `done` comptent, et un passage ne
 * remplace le connu que s'il a commencé strictement après. À égalité, le premier rencontré reste. Le serveur parcourt ses
 * passages dans l'ordre où il les tient, et l'historique arrive trié par `startedAt` d'un tri stable sur ce même ordre : le
 * premier rencontré à égalité est donc le même des deux côtés.
 */
function dernierReussi<T extends Passage>(runs: readonly T[], module: string, target: string): T | null {
  let connu: T | null = null
  for (const run of runs) {
    if (run.status !== 'done' || run.module !== module || run.target !== target) continue
    if (!connu || connu.startedAt < run.startedAt) connu = run
  }
  return connu
}

/**
 * Ce que deviennent les rapports et le tableau de bord quand on supprime ce passage (C-arbitrage-P5-P1 §4). `historique` :
 * tous les passages connus de la page, le passage supprimé compris (`/api/audits/history`, non paginé).
 * - `relais` : c'était le dernier passage réussi du couple, et un passage réussi plus ancien prend sa place.
 * - `plus-rien` : c'était le dernier passage réussi du couple, et il n'y en a pas d'autre.
 * - `inchange` : un passage en échec, ou un passage réussi plus récent existe. Aussi quand le passage manque à l'historique :
 *   sans lui, on ne dit rien plutôt que de dire faux.
 */
export type ApresSuppression<T extends Passage = AuditSummary> = { cas: 'relais'; passage: T } | { cas: 'plus-rien' } | { cas: 'inchange' }

export function apresSuppression<T extends Passage>(passage: Passage, historique: readonly T[]): ApresSuppression<T> {
  if (dernierReussi(historique, passage.module, passage.target)?.id !== passage.id) return { cas: 'inchange' }
  const relais = dernierReussi(
    historique.filter((run) => run.id !== passage.id),
    passage.module,
    passage.target,
  )
  return relais ? { cas: 'relais', passage: relais } : { cas: 'plus-rien' }
}

/** Constats triés de la plus forte gravité à la plus faible. */
export const parGravite = <T>(items: readonly T[], gravite: (item: T) => Severity): T[] => SEVERITIES.flatMap((s) => items.filter((x) => gravite(x) === s))

/**
 * L'état d'une vérification se dit comme une issue (ARB 2.1) : la marque porte le ton, le mot reste en texte principal.
 * Conforme et À corriger ont le même carré plein : en niveaux de gris, le mot les sépare (CD, décision 17).
 * À surveiller prend le contour cendre, comme Information et Non vérifié : le demi-carré ambre ne marque que ce qui attend une
 * action (D-arbitrage-visuel V-1). Le mot les sépare.
 */
export const VERIFICATION: Record<AuditCheck['status'], { kind: IssueKind; mot: string }> = {
  pass: { kind: 'reussie', mot: 'Conforme' },
  fail: { kind: 'echec', mot: 'À corriger' },
  warn: { kind: 'neutre', mot: 'À surveiller' },
  info: { kind: 'neutre', mot: 'Information' },
  skip: { kind: 'neutre', mot: 'Non vérifié' },
}
