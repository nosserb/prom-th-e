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

/**
 * Valide un changement de dossier (« cd ») : le dossier doit exister et se trouver dans les dossiers autorisés.
 * Renvoie le chemin réel, ou une raison lisible.
 */
export function resolveDirectory(from: string, to: string, roots: readonly string[], home: string): { ok: true; cwd: string } | { ok: false; code: string; message: string } {
  const found = existingDirectory(from, to, home)
  if (!found.ok) return found
  if (!roots.some((root) => isInside(found.cwd, root))) return { ok: false, code: 'cwd_out_of_scope', message: `« ${found.cwd} » est en dehors des dossiers autorisés (${roots.join(', ')}).` }
  return found
}

/** Chemin réel d'un dossier local existant (les jonctions sont suivies). Les chemins réseau sont refusés. */
export function existingDirectory(from: string, to: string, home: string): { ok: true; cwd: string } | { ok: false; code: string; message: string } {
  const expanded = to === '~' || /^~[\\/]/.test(to) ? home + to.slice(1) : to
  if (/^[\\/]{2}/.test(expanded) || /^[\\/]{2}/.test(from)) return { ok: false, code: 'bad_cwd', message: 'Les chemins réseau ne sont pas autorisés.' }
  const wanted = win.resolve(from, expanded)
  try {
    const real = fs.realpathSync.native(wanted)
    if (!fs.statSync(real).isDirectory()) throw new Error('pas un dossier')
    if (/^[\\/]{2}/.test(real)) return { ok: false, code: 'bad_cwd', message: 'Les chemins réseau ne sont pas autorisés.' }
    return { ok: true, cwd: real }
  } catch {
    return { ok: false, code: 'bad_cwd', message: `Le dossier « ${wanted} » n’existe pas.` }
  }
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

const IPV4_INSIDE = /(?<![\d.])((?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d))(\/\d{1,2}|-\d{1,3})?(?![\d.])/g
const URL_HOST = /\b[a-z][a-z0-9+.-]*:\/\/(?:[^\/\s@]*@)?(\[[0-9a-f:]+\]|[^\/\s:?#]+)/gi

/**
 * Machines qu'un argument désigne en clair : adresses IPv4 (seules, avec un port, un masque ou une plage) et
 * hôtes d'URL. Sert à contrôler le périmètre d'une commande que la politique ne sait pas analyser
 * (« python scan.py 10.0.0.5 »). Une plage ou un masque est rendu tel quel : il ne peut jamais être dans le périmètre.
 */
export function mentionedHosts(value: string): string[] {
  const hosts: string[] = []
  for (const m of value.matchAll(URL_HOST)) if (!/^file:/i.test(m[0])) hosts.push((m[1] ?? '').toLowerCase().replace(/^\[|\]$/g, ''))
  for (const m of value.matchAll(IPV4_INSIDE)) hosts.push(`${m[1] ?? ''}${m[2] ?? ''}`)
  return [...new Set(hosts.filter(Boolean))]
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
