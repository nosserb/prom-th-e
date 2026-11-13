/**
 * Le cerveau : conversation avec le modèle local.
 * Le modèle propose des commandes ; elles passent par la même politique et la même
 * confirmation que le terminal avant de s'exécuter.
 */
import { Brain, CircleStop, MessageSquare, Plus, Send, Trash2, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { BrainEvent, ChatMessage, Conversation, ConversationSummary, LoadedModel, ModelInfo, Preview, Proposal, TuiSession } from '@shared/types.ts'
import { Flame } from '@/components/brand.tsx'
import { PageHead } from '@/components/Text.tsx'
import { Callout, Dot, Empty, ErrorBlock, LevelBadge, Loading, Modal, Ps, Skeleton } from '@/components/ui.tsx'
import { ago, bytes, cx, duration, fr, num } from '@/lib/format.ts'
import { Markdown } from '@/lib/markdown.tsx'
import { api, apiStream, errorMessage } from '@/services/api.ts'
import { useConnection, useLoad, useStatus, useToast } from '@/services/stores.tsx'
import { ConfirmCommand, VerdictDetails } from './command.tsx'

interface Models {
  installed: ModelInfo[]
  loaded: LoadedModel[]
  selected: string | null
}

const CAPABILITY: Record<string, string> = { tools: 'propose des commandes', vision: 'lit les images', thinking: 'raisonne à part', completion: 'texte', insert: 'insertion', embedding: 'vecteurs' }

const SUGGESTIONS = ['Quels ports écoutent sur ma machine ?', 'Mon pare-feu Windows est-il activé ?', 'Explique ce qu’est une attaque par force brute.', 'Quels comptes locaux existent sur ce PC ?']

function ModelCard({ models, onSelect, busy }: { models: Models; onSelect(name: string): void; busy: boolean }) {
  const model = models.installed.find((m) => m.name === models.selected)
  const loaded = models.loaded.find((m) => m.name === models.selected)
  return (
    <section className="carte carte-reflet modele">
      <header>
        <Brain size={17} />
        <h2>Modèle actif</h2>
        <span className="espace" />
        <Dot state={loaded ? 'actif' : 'ok'} />
      </header>
      <label className="champ">
        <span className="sr">Choisir le modèle</span>
        <select className="saisie" value={models.selected ?? ''} onChange={(e) => onSelect(e.target.value)} disabled={busy}>
          {models.installed.map((m) => (
            <option key={m.name} value={m.name}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      {model ? (
        <>
          <dl className="modele-faits">
            <div>
              <dt>Taille</dt>
              <dd>
                {model.parameterSize || '?'} · {model.quantization || '?'}
              </dd>
            </div>
            <div>
              <dt>Famille</dt>
              <dd>{model.family}</dd>
            </div>
            <div>
              <dt>Contexte</dt>
              <dd>{model.contextLength ? `${num(model.contextLength)} tokens` : 'inconnu'}</dd>
            </div>
            <div>
              <dt>Sur le disque</dt>
              <dd>{bytes(model.sizeBytes)}</dd>
            </div>
            <div>
              <dt>En mémoire</dt>
              <dd>{loaded ? `${bytes(loaded.sizeVram)} sur le GPU` : 'non chargé'}</dd>
            </div>
          </dl>
          <div className="rangee">
            {model.capabilities.filter((c) => c !== 'completion' && c !== 'insert').map((c) => (
              <span key={c} className={cx('badge', c === 'tools' && 'badge-or')}>
                {CAPABILITY[c] ?? c}
              </span>
            ))}
          </div>
          {!model.capabilities.includes('tools') ? <Callout tone="alerte">Ce modèle ne sait pas proposer de commandes : il répond en texte seulement.</Callout> : null}
        </>
      ) : null}
    </section>
  )
}

function ProposalCard({ proposal, live, busy, onApprove, onDeny }: { proposal: Proposal; live: string | undefined; busy: boolean; onApprove(): void; onDeny(): void }) {
  const output = proposal.result?.output ?? live ?? ''
  const result = proposal.result
  return (
    <div className={cx('proposition', `proposition-${proposal.status}`)}>
      <div className="rangee">
        <b>Commande proposée</b>
        <LevelBadge level={proposal.verdict.level} />
        <span className="espace" />
        {proposal.status === 'running' ? <Loading label="Exécution…" /> : null}
        {proposal.status === 'denied' ? <span className="badge">refusée par toi</span> : null}
        {proposal.status === 'expired' ? <span className="badge">sans réponse</span> : null}
        {result && !result.cancelled && !result.timedOut ? <span className={cx('badge badge-mono', result.exitCode === 0 ? 'badge-ok' : 'badge-danger')}>code {result.exitCode ?? '?'}</span> : null}
        {result?.cancelled ? <span className="badge">annulée</span> : null}
        {result?.timedOut ? <span className="badge badge-danger">délai dépassé</span> : null}
        {result ? <span className="t3 num">{duration(result.durationMs)}</span> : null}
      </div>
      <Ps code={proposal.command} block />
      {proposal.explanation ? <p className="t2">{proposal.explanation}</p> : null}
      {proposal.status === 'refused' || proposal.status === 'pending' ? <VerdictDetails verdict={proposal.verdict} /> : null}
      {output ? (
        <pre className="sortie" tabIndex={0} aria-label="Sortie de la commande">
          {output}
        </pre>
      ) : null}
      {proposal.status === 'pending' ? (
        <div className="rangee">
          <button type="button" className="btn btn-feu btn-s" onClick={onApprove} disabled={busy}>
            Relire et exécuter
          </button>
          <button type="button" className="btn btn-trait btn-s" onClick={onDeny} disabled={busy}>
            Refuser
          </button>
          <span className="t3">Rien ne s’exécute sans ton accord.</span>
        </div>
      ) : null}
    </div>
  )
}

function Bubble({ message, streaming, live, busy, onApprove, onDeny }: { message: ChatMessage; streaming: boolean; live: string | undefined; busy: boolean; onApprove(p: Proposal): void; onDeny(p: Proposal): void }) {
  if (message.role === 'user') {
    return (
      <div className="msg msg-moi">
        <p>{message.content}</p>
      </div>
    )
  }
  const empty = !message.content && !message.proposal && !message.error
  return (
    <div className="msg msg-ia">
      <Flame animated={streaming} className="msg-avatar" />
      <div className="msg-corps">
        {empty && streaming ? <Loading /> : null}
        {message.content ? <Markdown source={message.content} /> : null}
        {streaming && message.content ? <span className="curseur" aria-hidden="true" /> : null}
        {message.proposal ? <ProposalCard proposal={message.proposal} live={live} busy={busy} onApprove={() => message.proposal && onApprove(message.proposal)} onDeny={() => message.proposal && onDeny(message.proposal)} /> : null}
        {message.unverified && message.unverified.length > 0 ? (
          <Callout tone="alerte">
            <b>À vérifier.</b> Ces valeurs n’apparaissent dans aucune sortie de commande, le modèle a pu les inventer : <span className="mono">{message.unverified.join(', ')}</span>
          </Callout>
        ) : null}
        {message.error ? (
          <p className="msg-erreur">
            <TriangleAlert size={14} /> {message.error}
          </p>
        ) : null}
        {message.stats && message.stats.tokens > 0 ? (
          <p className="msg-stats num">
            {message.model} · {num(message.stats.tokens)} tokens · {num(message.stats.tokensPerSec)} tokens/s · {duration(message.stats.totalMs)}
          </p>
        ) : null}
      </div>
    </div>
  )
}

export default function BrainPage() {
  const { status, refresh: refreshStatus } = useStatus()
  const { report } = useConnection()
  const toast = useToast()
  const models = useLoad<Models>(status?.ollama.available ? '/api/models' : null, [status?.ollama.available])
  const list = useLoad<{ conversations: ConversationSummary[] }>('/api/brain/conversations')
  const tui = useLoad<{ sessions: TuiSession[] }>('/api/tui/sessions')
  const [current, setCurrent] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [streamingId, setStreamingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [live, setLive] = useState<Record<string, string>>({})
  const [text, setText] = useState('')
  const [approving, setApproving] = useState<Proposal | null>(null)
  const [session, setSession] = useState<TuiSession | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, live])

  const open = useCallback(
    async (id: string) => {
      setLoadError(null)
      try {
        const conversation = await api<Conversation>('GET', `/api/brain/conversations/${id}`)
        setCurrent(id)
        setMessages(conversation.messages)
        setLive({})
      } catch (err) {
        report(err)
        setLoadError(errorMessage(err))
      }
    },
    [report],
  )

  const onEvent = useCallback((event: BrainEvent) => {
    switch (event.type) {
      case 'message':
        setMessages((all) => (all.some((m) => m.id === event.message.id) ? all.map((m) => (m.id === event.message.id ? event.message : m)) : [...all, event.message]))
        if (event.message.role === 'assistant') setStreamingId(event.message.id)
        break
      case 'token':
        setMessages((all) => all.map((m) => (m.id === event.messageId ? { ...m, content: m.content + event.text } : m)))
        break
      case 'proposal':
        setMessages((all) => all.map((m) => (m.id === event.messageId ? { ...m, proposal: event.proposal } : m)))
        break
      case 'exec':
        if (event.event.type === 'out') {
          const chunk = event.event.text
          setLive((all) => ({ ...all, [event.proposalId]: ((all[event.proposalId] ?? '') + chunk).slice(-60_000) }))
        }
        break
      case 'stats':
        setMessages((all) => all.map((m) => (m.id === event.messageId ? { ...m, stats: event.stats } : m)))
        break
      case 'error':
      case 'done':
        break
    }
  }, [])

  const stream = useCallback(
    async (path: string, body: unknown) => {
      setBusy(true)
      try {
        await apiStream<BrainEvent>(path, body, onEvent)
      } catch (err) {
        report(err)
        toast('erreur', 'Le cerveau n’a pas pu répondre', errorMessage(err))
      } finally {
        setBusy(false)
        setStreamingId(null)
        list.reload()
        models.reload()
        refreshStatus()
      }
    },
    [onEvent, report, toast, list, models, refreshStatus],
  )

  const send = useCallback(
    async (raw: string) => {
      const content = raw.trim()
      if (!content || busy) return
      setText('')
      let id = current
      if (!id) {
        try {
          const created = await api<Conversation>('POST', '/api/brain/conversations', {})
          id = created.id
          setCurrent(id)
          setMessages([])
        } catch (err) {
          report(err)
          toast('erreur', 'Conversation impossible à créer', errorMessage(err))
          return
        }
      }
      await stream(`/api/brain/conversations/${id}/send`, { text: content })
    },
    [busy, current, report, stream, toast],
  )

  const decide = useCallback(
    async (proposal: Proposal, decision: 'approve' | 'deny', acknowledge = false) => {
      if (!current) return
      await stream(`/api/brain/conversations/${current}/decision`, { proposalId: proposal.id, decision, acknowledge })
    },
    [current, stream],
  )

  const stop = async (): Promise<void> => {
    if (!current) return
    try {
      await api('POST', `/api/brain/conversations/${current}/stop`)
    } catch (err) {
      toast('erreur', 'Arrêt impossible', errorMessage(err))
    }
  }

  const remove = async (id: string): Promise<void> => {
    try {
      await api('DELETE', `/api/brain/conversations/${id}`)
      if (id === current) {
        setCurrent(null)
        setMessages([])
      }
      list.reload()
    } catch (err) {
      toast('erreur', 'Suppression impossible', errorMessage(err))
    }
  }

  const selectModel = async (name: string): Promise<void> => {
    try {
      await api('PUT', '/api/settings', { model: name })
      models.reload()
      refreshStatus()
      toast('ok', 'Modèle changé', `${name} répondra aux prochaines questions.`)
    } catch (err) {
      toast('erreur', 'Changement de modèle impossible', errorMessage(err))
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void send(text)
    }
  }

  const approvingPreview: Preview | null = useMemo(() => (approving ? { ticket: approving.ticket, command: approving.command, cwd: '', verdict: approving.verdict, expiresAt: null } : null), [approving])
  const ollamaDown = status !== null && !status.ollama.available
  const noModel = models.data !== null && models.data.installed.length === 0
  const ready = !ollamaDown && !noModel && models.data !== null

  return (
    <div className="page page-cerveau">
      <PageHead kicker="Agir" title="Cerveau">
        {fr('Le modèle tourne sur ta machine avec Ollama. Il peut proposer des commandes : tu les relis, tu décides, et chaque action est écrite au journal.')}
      </PageHead>

      {ollamaDown ? (
        <ErrorBlock message={`Ollama ne répond pas sur ${status.ollama.baseUrl}. Lance-le (application Ollama, ou « ollama serve »), la page se mettra à jour seule.`} onRetry={refreshStatus} />
      ) : null}
      {noModel ? <Callout tone="alerte">Aucun modèle n’est installé dans Ollama. Installe-en un, par exemple avec <code>ollama pull qwen3.5:4b</code>, ou crée « promethee » à partir de son Modelfile.</Callout> : null}

      <div className="cerveau-grille">
        <aside className="cerveau-cote">
          {models.data && models.data.installed.length > 0 ? <ModelCard models={models.data} onSelect={(name) => void selectModel(name)} busy={busy} /> : models.loading ? <div className="carte carte-pad pile"><Skeleton height={20} width="60%" /><Skeleton height={40} /><Skeleton height={90} /></div> : null}

          <section className="carte conversations">
            <header>
              <MessageSquare size={16} />
              <h2>Conversations</h2>
              <span className="espace" />
              <button
                type="button"
                className="btn btn-or btn-s"
                onClick={() => {
                  setCurrent(null)
                  setMessages([])
                  composer.current?.focus()
                }}
              >
                <Plus size={14} /> Nouvelle
              </button>
            </header>
            {list.data && list.data.conversations.length > 0 ? (
              <ul>
                {list.data.conversations.map((c) => (
                  <li key={c.id} className={cx(c.id === current && 'actif')}>
                    <button type="button" className="conv" onClick={() => void open(c.id)} disabled={busy}>
                      <b>{c.title}</b>
                      <span className="t3">
                        {c.count} messages · {ago(c.updatedAt)}
                      </span>
                    </button>
                    <button type="button" className="btn btn-nu btn-s btn-carre" onClick={() => void remove(c.id)} aria-label={`Supprimer la conversation « ${c.title} »`} disabled={busy}>
                      <Trash2 size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="t3 conversations-vide">{list.loading ? 'Chargement…' : 'Aucune conversation enregistrée.'}</p>
            )}
            {tui.data && tui.data.sessions.length > 0 ? (
              <>
                <header>
                  <h2>Sessions de la TUI prmt</h2>
                </header>
                <ul>
                  {tui.data.sessions.map((s) => (
                    <li key={s.id}>
                      <button type="button" className="conv" onClick={() => setSession(s)}>
                        <b>{s.title}</b>
                        <span className="t3">lecture seule · {s.updated ? ago(s.updated) : ''}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        </aside>

        <section className="carte carte-reflet discussion" aria-label="Conversation">
          <div className="discussion-fil" ref={scroller}>
            {loadError ? <ErrorBlock message={loadError} /> : null}
            {messages.length === 0 && !loadError ? (
              <Empty title="Pose une question à Prométhée">
                Une question sur ta machine déclenche une proposition de commande. Une question de cours reçoit une réponse directe.
              </Empty>
            ) : null}
            {messages.length === 0 && ready ? (
              <div className="suggestions">
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" className="btn btn-trait btn-s" onClick={() => void send(s)} disabled={busy}>
                    {s}
                  </button>
                ))}
              </div>
            ) : null}
            {messages.map((m) => (
              <Bubble
                key={m.id}
                message={m}
                streaming={busy && m.id === streamingId}
                live={m.proposal ? live[m.proposal.id] : undefined}
                busy={busy}
                onApprove={(p) => setApproving(p)}
                onDeny={(p) => void decide(p, 'deny')}
              />
            ))}
          </div>
          <div className="discussion-saisie">
            <textarea
              ref={composer}
              className="saisie"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              rows={Math.min(5, Math.max(1, text.split('\n').length))}
              placeholder={ready ? 'Écris ta question. Entrée pour envoyer, Maj + Entrée pour une nouvelle ligne.' : 'Le cerveau n’est pas disponible.'}
              disabled={!ready}
              aria-label="Message pour Prométhée"
            />
            {busy ? (
              <button type="button" className="btn btn-danger" onClick={() => void stop()}>
                <CircleStop size={16} /> Arrêter
              </button>
            ) : (
              <button type="button" className="btn btn-feu" onClick={() => void send(text)} disabled={!ready || !text.trim()}>
                <Send size={16} /> Envoyer
              </button>
            )}
          </div>
        </section>
      </div>

      {approving && approvingPreview ? (
        <ConfirmCommand
          preview={approvingPreview}
          source="ai"
          explanation={approving.explanation}
          onCancel={() => setApproving(null)}
          onConfirm={(ack) => {
            const proposal = approving
            setApproving(null)
            void decide(proposal, 'approve', ack)
          }}
        />
      ) : null}

      {session ? (
        <Modal title={session.title} subtitle={`Session de la TUI prmt · ${session.model} · ${session.updated ? ago(session.updated) : ''}`} onClose={() => setSession(null)} footer={<button type="button" className="btn btn-trait" onClick={() => setSession(null)}>Fermer</button>}>
          <p className="t3 mono">{session.cwd}</p>
          {session.summary ? <Markdown source={session.summary} /> : <p className="t2">Cette session n’a pas de résumé enregistré.</p>}
          <Callout>Pour la reprendre, lance <code>prmt -r</code> dans un terminal : la console ne fait que lire ces sessions.</Callout>
        </Modal>
      ) : null}
    </div>
  )
}
