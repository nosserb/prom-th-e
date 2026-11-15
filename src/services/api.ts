/**
 * Client de l'API locale.
 *
 * L'interface ne parle qu'à son propre serveur (même origine). Le jeton de session est demandé
 * au démarrage et joint à chaque appel. Si le serveur a redémarré, le jeton est redemandé une fois.
 * Construction statique (la présentation publiée seule, B-plan 1.6) : aucun appel, connect() rejette sans requête.
 *
 * Téléphone (Réglages, Téléphone) : la même interface, servie au réseau local en HTTPS. Le serveur ne donne la session qu'à un
 * appareil appairé (cookie HttpOnly posé à l'appairage, que la page ne lit pas). Sans lui, /api/session répond 401 not_paired.
 * Le QR code du PC ouvre la page avec le code dans l'ancre (#appairer=CODE) : il est lu au chargement de ce module, retiré de
 * l'adresse, et envoyé au premier refus not_paired.
 */
import type { ApiErrorBody } from '@shared/types.ts'

export class ApiError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }

  /** Le serveur local ne répond pas du tout (arrêté, ou page ouverte sans lui). */
  get offline(): boolean {
    return this.code === 'offline'
  }
}

export interface Session {
  token: string
  version: string
  dev: boolean
  /** Vrai sur un téléphone appairé : la console est jointe par le réseau local. */
  remote: boolean
  /** Le nom de ce téléphone, tel que le serveur l'a noté à l'appairage (« Chrome sur Android »). null sur le PC. */
  device: string | null
}

/**
 * Construction statique de la présentation : `vite build --mode statique` (script build:statique) ou VITE_STATIQUE=1.
 * La page est servie depuis une autre origine que la console : elle ne l'appelle jamais (DEC 9, critère 28).
 */
export const statique = (): boolean => import.meta.env.MODE === 'statique' || import.meta.env.VITE_STATIQUE === '1'

let session: Session | null = null
let pending: Promise<Session> | null = null

const offline = (): ApiError => new ApiError('offline', 0, 'Le serveur local de Prométhée ne répond pas.')

async function parseError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as Partial<ApiErrorBody>
    if (body.error?.message) return new ApiError(body.error.code ?? 'error', res.status, body.error.message)
  } catch {
    /* réponse non JSON : une autre application répond à cette adresse */
  }
  return res.status === 404 || res.status >= 500 ? offline() : new ApiError('error', res.status, `Le serveur a répondu ${res.status}.`)
}

/** Les refus qui demandent d'appairer ce téléphone : aucun appairage, ou un code refusé, expiré, essayé trop vite. */
const CODES_D_APPAIRAGE: readonly string[] = ['not_paired', 'pairing_expired', 'pairing_refused', 'pairing_throttled']
export const demandeUnAppairage = (err: unknown): err is ApiError => err instanceof ApiError && CODES_D_APPAIRAGE.includes(err.code)

/** Le code d'appairage lu dans l'ancre, en attente du premier refus not_paired. Envoyé une fois, puis oublié. */
let codeEnAttente: string | null = null
const ANCRE_D_APPAIRAGE = /^#appairer=([A-Za-z0-9-]{4,40})$/

/**
 * Lit le code d'appairage de l'ancre (#appairer=CODE, l'adresse du QR code) et le retire de l'adresse : la page s'ouvre sur le
 * Cerveau. Appelé au chargement du module, avant le premier rendu (replaceState ne déclenche pas hashchange).
 */
export function lireLAncreDAppairage(): void {
  if (typeof window === 'undefined' || statique()) return
  const m = ANCRE_D_APPAIRAGE.exec(window.location.hash)
  if (!m?.[1]) return
  codeEnAttente = m[1]
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}#console-ia`)
}
lireLAncreDAppairage()

/** Oublie la session et le code en attente (tests). */
export function oublierLaSession(): void {
  session = null
  pending = null
  codeEnAttente = null
}

async function demanderLaSession(): Promise<Session> {
  let res: Response
  try {
    res = await fetch('/api/session', { headers: { Accept: 'application/json' } })
  } catch {
    throw offline()
  }
  if (res.status === 401) {
    const err = await parseError(res)
    throw err.code === 'not_paired' ? err : offline()
  }
  if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) throw offline()
  const body = (await res.json()) as Partial<Session>
  if (typeof body.token !== 'string') throw offline()
  return { token: body.token, version: body.version ?? '?', dev: body.dev === true, remote: body.remote === true, device: typeof body.device === 'string' ? body.device : null }
}

/**
 * Appaire ce téléphone avec le code que montre le PC (Réglages, Téléphone). Le serveur pose le cookie de l'appareil et rend son
 * nom. Les espaces et les tirets du code sont retirés, les lettres passent en majuscules. Un refus porte le message du serveur.
 */
export async function appairer(code: string): Promise<string> {
  const propre = code.toUpperCase().replace(/[^A-Z0-9]/g, '')
  let res: Response
  try {
    res = await fetch('/api/telephone/appairer', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ code: propre }) })
  } catch {
    throw offline()
  }
  if (!res.ok) throw await parseError(res)
  session = null
  const body = (await res.json()) as { name?: unknown }
  return typeof body.name === 'string' ? body.name : 'ce téléphone'
}

export function connect(force = false): Promise<Session> {
  if (statique()) return Promise.reject(new ApiError('statique', 0, 'La console tourne sur ta machine : cette page publiée ne la joint pas.'))
  if (session && !force) return Promise.resolve(session)
  if (pending) return pending
  pending = (async () => {
    try {
      session = await demanderLaSession()
    } catch (err) {
      // Pas encore appairé, et le QR code a donné un code : on l'envoie une fois, puis on redemande la session.
      if (!(err instanceof ApiError && err.code === 'not_paired' && codeEnAttente)) throw err
      const code = codeEnAttente
      codeEnAttente = null
      await appairer(code)
      session = await demanderLaSession()
    }
    return session
  })().finally(() => {
    pending = null
  })
  return pending
}

async function send(method: string, path: string, body: unknown, signal: AbortSignal | undefined, retry: boolean): Promise<Response> {
  const current = await connect()
  let res: Response
  try {
    res = await fetch(path, {
      method,
      headers: { 'X-Promethee-Token': current.token, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(signal ? { signal } : {}),
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    session = null
    throw offline()
  }
  if (res.status === 401 && retry) {
    await connect(true)
    return send(method, path, body, signal, false)
  }
  if (!res.ok) throw await parseError(res)
  return res
}

export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await send(method, path, body, signal, true)
  return (await res.json()) as T
}

export async function apiText(path: string): Promise<string> {
  return (await send('GET', path, undefined, undefined, true)).text()
}

/** Lit une ressource binaire avec le jeton de session : une tuile de la carte, qu'une balise <img> ne pourrait pas demander. */
export async function apiBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  return (await send('GET', path, undefined, signal, true)).blob()
}

/** Lit un flux d'événements (une ligne JSON par événement) et appelle onEvent au fur et à mesure. */
/*
 * Exécutions en vol depuis cette page : un flux POST /api/engine/run ouvert. Compté dès l'appel, avant la réponse du serveur :
 * la colonne de la console dit « Moteur, 1 en cours » sans attendre le relevé suivant de l'état (5 s), et ne montre jamais un
 * moteur au repos pendant qu'une commande tourne (recette du QA, P1).
 */
let executions = 0
const suiveursExecutions = new Set<() => void>()
const prevenirExecutions = (): void => {
  for (const f of suiveursExecutions) f()
}
/** Nombre d'exécutions en vol depuis cette page. */
export const executionsEnVol = (): number => executions
export function suivreExecutions(f: () => void): () => void {
  suiveursExecutions.add(f)
  return () => {
    suiveursExecutions.delete(f)
  }
}

export async function apiStream<E>(path: string, body: unknown, onEvent: (event: E) => void, signal?: AbortSignal): Promise<void> {
  if (path !== '/api/engine/run') return lireLeFlux(path, body, onEvent, signal)
  executions++
  prevenirExecutions()
  try {
    await lireLeFlux(path, body, onEvent, signal)
  } finally {
    executions--
    prevenirExecutions()
  }
}

async function lireLeFlux<E>(path: string, body: unknown, onEvent: (event: E) => void, signal?: AbortSignal): Promise<void> {
  const res = await send('POST', path, body, signal, true)
  if (!res.body) return
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let nl = buffer.indexOf('\n')
    while (nl >= 0) {
      const line = buffer.slice(0, nl).trim()
      buffer = buffer.slice(nl + 1)
      nl = buffer.indexOf('\n')
      if (line) onEvent(JSON.parse(line) as E)
    }
  }
  const last = buffer.trim()
  if (last) onEvent(JSON.parse(last) as E)
}

/** Propose un fichier à l'enregistrement à partir d'un texte déjà reçu du serveur local. */
export function saveText(filename: string, text: string, type = 'text/plain'): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err))
