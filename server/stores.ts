/** Données persistantes : réglages, périmètre autorisé. Fichiers JSON écrits de façon atomique. */
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { SettingsPatch, ScopeInput } from '../shared/schemas.ts'
import type { ScopeTarget, Settings } from '../shared/types.ts'
import { badRequest, notFound } from './errors.ts'
import { isLoopback } from './engine/paths.ts'

export function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T
  } catch {
    return fallback
  }
}

/** Écrit dans un fichier voisin puis renomme : un arrêt brutal ne laisse pas de fichier à moitié écrit. */
export function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8')
  fs.renameSync(tmp, file)
}

/** Date de modification d'un fichier, ou 0 s'il n'existe pas. */
const stamp = (file: string | null): number => (file ? (fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0) : 0)

export class SettingsStore {
  private current: Settings
  private readonly file: string | null
  private readonly defaults: Settings
  private seen = 0

  constructor(file: string | null, defaults: Settings) {
    this.file = file
    this.defaults = defaults
    this.current = this.read()
  }

  private read(): Settings {
    const saved = this.file ? readJson<Partial<Settings>>(this.file, {}) : {}
    this.seen = stamp(this.file)
    return {
      model: saved.model ?? this.defaults.model,
      engine: { ...this.defaults.engine, ...saved.engine },
      allowlist: { ...this.defaults.allowlist, ...saved.allowlist },
      policy: saved.policy ?? this.defaults.policy,
      ollama: { ...this.defaults.ollama, ...saved.ollama },
      search: { ...this.defaults.search, ...saved.search },
      fullCyber: saved.fullCyber ?? this.defaults.fullCyber,
      autoRun: saved.autoRun ?? this.defaults.autoRun,
    }
  }

  /** La console et la TUI partagent ce fichier : il est relu dès que l'autre l'a modifié. */
  get(): Settings {
    if (this.file && stamp(this.file) !== this.seen) this.current = this.read()
    return this.current
  }

  patch(patch: SettingsPatch): Settings {
    const base = this.get()
    const next: Settings = {
      model: patch.model === undefined ? base.model : patch.model,
      engine: { ...base.engine, ...patch.engine },
      allowlist: { ...base.allowlist, ...patch.allowlist },
      policy: patch.policy ?? base.policy,
      ollama: { ...base.ollama, ...patch.ollama },
      search: { ...base.search, ...patch.search },
      fullCyber: patch.fullCyber ?? base.fullCyber,
      autoRun: patch.autoRun ?? base.autoRun,
    }
    if (patch.engine?.roots) {
      next.engine.roots = patch.engine.roots.map((root) => {
        const resolved = path.win32.resolve(root)
        if (!path.win32.isAbsolute(root) || /^[\\/]{2}/.test(root)) throw badRequest(`« ${root} » doit être un chemin local absolu.`)
        if (path.win32.parse(resolved).root === resolved) throw badRequest('Un lecteur entier ne peut pas être autorisé en écriture.')
        let stat: fs.Stats
        try {
          stat = fs.statSync(resolved)
        } catch {
          throw badRequest(`Le dossier « ${resolved} » n’existe pas.`)
        }
        if (!stat.isDirectory()) throw badRequest(`« ${resolved} » n’est pas un dossier.`)
        return resolved
      })
    }
    this.current = next
    if (this.file) {
      writeJson(this.file, next)
      this.seen = stamp(this.file)
    }
    return next
  }
}

export class ScopeStore {
  private targets: ScopeTarget[] = []
  private readonly file: string | null
  private seen = 0

  constructor(file: string | null) {
    this.file = file
    this.reload()
  }

  private reload(): void {
    this.targets = this.file ? readJson<ScopeTarget[]>(this.file, []) : this.targets
    this.seen = stamp(this.file)
  }

  list(): readonly ScopeTarget[] {
    if (this.file && stamp(this.file) !== this.seen) this.reload()
    return this.targets
  }

  add(input: ScopeInput): ScopeTarget {
    this.list()
    if (isLoopback(input.host)) throw badRequest('La machine locale est toujours autorisée, inutile de la déclarer.')
    if (this.targets.some((t) => t.host === input.host)) throw badRequest(`« ${input.host} » est déjà dans le périmètre.`)
    if (this.targets.length >= 100) throw badRequest('Le périmètre est limité à 100 cibles.')
    const target: ScopeTarget = {
      id: randomBytes(6).toString('hex'),
      host: input.host,
      note: input.note,
      includeSubdomains: input.includeSubdomains,
      attestedAt: new Date().toISOString(),
    }
    this.targets = [...this.targets, target]
    this.save()
    return target
  }

  remove(id: string): ScopeTarget {
    const target = this.list().find((t) => t.id === id)
    if (!target) throw notFound('Cible introuvable dans le périmètre.')
    this.targets = this.targets.filter((t) => t.id !== id)
    this.save()
    return target
  }

  private save(): void {
    if (!this.file) return
    writeJson(this.file, this.targets)
    this.seen = stamp(this.file)
  }
}
