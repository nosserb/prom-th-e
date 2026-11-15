/** États partagés de l'interface : connexion au serveur local, activité en cours, état de la plateforme, notifications. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { PlatformStatus } from '@shared/types.ts'
import { ApiError, api, appairer, connect, demandeUnAppairage, errorMessage, executionsEnVol, statique, suivreExecutions } from './api.ts'

// ------------------------------------------------------------------ Connexion

/**
 * `statique` : la présentation publiée seule (B-plan 1.6). Aucun appel, aucune nouvelle tentative.
 * `appairage` : un téléphone que le serveur ne connaît pas encore, ou plus (Réglages, Téléphone, sur le PC). La console attend son
 * code, sans nouvelle tentative automatique.
 */
export type ConnectionPhase = 'connecting' | 'online' | 'offline' | 'statique' | 'appairage'

interface Connection {
  phase: ConnectionPhase
  version: string | null
  /** Vrai sur un téléphone appairé : la console est jointe par le réseau local. */
  remote: boolean
  /** Le nom de ce téléphone pour le serveur (« Chrome sur Android »). null sur le PC. */
  device: string | null
  /** En phase `appairage` : pourquoi le dernier appairage n'a pas abouti, avec les mots du serveur. null au premier affichage. */
  pairingError: string | null
  retry(): void
  /** À appeler quand un appel échoue parce que le serveur ne répond plus, ou ne reconnaît plus ce téléphone. */
  report(err: unknown): void
  /** Appaire ce téléphone avec le code du PC, puis charge la console. Rend le message du refus, ou null. */
  pair(code: string): Promise<string | null>
}

const ConnectionContext = createContext<Connection | null>(null)

/** Le mot de la page quand un téléphone appairé ne l'est plus (retiré sur le PC, ou accès fermé puis rouvert). */
const PLUS_APPAIRE = 'Ce téléphone n’est plus appairé avec la console. Demande un nouveau code sur le PC.'

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<ConnectionPhase>(() => (statique() ? 'statique' : 'connecting'))
  const [version, setVersion] = useState<string | null>(null)
  const [remote, setRemote] = useState(false)
  const [device, setDevice] = useState<string | null>(null)
  const [pairingError, setPairingError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (statique()) return
    let alive = true
    connect(attempt > 0)
      .then((s) => {
        if (!alive) return
        setVersion(s.version)
        setRemote(s.remote)
        setDevice(s.device)
        setPairingError(null)
        setPhase('online')
      })
      .catch((err: unknown) => {
        if (!alive) return
        if (demandeUnAppairage(err)) {
          // Le premier refus, sans code tenté, n'est pas une erreur : la page demande le code. Un code refusé garde ses mots.
          setPairingError(err.code === 'not_paired' ? null : err.message)
          setPhase('appairage')
        } else setPhase('offline')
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
    if (statique()) return
    failures.current = 0
    setPhase('connecting')
    setAttempt((n) => n + 1)
  }, [])
  const report = useCallback((err: unknown) => {
    if (err instanceof ApiError && err.offline) setPhase('offline')
    else if (err instanceof ApiError && err.code === 'not_paired') {
      setPairingError(PLUS_APPAIRE)
      setPhase('appairage')
    }
  }, [])
  const pair = useCallback(async (code: string): Promise<string | null> => {
    try {
      await appairer(code)
    } catch (err) {
      const message = errorMessage(err)
      setPairingError(message)
      return message
    }
    setPairingError(null)
    failures.current = 0
    setPhase('connecting')
    setAttempt((n) => n + 1)
    return null
  }, [])

  const value = useMemo(() => ({ phase, version, remote, device, pairingError, retry, report, pair }), [phase, version, remote, device, pairingError, retry, report, pair])
  return <ConnectionContext.Provider value={value}>{children}</ConnectionContext.Provider>
}

export function useConnection(): Connection {
  const ctx = useContext(ConnectionContext)
  if (!ctx) throw new Error('ConnectionProvider manquant')
  return ctx
}

// ------------------------------------------------------------------ Activité en cours (MVT 18)

/*
 * Signal d'activité : vrai tant qu'une commande ou le modèle tourne, lancé depuis cette page. La flamme du menu vacille sur ce
 * signal, et seulement sur lui (ARB 2.6). Synchrone : la flamme part dans l'image qui suit le lancement (moins de 120 ms).
 */
let activites = 0
const suiveursActivite = new Set<() => void>()
const prevenirActivite = (): void => {
  for (const f of suiveursActivite) f()
}

/** Une activité commence. Rend la fonction qui la termine (sans effet au second appel). */
export function commencerActivite(): () => void {
  activites++
  prevenirActivite()
  let finie = false
  return () => {
    if (finie) return
    finie = true
    activites--
    prevenirActivite()
  }
}

const suivreActivite = (f: () => void): (() => void) => {
  suiveursActivite.add(f)
  return () => {
    suiveursActivite.delete(f)
  }
}
const enActivite = (): boolean => activites > 0

/** Vrai tant qu'au moins une activité est en cours. */
export function useActivite(): boolean {
  return useSyncExternalStore(suivreActivite, enActivite, () => false)
}

const nombreDActivites = (): number => activites
/** Nombre d'activités en cours (une exécution du terminal en est une). */
export function useNombreDActivites(): number {
  return useSyncExternalStore(suivreActivite, nombreDActivites, () => 0)
}

/** Nombre d'exécutions en vol depuis cette page (services/api.ts), avant que l'état du serveur ne les compte. */
export function useExecutionsEnVol(): number {
  return useSyncExternalStore(suivreExecutions, executionsEnVol, () => 0)
}

/** Signale une activité tant que `actif` est vrai et que le composant est monté (exécution, réponse du modèle, audit). */
export function useSignalerActivite(actif: boolean): void {
  useEffect(() => (actif ? commencerActivite() : undefined), [actif])
}

// ------------------------------------------------------------------ État de la plateforme

/**
 * État mémorisé : une réponse identique à la précédente rend l'objet précédent, et chaque partie inchangée garde son identité.
 * Le relevé toutes les 5 s ne redessine donc que ce qui a changé (lignes mémorisées, liste blanche : ARB 1.1 ligne 11).
 */
export function partager<T>(avant: T, apres: T): T {
  if (Object.is(avant, apres)) return avant
  if (typeof avant !== 'object' || typeof apres !== 'object' || avant === null || apres === null) return apres
  if (Array.isArray(avant) !== Array.isArray(apres)) return apres
  if (Array.isArray(avant) && Array.isArray(apres)) {
    const lignes = apres.map((v, i) => partager(avant[i], v))
    return (lignes.length === avant.length && lignes.every((v, i) => v === avant[i]) ? avant : lignes) as T
  }
  const a = avant as Record<string, unknown>
  const b = apres as Record<string, unknown>
  const cles = Object.keys(b)
  const out: Record<string, unknown> = {}
  let pareil = cles.length === Object.keys(a).length
  for (const k of cles) {
    out[k] = partager(a[k], b[k])
    if (out[k] !== a[k] || !(k in a)) pareil = false
  }
  return (pareil ? avant : out) as T
}

interface StatusState {
  status: PlatformStatus | null
  error: string | null
  /** Aller-retour interface ↔ serveur, mesuré à chaque rafraîchissement. */
  latencyMs: number | null
  updatedAt: number | null
  refresh(): void
}

const StatusContext = createContext<StatusState | null>(null)
/** L'état seul, mémorisé : il ne change d'identité que si les données changent, pas à chaque relevé. */
const PlatformContext = createContext<PlatformStatus | null>(null)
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
        setStatus((avant) => partager(avant, next))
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

  // Une activité finit (commande terminée ou annulée, réponse du modèle, audit) : l'état est relu tout de suite. Sans cela, le
  // relevé pris pendant l'exécution laissait « Moteur, 1 en cours » jusqu'à 5 s après la fin. Le serveur a déjà retiré
  // l'exécution quand le flux se ferme, et une réponse plus ancienne arrivée après est ignorée (alive).
  useEffect(() => {
    let avant = activites
    return suivreActivite(() => {
      if (activites < avant) setTick((n) => n + 1)
      avant = activites
    })
  }, [])

  const refresh = useCallback(() => setTick((n) => n + 1), [])
  const value = useMemo(() => ({ status, error, latencyMs, updatedAt, refresh }), [status, error, latencyMs, updatedAt, refresh])
  return (
    <StatusContext.Provider value={value}>
      <PlatformContext.Provider value={status}>{children}</PlatformContext.Provider>
    </StatusContext.Provider>
  )
}

export function useStatus(): StatusState {
  const ctx = useContext(StatusContext)
  if (!ctx) throw new Error('StatusProvider manquant')
  return ctx
}

/**
 * L'état de la plateforme seul. Un composant qui ne lit que lui n'est pas redessiné par la latence et l'heure relevées à chaque
 * rafraîchissement, seulement quand une donnée change.
 */
export function usePlatformStatus(): PlatformStatus | null {
  return useContext(PlatformContext)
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
      // La durée d'affichage appartient au composant qui les montre (Toasts, dans Overlay.tsx).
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
