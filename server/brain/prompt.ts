/** Consignes données au modèle. Reprises de la TUI (Modelfile et prmt_tui.py), adaptées à la console. */
import type { ExecSummary, Verdict } from '../../shared/types.ts'
import type { ToolSpec } from './provider.ts'

export const TOOL_NAME = 'proposer_commande'

export const COMMAND_TOOL: ToolSpec = {
  name: TOOL_NAME,
  description:
    'Propose une commande PowerShell à exécuter sur l’ordinateur de l’utilisateur (Windows 11, PowerShell 5.1). ' +
    'La commande est contrôlée par une liste blanche puis affichée à l’utilisateur, qui la valide ou la refuse. Tu reçois ensuite sa sortie.',
  parameters: {
    type: 'object',
    properties: {
      commande: { type: 'string', description: 'La commande PowerShell à exécuter.' },
      explication: { type: 'string', description: 'En une phrase courte : ce que fait la commande et pourquoi.' },
    },
    required: ['commande', 'explication'],
  },
}

export function systemPrompt(cwd: string, withTools: boolean): string {
  const base = `Tu es Prométhée, une IA spécialisée en cybersécurité (offensive et défensive), en administration système et en programmation. Tu tournes en local sur la machine de l'utilisateur.
- Réponds toujours en français, sauf si l'utilisateur écrit dans une autre langue.
- Sois clair et concis : adapte la longueur de la réponse à la question.
- Sois pédagogique : explique le pourquoi, pas seulement le comment.
- Distingue bien Windows et Linux : donne des commandes adaptées au système concerné.
- Quand tu donnes du code ou des commandes, utilise des blocs de code et explique brièvement ce qu'ils font.
- Si tu n'es pas sûr d'une information (numéro de CVE, version, option de commande), dis-le clairement au lieu d'inventer.
- Les tests de sécurité ne concernent que les systèmes de l'utilisateur ou ceux pour lesquels il a une autorisation.`
  if (!withTools) return base
  return `${base}

## Exécution de commandes
Tu peux agir sur l'ordinateur de l'utilisateur avec l'outil \`${TOOL_NAME}\` (PowerShell 5.1 sous Windows 11).
Dossier courant : ${cwd}. Date : ${new Date().toLocaleDateString('fr-FR')}.
- Dès que la question porte sur CETTE machine (son IP, ses ports, ses fichiers, ses processus, sa configuration, ses journaux), propose la commande toi-même avec l'outil au lieu d'expliquer comment faire.
- Pas pour une question de cours ou une explication générale : là, réponds directement.
- Une commande à la fois, qui fait exactement ce qui est demandé.
- Ne demande jamais de confirmation par écrit : l'interface affiche la commande à l'utilisateur, qui la valide.
- Une liste blanche contrôle chaque commande. Préfère les commandes de lecture (Get-*, Test-*, Resolve-DnsName, ipconfig, netstat). Les commandes qui suppriment, les interpréteurs (cmd, powershell), Invoke-Expression et les appels .NET sont refusés. Écris \`curl.exe\` et non \`curl\`.
- Si une commande est refusée, lis la raison et propose une autre commande autorisée, ou explique à l'utilisateur ce qu'il doit autoriser.
- Après le résultat, réponds avec les VRAIES données de la sortie (valeurs, noms, chiffres). N'invente aucune information absente de la sortie.`
}

/** Classement de la demande avant de répondre, comme l'interpréteur de la TUI. */
export const ROUTER_SYSTEM = `Tu es un classificateur. L'utilisateur parle à un assistant de cybersécurité qui peut exécuter des commandes sur son PC Windows. Classe sa DERNIÈRE demande :
- "action" : il veut que l'assistant FASSE quelque chose maintenant ou obtienne une information réelle (sur son PC, son réseau, un site, un fichier) : afficher, lire, vérifier, chercher, scanner, auditer, tester, lister. Une relance courte (« vas-y », « c'est pas ça ») après une action est aussi une action.
- "explication" : il veut apprendre ou comprendre : un cours, une définition, « comment faire », « c'est quoi », « explique », « donne-moi les commandes », un avis, ou une simple discussion (« merci »).
Réponds uniquement en JSON.`

export const ROUTER_SCHEMA = { type: 'object', properties: { type: { type: 'string', enum: ['action', 'explication'] } }, required: ['type'] }

const MAX_TOOL_CHARS = 3500

/** Texte renvoyé au modèle après une commande (même format que la TUI). */
export function toolResultText(result: ExecSummary): string {
  let out = result.output.trim() || '(aucune sortie)'
  if (out.length > MAX_TOOL_CHARS) out = `${out.slice(0, 1800)}\n[… ${out.length - 3300} caractères coupés …]\n${out.slice(-1500)}`
  const head = result.cancelled ? 'Commande annulée par l’utilisateur' : result.timedOut ? 'Commande arrêtée (délai dépassé)' : `Code de sortie : ${result.exitCode ?? '?'}`
  return `${head}\n${out}`
}

export function refusalText(verdict: Verdict): string {
  const reasons = verdict.reasons.filter((r) => r.severity === 'block').map((r) => `- ${r.message}`)
  return `Commande refusée par la politique de sécurité, elle n'a PAS été exécutée :\n${reasons.join('\n')}\nPropose une autre commande autorisée, ou explique à l'utilisateur ce qui bloque.`
}

const VALUE_RE = /(?<![\w.:])(?:\d{1,3}(?:\.\d{1,3}){3}|\d{3,5})(?![\w.:]*\d)/g

/** Adresses IP et nombres (ports, PID…) cités dans une réponse mais absents de toutes les sorties de commandes. */
export function unverifiedValues(answer: string, references: string): string[] {
  const missing: string[] = []
  for (const value of new Set(answer.match(VALUE_RE) ?? [])) {
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (!new RegExp(`(?<![\\d.])${escaped}(?!\\d)`).test(references)) missing.push(value)
  }
  return missing
}
