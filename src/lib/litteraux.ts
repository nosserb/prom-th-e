/**
 * Les textes du serveur qui portent un littéral : une commande, un chemin, un argument, un hôte, une sortie. `fr` ne les touche
 * jamais (relecture D, D1, et la borne du coordinateur sur les textes du serveur) : recopiés depuis l'écran, ils doivent être
 * ceux qui ont servi. Ici, `fr` ne passe que sur la prose, et un texte qu'on ne sait pas découper sûrement reste brut.
 *
 * `fr` ne remplace que des espaces (devant : ; ! ? », après «, dans les milliers, entre un nombre et son unité). Un littéral sans
 * espace ne risque donc rien. Le serveur place ceux qui en ont entre « et », ou après le premier « : » d'un cadre en prose.
 */
import type { JournalEntry, PolicyReason } from '@shared/types.ts'
import { fr } from './format.ts'

type Plage = readonly [number, number]

/**
 * Les guillemets d'un texte : du premier « au dernier », ce qui couvre un littéral qui en contient lui-même. L'espace qui suit « et
 * celle qui précède » sont de la prose. Un » sans « devant, ou un « sans », laisse le texte brut : on ne sait pas où finit le littéral.
 */
function guillemets(texte: string): { ouvre: number; ferme: number; litteral: Plage } | null | 'boiteux' {
  const ouvre = texte.indexOf('«')
  const ferme = texte.lastIndexOf('»')
  if (ouvre < 0 && ferme < 0) return null
  if (ouvre < 0 || ferme < ouvre) return 'boiteux'
  const debut = ouvre + 1 + (texte[ouvre + 1] === ' ' ? 1 : 0)
  const fin = ferme - (ferme - 1 >= debut && texte[ferme - 1] === ' ' ? 1 : 0)
  return { ouvre, ferme, litteral: [debut, Math.max(debut, fin)] }
}

/** `fr` sur ce qui est hors des plages, les plages telles quelles. */
function horsDesPlages(texte: string, plages: readonly Plage[]): string {
  let sortie = ''
  let curseur = 0
  for (const [debut, fin] of [...plages].sort((a, b) => a[0] - b[0])) {
    if (fin <= curseur) continue
    const d = Math.max(debut, curseur)
    sortie += fr(texte.slice(curseur, d)) + texte.slice(d, fin)
    curseur = fin
  }
  return sortie + fr(texte.slice(curseur))
}

/** `fr` sur la prose seulement : le passage entre guillemets et chaque littéral donné restent octet pour octet. */
export function frProse(texte: string, litteraux: readonly (string | null | undefined)[] = []): string {
  const g = guillemets(texte)
  if (g === 'boiteux') return texte
  const plages: Plage[] = g ? [g.litteral] : []
  for (const l of litteraux) {
    if (!l?.includes(' ')) continue
    for (let i = texte.indexOf(l); i >= 0; i = texte.indexOf(l, i + 1)) plages.push([i, i + l.length])
  }
  return horsDesPlages(texte, plages)
}

/**
 * Un cadre en prose suivi d'un littéral : « Proposition écartée par toi : Get-Process | ? { $_.CPU -gt 10 } ». `fr` passe sur le
 * cadre, jusqu'au premier « : » hors guillemets, et tout ce qui suit reste tel qu'écrit. Sans « : », le texte entier reste brut.
 */
export function frCadre(texte: string, litteraux: readonly (string | null | undefined)[] = []): string {
  const g = guillemets(texte)
  if (g === 'boiteux') return texte
  let i = texte.indexOf(' : ')
  while (i >= 0 && g && i + 1 > g.ouvre && i + 1 < g.ferme) i = texte.indexOf(' : ', i + 1)
  return i < 0 ? texte : frProse(texte.slice(0, i + 2), litteraux) + texte.slice(i + 2)
}

/**
 * Les raisons de la politique dont le cadre, avant le premier « : », ne porte qu'un nom de commande ou un littéral entre guillemets
 * (`server/engine/policy.ts`, `catalog.ts`, `cli/bridge.ts`). Toute autre raison reste brute, une raison nouvelle aussi.
 */
export const RAISONS_AU_CADRE: ReadonlySet<string> = new Set([
  'alias', 'app-args', 'app-location', 'bad-target', 'bind-error', 'cd', 'cd-outside', 'construct', 'custom', 'destructive',
  'dot-source', 'dynamic-args', 'dynamic-command', 'dynamic-path', 'dynamic-target', 'elevation', 'forbidden', 'member-assign',
  'member-name', 'missing-path', 'not-allowlisted', 'not-found', 'ollama', 'out-of-scope', 'path-invocation', 'provider-write',
  'read-outside', 'remote-host', 'script-host', 'scriptblock-arg', 'splat', 'syntax', 'target-out-of-scope', 'unc-path', 'unlocked',
  'web-method', 'web-upload',
])

/** Celles dont le cadre porte un littéral sans guillemets (un type, un membre, une variable) ou un message venu d'ailleurs. */
export const RAISONS_BRUTES: ReadonlySet<string> = new Set(['bad-cwd', 'drive-variable', 'env-assign', 'method-call', 'script', 'static-member', 'type', 'variable'])

export const frRaison = (r: Pick<PolicyReason, 'code' | 'message'>): string => (RAISONS_AU_CADRE.has(r.code) ? frCadre(r.message) : r.message)

const chaine = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const resserre = (s: string): string => s.split(/\s+/).filter(Boolean).join(' ')

/** Le titre est la commande, entière ou coupée : à 120 signes avec « … » par le serveur, blancs resserrés par la TUI. */
export function titreEstLaCommande(titre: string, commande: string | null): boolean {
  if (!commande) return false
  if (titre === commande) return true
  const debut = resserre(titre.endsWith('…') ? titre.slice(0, -1) : titre)
  return debut !== '' && resserre(commande).startsWith(debut)
}

/** Le titre d'une entrée du journal. Une commande reste brute, un autre titre est un cadre (« Cible retirée du périmètre : hôte »). */
export function titreDuJournal(entry: Pick<JournalEntry, 'title' | 'data'>): string {
  const d = entry.data ?? {}
  const commande = chaine(d.command)
  if (titreEstLaCommande(entry.title, commande)) return entry.title
  return frCadre(entry.title, [commande, chaine(d.path), chaine(d.cwd), chaine(d.host), chaine(d.target)])
}

/**
 * Le détail d'une entrée du journal. Un refus garde une raison de la politique par ligne, dans l'ordre de ses codes : chacune suit
 * `frRaison`, et si lignes et codes ne se répondent pas, tout reste brut. Restent bruts aussi ce que la TUI écrit, ses formats
 * sont écrits ailleurs, et l'erreur d'un audit ou du modèle, qui reprend une sortie. Le reste est une phrase du serveur
 * (« Code de sortie 0 en 45 ms. », un résumé d'audit, l'attestation d'une cible).
 */
export function detailDuJournal(entry: Pick<JournalEntry, 'kind' | 'outcome' | 'detail' | 'data'>): string | null {
  const detail = chaine(entry.detail)
  const d = entry.data ?? {}
  if (!detail || d.origin === 'tui') return detail
  switch (entry.kind) {
    case 'refusal': {
      const codes = Array.isArray(d.codes) ? d.codes : []
      const lignes = detail.split('\n')
      if (lignes.length !== codes.length) return detail
      return lignes.map((message, i) => (typeof codes[i] === 'string' ? frRaison({ code: codes[i], message }) : message)).join('\n')
    }
    case 'command':
    case 'scope':
      return fr(detail)
    case 'ai':
    case 'audit':
      return entry.outcome === 'ok' ? fr(detail) : detail
    case 'system':
      return frCadre(detail)
    // « 6 sources, lieu : {nom} » : le nom du lieu reste tel que la carte l'a trouvé. Une erreur garde son littéral entre guillemets.
    case 'search':
      return entry.outcome === 'ok' ? frCadre(detail) : frProse(detail)
    default:
      return detail
  }
}
