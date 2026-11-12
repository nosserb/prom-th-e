/** Routage par ancre : #console, #console-terminal… Les autres ancres restent de simples liens internes de la présentation. */
import { useSyncExternalStore } from 'react'
import type { ModuleId } from '@shared/types.ts'

export type Route =
  | { page: 'landing'; anchor: string | null }
  | { page: 'dashboard' }
  | { page: 'terminal' }
  | { page: 'brain' }
  | { page: 'audits' }
  | { page: 'audit'; module: ModuleId }
  | { page: 'reports' }
  | { page: 'journal' }
  | { page: 'settings' }

const MODULES: readonly ModuleId[] = ['surface', 'ports', 'headers', 'tls', 'web', 'exposure', 'config', 'files']

export function parseRoute(hash: string): Route {
  const name = hash.replace(/^#/, '')
  switch (name) {
    case 'console':
      return { page: 'dashboard' }
    case 'console-terminal':
      return { page: 'terminal' }
    case 'console-ia':
      return { page: 'brain' }
    case 'console-audits':
      return { page: 'audits' }
    case 'console-rapports':
      return { page: 'reports' }
    case 'console-journal':
      return { page: 'journal' }
    case 'console-reglages':
      return { page: 'settings' }
    default: {
      const m = /^console-audit-([a-z]+)$/.exec(name)
      const found = MODULES.find((id) => id === m?.[1])
      if (found) return { page: 'audit', module: found }
      return { page: 'landing', anchor: name || null }
    }
  }
}

export function href(route: Route): string {
  switch (route.page) {
    case 'landing':
      return route.anchor ? `#${route.anchor}` : '#accueil'
    case 'dashboard':
      return '#console'
    case 'terminal':
      return '#console-terminal'
    case 'brain':
      return '#console-ia'
    case 'audits':
      return '#console-audits'
    case 'audit':
      return `#console-audit-${route.module}`
    case 'reports':
      return '#console-rapports'
    case 'journal':
      return '#console-journal'
    case 'settings':
      return '#console-reglages'
  }
}

const subscribe = (notify: () => void): (() => void) => {
  window.addEventListener('hashchange', notify)
  return () => window.removeEventListener('hashchange', notify)
}

export function useHash(): string {
  return useSyncExternalStore(subscribe, () => window.location.hash, () => '')
}

export function navigate(route: Route): void {
  window.location.hash = href(route)
}
