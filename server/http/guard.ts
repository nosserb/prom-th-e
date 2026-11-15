/**
 * Garde de l'API locale.
 *
 * Un serveur qui exécute des commandes ne doit répondre qu'à sa propre interface. Trois contrôles :
 *  - Host : seuls 127.0.0.1 et localhost sur le bon port (bloque le « DNS rebinding ») ;
 *  - Origin : si le navigateur l'envoie, ce doit être l'interface elle-même (bloque les autres sites) ;
 *  - jeton de session : exigé sur toute l'API, sauf la route qui le délivre à l'interface.
 */
import { timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

export interface GuardOptions {
  port: number
  dev: boolean
  token: string
}

export type GuardResult = { ok: true } | { ok: false; status: number; code: string; message: string }

const DEV_PORT = 5173

export function allowedHosts(options: GuardOptions): string[] {
  const ports = options.dev ? [options.port, DEV_PORT] : [options.port]
  return ports.flatMap((port) => [`127.0.0.1:${port}`, `localhost:${port}`])
}

function sameToken(given: string, expected: string): boolean {
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function checkRequest(req: IncomingMessage, pathname: string, options: GuardOptions): GuardResult {
  const hosts = allowedHosts(options)
  const host = (req.headers.host ?? '').toLowerCase()
  if (!hosts.includes(host)) return { ok: false, status: 421, code: 'bad_host', message: 'Hôte non autorisé.' }

  const origin = req.headers.origin
  if (origin !== undefined && !hosts.some((h) => origin.toLowerCase() === `http://${h}`))
    return { ok: false, status: 403, code: 'bad_origin', message: 'Origine non autorisée.' }

  if (!pathname.startsWith('/api/')) return { ok: true }

  const site = req.headers['sec-fetch-site']
  if (site === 'cross-site') return { ok: false, status: 403, code: 'cross_site', message: 'Requête venant d’un autre site refusée.' }

  if (pathname === '/api/session') {
    if (req.method !== 'GET') return { ok: false, status: 405, code: 'method_not_allowed', message: 'Méthode non autorisée.' }
    if (site !== undefined && site !== 'same-origin' && site !== 'none') return { ok: false, status: 403, code: 'cross_site', message: 'Requête venant d’un autre site refusée.' }
    return { ok: true }
  }

  const token = req.headers['x-promethee-token']
  if (typeof token !== 'string' || !sameToken(token, options.token)) return { ok: false, status: 401, code: 'bad_token', message: 'Jeton de session absent ou invalide. Recharge la page.' }
  return { ok: true }
}

// ------------------------------------------------------------------ Téléphone

/**
 * Garde de l'écoute du téléphone (server/telephone/acces.ts), sur le réseau local en HTTPS. Plus stricte que celle de la
 * boucle locale : ici, n'importe quel appareil du Wi-Fi peut joindre le port.
 *  - Host : une adresse « IP:port » écoutée, rien d'autre ; Origin : https sur ce même hôte ;
 *  - l'interface (fichiers statiques) est servie à tous : elle ne contient aucun secret ;
 *  - toute l'API exige le cookie d'un appareil appairé, sauf la route d'appairage, qui exige un code ;
 *  - le jeton de session est exigé en plus, comme sur le PC, sauf pour /api/session qui le délivre à l'appareil.
 */
export interface RemoteGuardOptions<D> {
  hosts: string[]
  token: string
  device: (cookieHeader: string | undefined) => D | null
}

export type RemoteGuardResult<D> = { ok: true; device: D | null } | { ok: false; status: number; code: string; message: string }

export const PAIR_PATH = '/api/telephone/appairer'

export function checkRemoteRequest<D>(req: IncomingMessage, pathname: string, options: RemoteGuardOptions<D>): RemoteGuardResult<D> {
  const host = (req.headers.host ?? '').toLowerCase()
  if (!options.hosts.includes(host)) return { ok: false, status: 421, code: 'bad_host', message: 'Hôte non autorisé.' }
  const origin = req.headers.origin
  if (origin !== undefined && origin.toLowerCase() !== `https://${host}`) return { ok: false, status: 403, code: 'bad_origin', message: 'Origine non autorisée.' }
  if (!pathname.startsWith('/api/')) return { ok: true, device: null }

  const site = req.headers['sec-fetch-site']
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return { ok: false, status: 403, code: 'cross_site', message: 'Requête venant d’un autre site refusée.' }

  if (pathname === PAIR_PATH) {
    if (req.method !== 'POST') return { ok: false, status: 405, code: 'method_not_allowed', message: 'Méthode non autorisée.' }
    return { ok: true, device: null }
  }

  const device = options.device(req.headers.cookie)
  if (device === null)
    return { ok: false, status: 401, code: 'not_paired', message: 'Ce téléphone n’est pas appairé. Sur le PC, ouvre Réglages, Téléphone, puis scanne le QR code ou tape le code affiché.' }

  if (pathname === '/api/session') {
    if (req.method !== 'GET') return { ok: false, status: 405, code: 'method_not_allowed', message: 'Méthode non autorisée.' }
    return { ok: true, device }
  }

  const token = req.headers['x-promethee-token']
  if (typeof token !== 'string' || !sameToken(token, options.token)) return { ok: false, status: 401, code: 'bad_token', message: 'Jeton de session absent ou invalide. Recharge la page.' }
  return { ok: true, device }
}
