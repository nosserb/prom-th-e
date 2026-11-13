/** Journal : la trace de chaque commande, refus, audit, réponse du modèle et changement de réglage. */
import { ChevronDown, ChevronRight, Download, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { JournalEntry, JournalKind, JournalOutcome } from '@shared/types.ts'
import { PageHead } from '@/components/Text.tsx'
import { Empty, ErrorBlock, Ps, Skeleton, Spinner } from '@/components/ui.tsx'
import { cx, dateTime, fr, num } from '@/lib/format.ts'
import { api, apiText, errorMessage, saveText } from '@/services/api.ts'
import { useConnection, useToast } from '@/services/stores.tsx'

const KINDS: readonly { id: JournalKind | 'all'; label: string }[] = [
  { id: 'all', label: 'Tout' },
  { id: 'command', label: 'Commandes' },
  { id: 'refusal', label: 'Refus' },
  { id: 'audit', label: 'Audits' },
  { id: 'ai', label: 'Cerveau' },
  { id: 'scope', label: 'Périmètre' },
  { id: 'settings', label: 'Réglages' },
  { id: 'security', label: 'Garde' },
  { id: 'system', label: 'Système' },
]
const KIND_LABEL: Record<JournalKind, string> = { command: 'Commande', refusal: 'Refus', audit: 'Audit', ai: 'Cerveau', scope: 'Périmètre', settings: 'Réglages', security: 'Garde', system: 'Système' }
const OUTCOME: Record<JournalOutcome, { label: string; tone: string }> = {
  ok: { label: 'réussi', tone: 'badge-ok' },
  error: { label: 'échec', tone: 'badge-danger' },
  refused: { label: 'refusé', tone: 'badge-alerte' },
  cancelled: { label: 'annulé', tone: '' },
  info: { label: 'info', tone: '' },
}
const PAGE = 60

function Row({ entry }: { entry: JournalEntry }) {
  const [open, setOpen] = useState(false)
  const command = typeof entry.data?.command === 'string' ? entry.data.command : null
  const tail = typeof entry.data?.tail === 'string' ? entry.data.tail : null
  const rest = entry.data ? Object.fromEntries(Object.entries(entry.data).filter(([k]) => k !== 'command' && k !== 'tail')) : null
  return (
    <>
      <tr className={cx('journal-ligne', open && 'ouverte')}>
        <td>
          <button type="button" className="btn btn-nu btn-s btn-carre" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? 'Replier le détail' : 'Voir le détail'}>
            {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
        </td>
        <td className="num t2" style={{ whiteSpace: 'nowrap' }}>
          {dateTime(entry.at)}
        </td>
        <td>{KIND_LABEL[entry.kind]}</td>
        <td className="operation">
          <span className={command ? 'mono' : undefined}>{entry.title}</span>
          {entry.data?.origin === 'tui' ? <span className="badge badge-origine" title="Action faite dans la TUI prmt">TUI</span> : null}
        </td>
        <td>
          <span className={`badge ${OUTCOME[entry.outcome].tone}`}>{OUTCOME[entry.outcome].label}</span>
        </td>
      </tr>
      {open ? (
        <tr className="journal-detail">
          <td />
          <td colSpan={4}>
            <div className="pile">
              {command ? <Ps code={command} block /> : null}
              {entry.detail ? <p className="t2" style={{ whiteSpace: 'pre-wrap' }}>{entry.detail}</p> : null}
              {tail ? (
                <div>
                  <p className="t3" style={{ marginBottom: 6 }}>Fin de la sortie</p>
                  <pre className="sortie">{tail}</pre>
                </div>
              ) : null}
              {rest && Object.keys(rest).length > 0 ? <pre className="ps ps-bloc donnees">{JSON.stringify(rest, null, 2)}</pre> : null}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  )
}

export default function JournalPage() {
  const { report } = useConnection()
  const toast = useToast()
  const [kind, setKind] = useState<JournalKind | 'all'>('all')
  const [outcome, setOutcome] = useState<JournalOutcome | 'all'>('all')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [entries, setEntries] = useState<JournalEntry[] | null>(null)
  const [total, setTotal] = useState(0)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  // La recherche part 300 ms après la dernière frappe.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300)
    return () => clearTimeout(timer)
  }, [query])

  const load = async (before?: string): Promise<void> => {
    setLoading(true)
    setError(null)
    const params = new URLSearchParams({ limit: String(PAGE) })
    if (kind !== 'all') params.set('kind', kind)
    if (outcome !== 'all') params.set('outcome', outcome)
    if (search) params.set('q', search)
    if (before) params.set('before', before)
    try {
      const res = await api<{ entries: JournalEntry[]; total: number }>('GET', `/api/journal?${params.toString()}`)
      setEntries((old) => (before && old ? [...old, ...res.entries] : res.entries))
      setTotal(res.total)
      setMore(res.entries.length === PAGE)
    } catch (err) {
      report(err)
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, outcome, search])

  const exportAll = async (): Promise<void> => {
    setExporting(true)
    try {
      saveText(`promethee-journal-${new Date().toISOString().slice(0, 10)}.jsonl`, await apiText('/api/journal/export'), 'application/x-ndjson')
    } catch (err) {
      toast('erreur', 'Export impossible', errorMessage(err))
    } finally {
      setExporting(false)
    }
  }

  const last = entries?.[entries.length - 1]

  return (
    <div className="page">
      <PageHead
        kicker="Tracer"
        title="Journal"
        actions={
          <button type="button" className="btn btn-trait btn-s" onClick={() => void exportAll()} disabled={exporting || total === 0}>
            {exporting ? <Spinner size={14} /> : <Download size={14} />} Exporter en JSONL
          </button>
        }
      >
        {fr(`Chaque action passe par ici : commandes exécutées ou refusées, audits, réponses du modèle, cibles déclarées. Les actions faites dans la TUI prmt y figurent aussi, marquées TUI. ${num(total)} entrées conservées dans des fichiers en ajout seul.`)}
      </PageHead>

      <section className="carte carte-reflet">
        <div className="carte-corps filtres">
          <div className="segments" role="group" aria-label="Type d’entrée">
            {KINDS.map((k) => (
              <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>
                {k.label}
              </button>
            ))}
          </div>
          <label className="champ-ligne">
            <span className="sr">Résultat</span>
            <select className="saisie" value={outcome} onChange={(e) => setOutcome(e.target.value as JournalOutcome | 'all')}>
              <option value="all">Tous les résultats</option>
              <option value="ok">Réussi</option>
              <option value="error">Échec</option>
              <option value="refused">Refusé</option>
              <option value="cancelled">Annulé</option>
              <option value="info">Information</option>
            </select>
          </label>
          <label className="champ-ligne recherche">
            <Search size={15} />
            <span className="sr">Rechercher dans le journal</span>
            <input className="saisie" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher une commande, une cible…" />
          </label>
        </div>
        {error ? <div className="carte-corps"><ErrorBlock message={error} onRetry={() => void load()} /></div> : null}
        {entries === null && loading ? (
          <div className="carte-corps pile">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} height={34} />
            ))}
          </div>
        ) : entries && entries.length === 0 ? (
          <Empty title="Aucune entrée">{kind === 'all' && outcome === 'all' && !search ? 'Le journal se remplit dès la première action.' : 'Aucune entrée ne correspond à ces filtres.'}</Empty>
        ) : (
          <div className="tableau-zone">
            <table className="tableau">
              <thead>
                <tr>
                  <th style={{ width: 44 }}>
                    <span className="sr">Détail</span>
                  </th>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Opération</th>
                  <th>Résultat</th>
                </tr>
              </thead>
              <tbody>
                {(entries ?? []).map((e) => (
                  <Row key={e.id} entry={e} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {more && last ? (
          <div className="carte-corps" style={{ textAlign: 'center' }}>
            <button type="button" className="btn btn-trait btn-s" onClick={() => void load(last.id)} disabled={loading}>
              {loading ? <Spinner size={14} /> : null} Charger les entrées plus anciennes
            </button>
          </div>
        ) : null}
      </section>
    </div>
  )
}
