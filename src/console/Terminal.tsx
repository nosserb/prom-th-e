/**
 * Terminal de la console.
 *
 * Chaque commande suit le même chemin : analyse par le serveur, verdict de la politique,
 * confirmation humaine, puis exécution réelle avec la sortie affichée au fil de l'eau.
 */
import { Ban, CircleStop, CornerDownLeft, FolderOpen, History, ListChecks, SquareTerminal } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { ExecEvent, JournalEntry, Preview, Settings } from '@shared/types.ts'
import { PageHead } from '@/components/Text.tsx'
import { Callout, ErrorBlock, LevelBadge, Loading, Ps } from '@/components/ui.tsx'
import { cx, duration, fr } from '@/lib/format.ts'
import { href } from '@/lib/router.ts'
import { api, apiStream, errorMessage } from '@/services/api.ts'
import { useConnection, useLoad, useStatus, useToast } from '@/services/stores.tsx'
import { ConfirmCommand, VerdictDetails } from './command.tsx'

type EntryStatus = 'analyzing' | 'awaiting' | 'running' | 'done' | 'refused' | 'dismissed' | 'error'

interface Chunk {
  stream: 'stdout' | 'stderr'
  text: string
}

interface CommandEntry {
  kind: 'command'
  id: number
  command: string
  cwd: string
  status: EntryStatus
  preview: Preview | null
  output: Chunk[]
  execId: string | null
  startedAt: number | null
  end: Extract<ExecEvent, { type: 'end' }> | null
  error: string | null
}

interface NoteEntry {
  kind: 'note'
  id: number
  tone: 'info' | 'erreur'
  text: string
}

type Entry = CommandEntry | NoteEntry

const MAX_OUTPUT = 400_000

const EXAMPLES: readonly { label: string; command: string }[] = [
  { label: 'Ports en écoute', command: 'Get-NetTCPConnection -State Listen | Select-Object LocalAddress, LocalPort, OwningProcess | Sort-Object LocalPort' },
  { label: 'Configuration réseau', command: 'ipconfig /all' },
  { label: 'État du pare-feu', command: 'Get-NetFirewallProfile | Select-Object Name, Enabled' },
  { label: 'Processus les plus gourmands', command: 'Get-Process | Sort-Object CPU -Descending | Select-Object -First 10 Name, Id, CPU' },
  { label: 'Comptes locaux', command: 'Get-LocalUser | Select-Object Name, Enabled, LastLogon' },
  { label: 'Identité et privilèges', command: 'whoami /all' },
  { label: 'Résolution DNS', command: 'Resolve-DnsName example.org' },
  { label: 'Modèles Ollama installés', command: 'ollama list' },
]

const HELP = `Commandes du terminal
  cd <dossier>   changer de dossier (dans tes dossiers autorisés)
  clear          effacer l'affichage
  aide           afficher ce rappel

Touches
  Entrée         analyser puis exécuter
  Maj + Entrée   nouvelle ligne
  ↑ / ↓          historique
  Échap          annuler la commande en cours

Toute autre saisie est une commande PowerShell. Elle est analysée, classée
(lecture, sensible ou refusée), puis exécutée seulement après ton accord.`

function appendChunk(output: Chunk[], chunk: Chunk): Chunk[] {
  const last = output[output.length - 1]
  const next = last && last.stream === chunk.stream ? [...output.slice(0, -1), { stream: last.stream, text: last.text + chunk.text }] : [...output, chunk]
  let size = next.reduce((n, c) => n + c.text.length, 0)
  while (size > MAX_OUTPUT && next.length > 1) size -= next.shift()?.text.length ?? 0
  return next
}

function Elapsed({ since }: { since: number }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 200)
    return () => clearInterval(timer)
  }, [])
  return <span className="num">{duration(Date.now() - since)}</span>
}

function CommandBlock({ entry, onCancel }: { entry: CommandEntry; onCancel(): void }) {
  const end = entry.end
  return (
    <article className={cx('bloc', `bloc-${entry.status}`)}>
      <header>
        <span className="bloc-invite" title={entry.cwd}>
          {entry.cwd.split('\\').pop() || entry.cwd} ❯
        </span>
        <Ps code={entry.command} />
      </header>
      {entry.status === 'analyzing' ? <Loading label="Analyse de la commande…" /> : null}
      {entry.status === 'refused' && entry.preview ? <VerdictDetails verdict={entry.preview.verdict} /> : null}
      {entry.status === 'dismissed' ? <p className="t3">Non exécutée : tu as annulé la confirmation.</p> : null}
      {entry.status === 'error' ? <ErrorBlock message={entry.error ?? 'Erreur inconnue.'} /> : null}
      {entry.output.length > 0 ? (
        <pre className="sortie" tabIndex={0} aria-label="Sortie de la commande">
          {entry.output.map((c, i) => (c.stream === 'stderr' ? <span key={i} className="sortie-err">{c.text}</span> : c.text))}
        </pre>
      ) : null}
      {entry.status === 'running' ? (
        <footer>
          <span className="point point-actif" />
          <span>En cours</span>
          {entry.startedAt ? <Elapsed since={entry.startedAt} /> : null}
          <span className="espace" />
          <button type="button" className="btn btn-danger btn-s" onClick={onCancel}>
            <CircleStop size={14} /> Annuler
          </button>
        </footer>
      ) : null}
      {end ? (
        <footer>
          {end.cancelled ? (
            <span className="badge">annulée</span>
          ) : end.timedOut ? (
            <span className="badge badge-danger">délai dépassé</span>
          ) : (
            <span className={cx('badge', 'badge-mono', end.exitCode === 0 ? 'badge-ok' : 'badge-danger')}>code {end.exitCode ?? '?'}</span>
          )}
          <span className="t3 num">{duration(end.durationMs)}</span>
          {entry.preview ? <LevelBadge level={entry.preview.verdict.level} /> : null}
          {end.truncated ? <span className="badge badge-alerte">sortie coupée à 1 Mo</span> : null}
          {entry.output.length === 0 && !end.cancelled ? <span className="t3">aucune sortie</span> : null}
        </footer>
      ) : null}
    </article>
  )
}

export default function TerminalPage() {
  const { status } = useStatus()
  const { report } = useConnection()
  const toast = useToast()
  const settings = useLoad<Settings>('/api/settings')
  const journal = useLoad<{ entries: JournalEntry[] }>('/api/journal?kind=command&limit=40')
  const [cwd, setCwd] = useState<string | null>(null)
  const [entries, setEntries] = useState<Entry[]>([])
  const [value, setValue] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [cursor, setCursor] = useState<number | null>(null)
  const [confirming, setConfirming] = useState<number | null>(null)
  const [panel, setPanel] = useState<'exemples' | 'historique'>('exemples')
  const nextId = useRef(1)
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true)

  useEffect(() => {
    api<{ cwd: string }>('GET', '/api/engine/cwd')
      .then((r) => setCwd(r.cwd))
      .catch((err: unknown) => {
        report(err)
        setEntries((list) => [...list, { kind: 'note', id: nextId.current++, tone: 'erreur', text: errorMessage(err) }])
      })
  }, [report])

  // L'affichage suit la sortie, sauf si tu es remonté pour lire.
  useEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [entries])

  const past = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const e of journal.data?.entries ?? []) {
      const command = typeof e.data?.command === 'string' ? e.data.command : null
      if (command && !seen.has(command)) {
        seen.add(command)
        out.push(command)
      }
    }
    return out.slice(0, 20)
  }, [journal.data])

  const patch = useCallback((id: number, update: (entry: CommandEntry) => CommandEntry) => {
    setEntries((list) => list.map((e) => (e.kind === 'command' && e.id === id ? update(e) : e)))
  }, [])
  const note = useCallback((text: string, tone: NoteEntry['tone'] = 'info') => {
    setEntries((list) => [...list, { kind: 'note', id: nextId.current++, tone, text }])
  }, [])

  const run = useCallback(
    async (id: number, preview: Preview, acknowledge: boolean, confirmation: 'human' | 'auto') => {
      patch(id, (e) => ({ ...e, status: 'running', startedAt: Date.now() }))
      try {
        await apiStream<ExecEvent>('/api/engine/run', { ticket: preview.ticket, confirm: true, acknowledge, confirmation }, (event) => {
          if (event.type === 'start') patch(id, (e) => ({ ...e, execId: event.execId }))
          else if (event.type === 'out') patch(id, (e) => ({ ...e, output: appendChunk(e.output, { stream: event.stream, text: event.text }) }))
          else if (event.type === 'end') patch(id, (e) => ({ ...e, status: 'done', end: event }))
          else patch(id, (e) => ({ ...e, status: 'error', error: event.message }))
        })
        patch(id, (e) => (e.status === 'running' ? { ...e, status: 'error', error: 'La connexion s’est interrompue avant la fin de la commande.' } : e))
      } catch (err) {
        report(err)
        patch(id, (e) => ({ ...e, status: 'error', error: errorMessage(err) }))
      }
      journal.reload()
    },
    [patch, report, journal],
  )

  const submit = useCallback(
    async (raw: string) => {
      const command = raw.trim()
      if (!command || cwd === null) return
      setValue('')
      setCursor(null)
      setHistory((h) => (h[h.length - 1] === command ? h : [...h, command].slice(-100)))
      stick.current = true

      if (/^(clear|cls)$/i.test(command)) return setEntries([])
      if (/^(aide|help|\?)$/i.test(command)) return note(HELP)
      const cd = /^(?:cd|chdir|sl|set-location)(?:\s+(.+))?$/i.exec(command)
      if (cd) {
        const target = cd[1]?.trim().replace(/^["']|["']$/g, '')
        if (!target) return note(cwd)
        try {
          const next = await api<{ cwd: string }>('POST', '/api/engine/cwd', { from: cwd, to: target })
          setCwd(next.cwd)
          note(`Dossier courant : ${next.cwd}`)
        } catch (err) {
          report(err)
          note(errorMessage(err), 'erreur')
        }
        return
      }

      const id = nextId.current++
      setEntries((list) => [...list, { kind: 'command', id, command, cwd, status: 'analyzing', preview: null, output: [], execId: null, startedAt: null, end: null, error: null }])
      try {
        const preview = await api<Preview>('POST', '/api/engine/preview', { command, cwd })
        if (!preview.ticket) {
          patch(id, (e) => ({ ...e, status: 'refused', preview }))
          return
        }
        patch(id, (e) => ({ ...e, status: 'awaiting', preview }))
        if (preview.verdict.level === 'read' && settings.data?.engine.confirmRead === false) void run(id, preview, false, 'auto')
        else setConfirming(id)
      } catch (err) {
        report(err)
        patch(id, (e) => ({ ...e, status: 'error', error: errorMessage(err) }))
      }
    },
    [cwd, note, patch, report, run, settings.data],
  )

  const cancel = useCallback(
    async (entry: CommandEntry) => {
      if (!entry.execId) return
      try {
        await api('POST', '/api/engine/cancel', { execId: entry.execId })
      } catch (err) {
        toast('erreur', 'Annulation impossible', errorMessage(err))
      }
    },
    [toast],
  )

  const running = entries.find((e): e is CommandEntry => e.kind === 'command' && e.status === 'running')
  const confirmEntry = entries.find((e): e is CommandEntry => e.kind === 'command' && e.id === confirming)

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void submit(value)
    } else if (e.key === 'Escape' && running) {
      e.preventDefault()
      void cancel(running)
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !value.includes('\n') && history.length > 0) {
      e.preventDefault()
      const index = cursor === null ? (e.key === 'ArrowUp' ? history.length - 1 : null) : cursor + (e.key === 'ArrowUp' ? -1 : 1)
      if (index === null || index >= history.length) {
        setCursor(null)
        setValue('')
      } else {
        const clamped = Math.max(0, index)
        setCursor(clamped)
        setValue(history[clamped] ?? '')
      }
    }
  }

  const fill = (command: string): void => {
    setValue(command)
    setCursor(null)
    input.current?.focus()
  }

  const engineDown = status !== null && !status.engine.available

  return (
    <div className="page page-terminal">
      <PageHead kicker="Agir" title="Terminal">
        {fr('PowerShell sous liste blanche : chaque commande est analysée par le parseur de PowerShell avant de pouvoir s’exécuter.')}
      </PageHead>

      {engineDown ? <ErrorBlock message={`Le moteur d’exécution n’est pas disponible : ${status.engine.error ?? 'PowerShell ne répond pas'}. Aucune commande ne peut s’exécuter.`} /> : null}

      <div className="terminal-grille">
        <section className="terminal" aria-label="Terminal PowerShell">
          <div className="terminal-barre">
            <SquareTerminal size={15} />
            <span>PowerShell {status?.engine.version ?? ''}</span>
            <span className="badge badge-or">{status?.engine.constrained === false ? 'langage complet' : 'langage contraint'}</span>
            <span className="espace" />
            <span className="terminal-dossier mono" title={cwd ?? ''}>
              <FolderOpen size={14} /> {cwd ?? '…'}
            </span>
          </div>
          <div
            className="terminal-ecran"
            ref={scroller}
            onScroll={(e) => {
              const el = e.currentTarget
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) input.current?.focus()
            }}
          >
            {entries.length === 0 ? (
              <div className="terminal-accueil">
                <p>
                  <b>Tape une commande PowerShell</b>, ou choisis un exemple à droite.
                </p>
                <p className="t3">
                  Lecture : exécutée après confirmation. Sensible : confirmation renforcée. Destructrice ou hors liste blanche : refusée. Tape <kbd>aide</kbd> pour les raccourcis.
                </p>
              </div>
            ) : null}
            {entries.map((entry) =>
              entry.kind === 'note' ? (
                <pre key={entry.id} className={cx('note', entry.tone === 'erreur' && 'note-erreur')}>
                  {entry.text}
                </pre>
              ) : (
                <CommandBlock key={entry.id} entry={entry} onCancel={() => void cancel(entry)} />
              ),
            )}
          </div>
          <div className="terminal-saisie">
            <span className="bloc-invite" aria-hidden="true">
              ❯
            </span>
            <div className="saisie-ps">
              <pre className="ps" aria-hidden="true">
                <Ps code={value} />
                {'​'}
              </pre>
              <textarea
                ref={input}
                value={value}
                onChange={(e) => {
                  setValue(e.target.value)
                  setCursor(null)
                }}
                onKeyDown={onKeyDown}
                rows={Math.min(6, value.split('\n').length)}
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                autoCorrect="off"
                autoFocus
                disabled={engineDown || cwd === null}
                placeholder={cwd === null ? 'Connexion au moteur…' : 'Get-NetTCPConnection -State Listen'}
                aria-label="Commande PowerShell"
              />
            </div>
            <button type="button" className="btn btn-feu btn-s" onClick={() => void submit(value)} disabled={!value.trim() || engineDown || cwd === null}>
              <CornerDownLeft size={15} /> Analyser
            </button>
          </div>
        </section>

        <aside className="carte terminal-aide">
          <div className="segments" role="tablist" aria-label="Aide du terminal">
            <button type="button" role="tab" aria-selected={panel === 'exemples'} onClick={() => setPanel('exemples')}>
              <ListChecks size={14} /> Exemples
            </button>
            <button type="button" role="tab" aria-selected={panel === 'historique'} onClick={() => setPanel('historique')}>
              <History size={14} /> Historique
            </button>
          </div>
          {panel === 'exemples' ? (
            <ul className="raccourcis">
              {EXAMPLES.map((ex) => (
                <li key={ex.command}>
                  <button type="button" onClick={() => fill(ex.command)}>
                    <b>{ex.label}</b>
                    <span className="mono">{ex.command}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : past.length === 0 ? (
            <p className="t3" style={{ padding: '14px 4px' }}>
              {journal.loading ? 'Chargement…' : 'Aucune commande exécutée pour l’instant. Celles que tu lances apparaîtront ici, lues dans le journal.'}
            </p>
          ) : (
            <ul className="raccourcis">
              {past.map((command) => (
                <li key={command}>
                  <button type="button" onClick={() => fill(command)}>
                    <span className="mono">{command}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Callout>
            <b>Refus par défaut.</b> {status ? `${status.policy.read + status.policy.sensitive} commandes autorisées, ${status.policy.destructive} destructrices verrouillées.` : ''}{' '}
            <a href={href({ page: 'settings' })}>Voir la liste blanche</a>
          </Callout>
          <p className="t3 terminal-rappel">
            <Ban size={14} /> Jamais exécutés : <span className="mono">Invoke-Expression</span>, <span className="mono">cmd</span>, <span className="mono">powershell</span>, appels .NET, scripts lancés par chemin.
          </p>
        </aside>
      </div>

      {confirmEntry?.preview && confirmEntry.status === 'awaiting' ? (
        <ConfirmCommand
          preview={confirmEntry.preview}
          source="terminal"
          onCancel={() => {
            patch(confirmEntry.id, (e) => ({ ...e, status: 'dismissed' }))
            setConfirming(null)
            input.current?.focus()
          }}
          onConfirm={(ack) => {
            const preview = confirmEntry.preview
            setConfirming(null)
            input.current?.focus()
            if (preview) void run(confirmEntry.id, preview, ack, 'human')
          }}
        />
      ) : null}
    </div>
  )
}
