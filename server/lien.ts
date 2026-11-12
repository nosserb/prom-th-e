/**
 * Lien avec la TUI « prmt ».
 *
 * La console écrit un fichier de rendez-vous dans le dossier de la TUI (Documents\Promethee). La TUI y lit
 * où trouver Node, le pont de politique et les données communes : les deux interfaces partagent ainsi la
 * même liste blanche, le même périmètre et un journal que chacune sait lire.
 */
import fs from 'node:fs'
import path from 'node:path'
import { VERSION, type Config } from './config.ts'
import { writeJson } from './stores.ts'

export const TUI_JOURNAL = 'journal.jsonl'
export const RENDEZVOUS = 'plateforme.json'

export interface Rendezvous {
  version: string
  /** Exécutable Node qui sait lancer le pont (TypeScript natif). */
  node: string
  /** Programme lancé par la TUI pour obtenir les verdicts. */
  pont: string
  racine: string
  /** Réglages, périmètre et journal de la console. */
  donnees: string
  port: number
  ecritLe: string
}

export function rendezvous(config: Config, now = new Date()): Rendezvous {
  const racine = path.resolve(import.meta.dirname, '..')
  return { version: VERSION, node: process.execPath, pont: path.join(racine, 'server', 'cli', 'pont.ts'), racine, donnees: config.dataDir, port: config.port, ecritLe: now.toISOString() }
}

/** Écrit le fichier de rendez-vous. Renvoie son chemin, ou null si le dossier de la TUI n'est pas accessible. */
export function writeRendezvous(config: Config): string | null {
  const file = path.join(config.tuiDir, RENDEZVOUS)
  try {
    const next = rendezvous(config)
    const previous = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<Rendezvous>) : null
    // Rien à réécrire si seule la date changerait : le fichier ne bouge pas à chaque démarrage.
    if (previous && (Object.keys(next) as (keyof Rendezvous)[]).every((k) => k === 'ecritLe' || previous[k] === next[k])) return file
    writeJson(file, next)
    return file
  } catch {
    return null
  }
}
