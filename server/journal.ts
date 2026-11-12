/** Journal des actions : un fichier JSONL en ajout seul, relu au démarrage. */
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

export class Journal {
  private entries: JournalEntry[] = []
  private readonly file: string | null
  private readonly keep: number

  /** file null : journal en mémoire seulement (tests). */
  constructor(file: string | null, keep = 5000) {
    this.file = file
    this.keep = keep
    if (!file) return
    fs.mkdirSync(path.dirname(file), { recursive: true })
    if (!fs.existsSync(file)) return
    const lines = fs.readFileSync(file, 'utf8').split('\n')
    for (const line of lines.slice(-keep)) {
      if (!line.trim()) continue
      try {
        const entry = JSON.parse(line) as JournalEntry
        if (typeof entry.id === 'string' && typeof entry.at === 'string') this.entries.push(entry)
      } catch {
        /* ligne abîmée : ignorée, le reste du journal reste lisible */
      }
    }
  }

  add(entry: NewEntry): JournalEntry {
    const full: JournalEntry = { id: randomBytes(8).toString('hex'), at: new Date().toISOString(), ...entry }
    this.entries.push(full)
    if (this.entries.length > this.keep) this.entries.splice(0, this.entries.length - this.keep)
    if (this.file) {
      try {
        fs.appendFileSync(this.file, `${JSON.stringify(full)}\n`, 'utf8')
      } catch {
        /* disque plein ou fichier verrouillé : l'entrée reste en mémoire */
      }
    }
    return full
  }

  /** Entrées de la plus récente à la plus ancienne. */
  query(query: JournalQuery = {}): JournalEntry[] {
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
    return this.entries
  }

  get size(): number {
    return this.entries.length
  }

  exportText(): string {
    return this.entries.map((e) => JSON.stringify(e)).join('\n')
  }
}
