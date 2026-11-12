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

export class SettingsStore {
  private current: Settings
  private readonly file: string | null

  constructor(file: string | null, defaults: Settings) {
    this.file = file
    const saved = file ? readJson<Partial<Settings>>(file, {}) : {}
    this.current = {
      model: saved.model ?? defaults.model,
      engine: { ...defaults.engine, ...saved.engine },
      allowlist: { ...defaults.allowlist, ...saved.allowlist },
      ollama: { ...defaults.ollama, ...saved.ollama },
    }
  }

  get(): Settings {
    return this.current
  }

  patch(patch: SettingsPatch): Settings {
    const next: Settings = {
      model: patch.model === undefined ? this.current.model : patch.model,
      engine: { ...this.current.engine, ...patch.engine },
      allowlist: { ...this.current.allowlist, ...patch.allowlist },
      ollama: { ...this.current.ollama, ...patch.ollama },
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
    if (this.file) writeJson(this.file, next)
    return next
  }
}

export class ScopeStore {
  private targets: ScopeTarget[]
  private readonly file: string | null

  constructor(file: string | null) {
    this.file = file
    this.targets = file ? readJson<ScopeTarget[]>(file, []) : []
  }

  list(): readonly ScopeTarget[] {
    return this.targets
  }

  add(input: ScopeInput): ScopeTarget {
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
    const target = this.targets.find((t) => t.id === id)
    if (!target) throw notFound('Cible introuvable dans le périmètre.')
    this.targets = this.targets.filter((t) => t.id !== id)
    this.save()
    return target
  }

  private save(): void {
    if (this.file) writeJson(this.file, this.targets)
  }
}
