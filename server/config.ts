/** Configuration du serveur local : ports, dossiers, valeurs par défaut. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Settings } from '../shared/types.ts'

export const VERSION = '2.0.0'

/**
 * La racine du paquet, où vivent dist/ et searxng/. On remonte jusqu'au package.json, pour que ça marche aussi bien depuis la
 * source (server/) que depuis le JS compilé (lib/server/), car la profondeur n'est pas la même.
 */
function findRoot(): string {
  let dir = import.meta.dirname
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir
    const up = path.dirname(dir)
    if (up === dir) break
    dir = up
  }
  return path.resolve(import.meta.dirname, '..')
}

export const PACKAGE_ROOT = findRoot()

/** SearXNG tel que l'installe « npm run searxng » : publié sur la boucle locale seulement. */
export const DEFAULT_SEARXNG_URL = 'http://127.0.0.1:8888'

export interface Config {
  /** Le serveur n'écoute que sur la boucle locale. */
  host: '127.0.0.1'
  port: number
  dataDir: string
  distDir: string
  /** Mode développement : l'interface est servie par Vite sur le port 5173. */
  dev: boolean
  home: string
  systemRoot: string
  /** Dossier de la TUI « prmt » : ses sessions et son journal y sont lus, le fichier de rendez-vous y est écrit. */
  tuiDir: string
  defaultOllamaUrl: string
  /** Recherche web active par défaut. PROMETHEE_SEARCH=0 la coupe (tests de bout en bout). */
  searchEnabled: boolean
  /** Port de l'accès téléphone, en HTTPS sur le réseau local. Fermé tant qu'on ne l'ouvre pas dans les Réglages. */
  phonePort: number
  /** Adresses où l'accès téléphone écoute. null : celles du PC sur un réseau privé. PROMETHEE_TELEPHONE_ADRESSES (tests). */
  phoneAddresses: string[] | null
}

/** Même règle que la TUI : OLLAMA_HOST, sinon 127.0.0.1:11434. */
export function ollamaUrlFromEnv(env: NodeJS.ProcessEnv): string {
  let host = (env.OLLAMA_HOST ?? '').trim() || '127.0.0.1:11434'
  if (!host.includes('://')) host = `http://${host}`
  host = host.replace('0.0.0.0', '127.0.0.1').replace(/\/+$/, '')
  if ((host.match(/:/g) ?? []).length === 1) host += ':11434'
  return host
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, overrides: Partial<Config> = {}): Config {
  const root = PACKAGE_ROOT
  const home = os.homedir()
  return {
    host: '127.0.0.1',
    port: Number(env.PROMETHEE_PORT) || 4317,
    dataDir: env.PROMETHEE_DATA ? path.resolve(env.PROMETHEE_DATA) : path.join(root, 'data'),
    distDir: path.join(root, 'dist'),
    dev: env.PROMETHEE_DEV === '1',
    home,
    systemRoot: env.SystemRoot ?? env.windir ?? 'C:\\Windows',
    tuiDir: env.PROMETHEE_TUI ? path.resolve(env.PROMETHEE_TUI) : path.join(home, 'Documents', 'Promethee'),
    defaultOllamaUrl: ollamaUrlFromEnv(env),
    searchEnabled: env.PROMETHEE_SEARCH !== '0',
    phonePort: Number(env.PROMETHEE_PORT_TELEPHONE) || 4318,
    phoneAddresses: env.PROMETHEE_TELEPHONE_ADRESSES
      ? env.PROMETHEE_TELEPHONE_ADRESSES.split(',')
          .map((a) => a.trim())
          .filter((a) => /^\d{1,3}(\.\d{1,3}){3}$/.test(a))
      : null,
    ...overrides,
  }
}

export function defaultSettings(config: Config): Settings {
  return {
    model: null,
    engine: { timeoutSec: 120, constrainedLanguage: true, confirmRead: true, roots: [config.home] },
    allowlist: { custom: [], unlocked: [] },
    policy: 'stricte',
    ollama: { baseUrl: config.defaultOllamaUrl, replyTimeoutSec: 180 },
    search: { enabled: config.searchEnabled, url: DEFAULT_SEARXNG_URL, learn: true },
    fullCyber: false,
    autoRun: false,
  }
}
