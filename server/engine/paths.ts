/** Périmètre : dossiers autorisés en écriture, et hôtes autorisés pour les tests de ports. */
import fs from 'node:fs'
import path from 'node:path'
import type { ScopeTarget } from '../../shared/types.ts'

const win = path.win32

export type PathKind = 'file' | 'provider' | 'unc'

export interface ResolvedPath {
  kind: PathKind
  absolute: string
  inScope: boolean
}

export interface PathContext {
  cwd: string
  roots: string[]
  home: string
  /** Chemin réel d'un dossier existant, ou null. Remplaçable dans les tests. */
  realpath?: (p: string) => string | null
}

const defaultRealpath = (p: string): string | null => {
  try {
    return fs.realpathSync.native(p)
  } catch {
    return null
  }
}

/** Vrai si « child » est « root » ou se trouve dedans (comparaison insensible à la casse). */
export function isInside(child: string, root: string): boolean {
  const rel = win.relative(root.toLowerCase(), child.toLowerCase())
  return rel === '' || (!rel.startsWith('..') && !win.isAbsolute(rel))
}

/**
 * Suit les jonctions et liens du plus long dossier existant, pour qu'un lien placé dans le
 * périmètre ne permette pas d'écrire en dehors.
 */
function realAncestor(absolute: string, realpath: (p: string) => string | null): string {
  const parts = absolute.split(/[\\/]+/)
  const firstWild = parts.findIndex((part) => /[*?[\]]/.test(part))
  const fixed = firstWild < 0 ? parts : parts.slice(0, firstWild)
  const tail = firstWild < 0 ? [] : parts.slice(firstWild)
  for (let n = fixed.length; n > 0; n--) {
    const candidate = fixed.slice(0, n).join('\\') + (n === 1 ? '\\' : '')
    const real = realpath(candidate)
    if (real) return win.join(real, ...fixed.slice(n), ...tail)
  }
  return absolute
}

export function classifyPath(value: string, ctx: PathContext): ResolvedPath {
  const v = value.trim()
  if (/^[\\/]{2}/.test(v)) return { kind: 'unc', absolute: v, inScope: false }
  // HKLM:\…, Env:…, Registry::…, Microsoft.PowerShell.Core\FileSystem::… (deux caractères au moins avant « : »)
  if (/^[A-Za-z][\w.\\-]+:/.test(v)) return { kind: 'provider', absolute: v, inScope: false }
  const expanded = v === '~' || /^~[\\/]/.test(v) ? ctx.home + v.slice(1) : v
  const absolute = win.resolve(ctx.cwd, expanded)
  const realpath = ctx.realpath ?? defaultRealpath
  const real = realAncestor(absolute, realpath)
  const inScope = ctx.roots.some((root) => isInside(real, realpath(root) ?? win.resolve(root)))
  return { kind: 'file', absolute, inScope }
}

export function isLoopback(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '')
  return h === 'localhost' || h === '::1' || /^127(?:\.\d{1,3}){3}$/.test(h)
}

export function hostInScope(host: string, targets: readonly ScopeTarget[]): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (isLoopback(h)) return true
  return targets.some((t) => t.host === h || (t.includeSubdomains && h.endsWith(`.${t.host}`)))
}

const HOSTNAME = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/i
const IPV6 = /^[0-9a-f:]{2,39}$/i
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/

/** Nom d'hôte ou adresse IP unique : ni plage, ni masque, ni joker. */
export function isSingleHost(value: string): boolean {
  const v = value.replace(/^\[|\]$/g, '')
  // Que des chiffres, des points et des tirets : ce doit être une adresse IPv4 exacte, pas une plage (10.0.0.1-50).
  if (/^[\d.-]+$/.test(v)) return IPV4.test(v)
  return (HOSTNAME.test(v) && v.length <= 253) || (IPV6.test(v) && v.includes(':'))
}

/** Hôte d'une URL http(s), ou null si ce n'en est pas une. */
export function hostFromUrl(value: string): string | null {
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `http://${value}`
  try {
    const url = new URL(candidate)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    return host && isSingleHost(host) ? host : null
  } catch {
    return null
  }
}
