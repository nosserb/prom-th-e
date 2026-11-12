/** Sondes réseau des modules d'audit : requête HTTP(S), connexion TCP, poignée de main TLS. */
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'

export interface HttpResult {
  url: string
  status: number
  /** Noms en minuscules. Plusieurs valeurs d'un même en-tête sont jointes par une virgule. */
  headers: Record<string, string>
  setCookies: string[]
  body: string
  location: string | null
}

export interface HttpOptions {
  method?: 'GET' | 'HEAD' | 'OPTIONS'
  timeoutMs?: number
  maxBytes?: number
}

const USER_AGENT = 'Promethee-Audit/2.0 (audit local autorisé)'

/** Requête unique, sans suivi de redirection. Les certificats invalides sont acceptés : c'est le module TLS qui les juge. */
export function httpRequest(target: string, options: HttpOptions = {}): Promise<HttpResult> {
  const url = new URL(target)
  const lib = url.protocol === 'https:' ? https : http
  const maxBytes = options.maxBytes ?? 256 * 1024
  return new Promise((resolve, reject) => {
    const req = lib.request(
      url,
      { method: options.method ?? 'GET', headers: { 'User-Agent': USER_AGENT, Accept: '*/*' }, timeout: options.timeoutMs ?? 8000, agent: false, rejectUnauthorized: false },
      (res) => {
        const chunks: Buffer[] = []
        let size = 0
        res.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size <= maxBytes) chunks.push(chunk)
          else res.destroy()
        })
        const finish = (): void => {
          const headers: Record<string, string> = {}
          for (const [name, value] of Object.entries(res.headers)) if (value !== undefined) headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value
          resolve({
            url: url.href,
            status: res.statusCode ?? 0,
            headers,
            setCookies: res.headers['set-cookie'] ?? [],
            body: Buffer.concat(chunks).toString('utf8'),
            location: res.headers.location ? new URL(res.headers.location, url).href : null,
          })
        }
        res.on('end', finish)
        res.on('close', finish)
      },
    )
    req.on('timeout', () => req.destroy(new Error('délai dépassé')))
    req.on('error', (err) => reject(err))
    req.end()
  })
}

export type PortState = 'open' | 'closed' | 'filtered'

/** Connexion TCP complète puis fermeture immédiate : aucun paquet forgé. */
export function tcpProbe(host: string, port: number, timeoutMs = 1500): Promise<PortState> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port })
    let settled = false
    const done = (state: PortState): void => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(state)
    }
    socket.setTimeout(timeoutMs, () => done('filtered'))
    socket.on('connect', () => done('open'))
    socket.on('error', (err: NodeJS.ErrnoException) => done(err.code === 'ECONNREFUSED' ? 'closed' : 'filtered'))
  })
}

export interface TlsInfo {
  protocol: string | null
  cipher: string | null
  authorized: boolean
  authorizationError: string | null
  subject: string
  issuer: string
  validFrom: string
  validTo: string
  altNames: string[]
  keyBits: number | null
  selfSigned: boolean
}

export type TlsVersion = 'TLSv1' | 'TLSv1.1' | 'TLSv1.2' | 'TLSv1.3'

export type TlsAttempt = { ok: true; info: TlsInfo } | { ok: false; reason: 'refused' | 'unsupported' | 'unreachable'; message: string }

const name = (o: unknown): string => {
  if (!o || typeof o !== 'object') return ''
  const record = o as Record<string, unknown>
  return String(record.CN ?? record.O ?? '')
}

/** Poignée de main TLS. « only » force une seule version du protocole pour savoir si le serveur l'accepte. */
export function tlsProbe(host: string, port: number, only?: TlsVersion, timeoutMs = 6000): Promise<TlsAttempt> {
  return new Promise((resolve) => {
    let socket: tls.TLSSocket
    try {
      socket = tls.connect({
        host,
        port,
        servername: net.isIP(host) ? undefined : host,
        rejectUnauthorized: false,
        ...(only ? { minVersion: only, maxVersion: only, ...(only === 'TLSv1' || only === 'TLSv1.1' ? { ciphers: 'DEFAULT@SECLEVEL=0' } : {}) } : {}),
      })
    } catch (err) {
      resolve({ ok: false, reason: 'unsupported', message: err instanceof Error ? err.message : String(err) })
      return
    }
    let settled = false
    const done = (attempt: TlsAttempt): void => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(attempt)
    }
    socket.setTimeout(timeoutMs, () => done({ ok: false, reason: 'unreachable', message: 'délai dépassé' }))
    socket.on('secureConnect', () => {
      const cert = socket.getPeerCertificate()
      const alt = typeof cert.subjectaltname === 'string' ? cert.subjectaltname.split(',').map((s) => s.trim().replace(/^DNS:|^IP Address:/, '')) : []
      done({
        ok: true,
        info: {
          protocol: socket.getProtocol(),
          cipher: socket.getCipher()?.name ?? null,
          authorized: socket.authorized,
          authorizationError: socket.authorizationError ? String(socket.authorizationError) : null,
          subject: name(cert.subject),
          issuer: name(cert.issuer),
          validFrom: cert.valid_from ?? '',
          validTo: cert.valid_to ?? '',
          altNames: alt,
          keyBits: typeof cert.bits === 'number' ? cert.bits : null,
          selfSigned: Boolean(cert.subject && cert.issuer && JSON.stringify(cert.subject) === JSON.stringify(cert.issuer)),
        },
      })
    })
    socket.on('error', (err: NodeJS.ErrnoException) => {
      const text = `${err.code ?? ''} ${err.message}`
      // Le client lui-même ne sait pas parler cette version : on ne peut rien conclure sur le serveur.
      if (/NO_PROTOCOLS_AVAILABLE|UNSUPPORTED_PROTOCOL|no protocols available|unsupported protocol/i.test(text) && !/alert/i.test(text)) done({ ok: false, reason: 'unsupported', message: err.message })
      else if (/ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EAI_AGAIN/.test(text)) done({ ok: false, reason: 'unreachable', message: err.message })
      else done({ ok: false, reason: 'refused', message: err.message })
    })
  })
}

/** Exécute des tâches avec un nombre limité en parallèle. */
export async function pool<T, R>(items: readonly T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const run = async (): Promise<void> => {
    for (;;) {
      const index = next++
      const item = items[index]
      if (index >= items.length || item === undefined) return
      results[index] = await worker(item, index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run))
  return results
}
