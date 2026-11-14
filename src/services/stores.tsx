/** États partagés de l'interface : connexion au serveur local, état de la plateforme, notifications. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { PlatformStatus } from '@shared/types.ts'
import { ApiError, api, connect, errorMessage } from './api.ts'

// ------------------------------------------------------------------ Connexion

export type ConnectionPhase = 'connecting' | 'online' | 'offline'

interface Connection {
  phase: ConnectionPhase
  version: string | null
  retry(): void
  /** À appeler quand un appel échoue parce que le serveur ne répond plus. */
  report(err: unknown): void
}

const ConnectionContext = createContext<Connection | null>(null)

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<ConnectionPhase>('connecting')
  const [version, setVersion] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    connect(attempt > 0)
      .then((s) => {
        if (!alive) return
        setVersion(s.version)
        setPhase('online')
      })
      .catch(() => {
        if (alive) setPhase('offline')
      })
    return () => {
      alive = false
    }
  }, [attempt])

  // Hors ligne : nouvelles tentatives de plus en plus espacées (5 s, 10 s, 20 s… une minute au plus), sans bruit.
  const failures = useRef(0)
  useEffect(() => {
    if (phase === 'online') failures.current = 0
    if (phase !== 'offline') return
    const delay = Math.min(60_000, 5000 * 2 ** Math.min(failures.current, 4))
    failures.current++
    const timer = setTimeout(() => setAttempt((n) => n + 1), delay)
    return () => clearTimeout(timer)
  }, [phase, attempt])

  const retry = useCallback(() => {
    failures.current = 0
    setPhase('connecting')
    setAttempt((n) => n + 1)
  }, [])
  const report = useCallback((err: unknown) => {
    if (err instanceof ApiError && err.offline) setPhase('offline')
  }, [])

  const value = useMemo(() => ({ phase, version, retry, report }), [phase, version, retry, report])
  return <ConnectionContext.Provider value={value}>{children}</ConnectionContext.Provider>
}

export function useConnection(): Connection {
  const ctx = useContext(ConnectionContext)
  if (!ctx) throw new Error('ConnectionProvider manquant')
  return ctx
}

// ------------------------------------------------------------------ État de la plateforme

interface StatusState {
  status: PlatformStatus | null
  error: string | null
  /** Aller-retour interface ↔ serveur, mesuré à chaque rafraîchissement. */
  latencyMs: number | null
  updatedAt: number | null
  refresh(): void
}

const StatusContext = createContext<StatusState | null>(null)
const REFRESH_MS = 5000

export function StatusProvider({ children }: { children: ReactNode }) {
  const { phase, report } = useConnection()
  const [status, setStatus] = useState<PlatformStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [latencyMs, setLatency] = useState<number | null>(null)
  const [updatedAt, setUpdatedAt] = useState<number | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (phase !== 'online') return
    let alive = true
    const load = async (): Promise<void> => {
      if (document.hidden) return
      const started = performance.now()
      try {
        const next = await api<PlatformStatus>('GET', '/api/status')
        if (!alive) return
        setStatus(next)
        setError(null)
        setLatency(Math.round(performance.now() - started))
        setUpdatedAt(Date.now())
      } catch (err) {
        if (!alive) return
        report(err)
        setError(errorMessage(err))
      }
    }
    void load()
    const timer = setInterval(() => void load(), REFRESH_MS)
    const onVisible = (): void => void load()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [phase, tick, report])

  const refresh = useCallback(() => setTick((n) => n + 1), [])
  const value = useMemo(() => ({ status, error, latencyMs, updatedAt, refresh }), [status, error, latencyMs, updatedAt, refresh])
  return <StatusContext.Provider value={value}>{children}</StatusContext.Provider>
}

export function useStatus(): StatusState {
  const ctx = useContext(StatusContext)
  if (!ctx) throw new Error('StatusProvider manquant')
  return ctx
}

// ------------------------------------------------------------------ Notifications

export type ToastTone = 'ok' | 'erreur' | 'info'

export interface Toast {
  id: number
  tone: ToastTone
  title: string
  body?: string
}

const ToastContext = createContext<((tone: ToastTone, title: string, body?: string) => void) | null>(null)
const ToastListContext = createContext<{ toasts: Toast[]; dismiss(id: number): void }>({ toasts: [], dismiss: () => undefined })

const NOTIFICATIONS_MAX = 4

/** Fait la place d'une notification de plus. Si la file ne contient que des erreurs, elle s'allonge plutôt que d'en perdre une. */
function evincer(list: Toast[]): Toast[] {
  if (list.length < NOTIFICATIONS_MAX) return list
  const i = list.findIndex((t) => t.tone !== 'erreur')
  return i < 0 ? list : [...list.slice(0, i), ...list.slice(i + 1)]
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(1)
  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), [])
  const push = useCallback(
    (tone: ToastTone, title: string, body?: string) => {
      const id = nextId.current++
      // Quatre au plus. Au-delà, la plus ancienne qui n'est pas une erreur part : une erreur ne part que sur sa croix (MVT 9).
      // La durée d'affichage appartient au composant qui les montre (ui.tsx pour l'héritage, Overlay.tsx ensuite).
      setToasts((list) => [...evincer(list), { id, tone, title, ...(body ? { body } : {}) }])
    },
    [],
  )
  const list = useMemo(() => ({ toasts, dismiss }), [toasts, dismiss])
  return (
    <ToastContext.Provider value={push}>
      <ToastListContext.Provider value={list}>{children}</ToastListContext.Provider>
    </ToastContext.Provider>
  )
}

export function useToast(): (tone: ToastTone, title: string, body?: string) => void {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('ToastProvider manquant')
  return ctx
}

export const useToastList = (): { toasts: Toast[]; dismiss(id: number): void } => useContext(ToastListContext)

// ------------------------------------------------------------------ Chargement de données

export interface Loaded<T> {
  data: T | null
  loading: boolean
  error: string | null
  reload(): void
}

/** Charge une ressource de l'API et expose ses trois états : chargement, erreur, donnée. */
export function useLoad<T>(path: string | null, deps: readonly unknown[] = []): Loaded<T> {
  const { phase, report } = useConnection()
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: string | null }>({ data: null, loading: path !== null, error: null })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (path === null || phase !== 'online') return
    const controller = new AbortController()
    setState((s) => ({ ...s, loading: true, error: null }))
    api<T>('GET', path, undefined, controller.signal)
      .then((data) => setState({ data, loading: false, error: null }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        report(err)
        setState((s) => ({ data: s.data, loading: false, error: errorMessage(err) }))
      })
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, phase, tick, report, ...deps])

  const reload = useCallback(() => setTick((n) => n + 1), [])
  return { ...state, reload }
}
