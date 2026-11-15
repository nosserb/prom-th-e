/**
 * Journal des actions : des fichiers JSONL en ajout seul.
 *
 * La console écrit dans son propre fichier. Elle lit aussi, sans jamais y écrire, le journal que
 * tient la TUI « prmt » : le tableau de bord montre ainsi l'activité des deux interfaces.
 */
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { JournalEntry, JournalKind, JournalOutcome } from '../shared/types.ts'

export interface JournalQuery {
  kind?: JournalKind
  outcome?: JournalOutcome
  q?: string
  limit?: number
  /** Ne renvoie que les entrées antérieures à cet identifiant (pagination). */
  before?: string
}

export type NewEntry = Omit<JournalEntry, 'id' | 'at'>

const KINDS = new Set<string>(['command', 'refusal', 'audit', 'ai', 'search', 'scope', 'settings', 'security', 'system'])
const OUTCOMES = new Set<string>(['ok', 'error', 'refused', 'cancelled', 'info'])

/** Une ligne de journal lisible, ou null si elle est abîmée ou d'un format inconnu. */
export function parseEntry(line: string): JournalEntry | null {
  if (!line.trim()) return null
  try {
    const e = JSON.parse(line) as Partial<JournalEntry>
    if (typeof e.id !== 'string' || typeof e.at !== 'string' || typeof e.title !== 'string') return null
    if (!KINDS.has(String(e.kind)) || !OUTCOMES.has(String(e.outcome)) || Number.isNaN(Date.parse(e.at))) return null
    return e as JournalEntry
  } catch {
    return null
  }
}

const sizeOf = (file: string): number => fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0

export class Journal {
  private entries: JournalEntry[] = []
  private readonly file: string | null
  private readonly extra: readonly string[]
  private readonly keep: number
  /** Ajouté aux données de chaque entrée : l'appareil quand la requête vient du téléphone. */
  private readonly tag: () => Record<string, unknown> | null
  /** Taille connue de chaque fichier : s'il a grossi, un autre processus y a écrit. */
  private readonly sizes = new Map<string, number>()

  /** file null : journal en mémoire seulement (tests). extra : journaux lus mais jamais écrits. */
  constructor(file: string | null, options: { keep?: number; extra?: readonly string[]; tag?: () => Record<string, unknown> | null } = {}) {
    this.file = file
    this.extra = options.extra ?? []
    this.keep = options.keep ?? 5000
    this.tag = options.tag ?? (() => null)
    if (file) fs.mkdirSync(path.dirname(file), { recursive: true })
    this.load()
  }

  private sources(): string[] {
    return [...(this.file ? [this.file] : []), ...this.extra]
  }

  private load(): void {
    const sources = this.sources()
    if (sources.length === 0) return
    const all: JournalEntry[] = []
    for (const source of sources) {
      this.sizes.set(source, sizeOf(source))
      let text: string
      try {
        text = fs.readFileSync(source, 'utf8')
      } catch {
        continue
      }
      for (const line of text.split('\n').slice(-this.keep)) {
        const entry = parseEntry(line)
        if (entry) all.push(entry)
      }
    }
    // Le tri est stable : à date égale, l'ordre d'écriture est conservé.
    all.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    this.entries = all.slice(-this.keep)
  }

  /** Relit les fichiers si l'un d'eux a changé depuis la dernière lecture. */
  private refresh(): void {
    for (const source of this.sources()) {
      if (sizeOf(source) !== (this.sizes.get(source) ?? 0)) {
        this.load()
        return
      }
    }
  }

  add(entry: NewEntry): JournalEntry {
    this.refresh()
    const tag = this.tag()
    const full: JournalEntry = { id: randomBytes(8).toString('hex'), at: new Date().toISOString(), ...entry, ...(tag ? { data: { ...entry.data, ...tag } } : {}) }
    this.entries.push(full)
    if (this.entries.length > this.keep) this.entries.splice(0, this.entries.length - this.keep)
    if (this.file) {
      try {
        fs.appendFileSync(this.file, `${JSON.stringify(full)}\n`, 'utf8')
        this.sizes.set(this.file, sizeOf(this.file))
      } catch {
        /* disque plein ou fichier verrouillé : l'entrée reste en mémoire */
      }
    }
    return full
  }

  /** Entrées de la plus récente à la plus ancienne. */
  query(query: JournalQuery = {}): JournalEntry[] {
    this.refresh()
    const limit = Math.min(Math.max(query.limit ?? 100, 1), 500)
    const needle = query.q?.trim().toLowerCase()
    const out: JournalEntry[] = []
    let passed = query.before === undefined
    for (let i = this.entries.length - 1; i >= 0 && out.length < limit; i--) {
      const e = this.entries[i]
      if (!e) continue
      if (!passed) {
        if (e.id === query.before) passed = true
        continue
      }
      if (query.kind && e.kind !== query.kind) continue
      if (query.outcome && e.outcome !== query.outcome) continue
      if (needle && !`${e.title}\n${e.detail ?? ''}`.toLowerCase().includes(needle)) continue
      out.push(e)
    }
    return out
  }

  all(): readonly JournalEntry[] {
    this.refresh()
    return this.entries
  }

  get size(): number {
    this.refresh()
    return this.entries.length
  }

  exportText(): string {
    return this.all().map((e) => JSON.stringify(e)).join('\n')
  }
}
