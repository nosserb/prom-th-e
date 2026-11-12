/**
 * Le cerveau de Prométhée : conversation avec le modèle local, propositions de commandes,
 * et reprise de la réponse après la décision de l'utilisateur.
 *
 * Le modèle ne peut rien exécuter. Son seul outil crée une proposition ; c'est l'appel à
 * decide(), déclenché par un clic de l'utilisateur, qui lance la commande via le moteur.
 */
import { randomBytes } from 'node:crypto'
import type { BrainEvent, ChatMessage, Conversation, LoadedModel, ModelInfo, Proposal, Settings, Verdict } from '../../shared/types.ts'
import { AppError, badRequest, describeError } from '../errors.ts'
import type { Engine, Execution } from '../engine/engine.ts'
import type { Journal } from '../journal.ts'
import type { ConversationStore } from './conversations.ts'
import { COMMAND_TOOL, ROUTER_SCHEMA, ROUTER_SYSTEM, TOOL_NAME, refusalText, systemPrompt, toolResultText, unverifiedValues } from './prompt.ts'
import type { ChatTurn, ModelProvider, ToolCall } from './provider.ts'

export interface BrainDeps {
  provider: () => ModelProvider
  engine: Engine
  journal: Journal
  settings: () => Settings
  store: ConversationStore
}

const MAX_REFUSALS = 3
const id16 = (): string => randomBytes(8).toString('hex')

function proposalResult(p: Proposal): string {
  switch (p.status) {
    case 'refused':
      return refusalText(p.verdict)
    case 'denied':
      return "L'utilisateur a refusé cette commande. Ne la repropose pas telle quelle : demande-lui ce qu'il préfère ou propose autre chose."
    case 'done':
    case 'failed':
      return p.result ? toolResultText(p.result) : 'Commande terminée sans résultat enregistré.'
    default:
      return "L'utilisateur n'a pas répondu à cette proposition."
  }
}

/** Reconstruit l'historique au format du modèle à partir des messages enregistrés. */
export function toTurns(conversation: Conversation): ChatTurn[] {
  const turns: ChatTurn[] = []
  for (const m of conversation.messages) {
    if (m.role === 'user') turns.push({ role: 'user', content: m.content })
    else if (m.proposal) {
      turns.push({ role: 'assistant', content: m.content, toolCalls: [{ name: TOOL_NAME, arguments: { commande: m.proposal.command, explication: m.proposal.explanation } }] })
      turns.push({ role: 'tool', toolName: TOOL_NAME, content: proposalResult(m.proposal) })
    } else if (m.content) turns.push({ role: 'assistant', content: m.content })
  }
  return turns
}

export class Brain {
  private readonly generating = new Map<string, AbortController>()
  private readonly deps: BrainDeps

  constructor(deps: BrainDeps) {
    this.deps = deps
  }

  /** Modèle utilisé : celui des réglages s'il est installé, sinon « promethee », sinon le premier. */
  pickModel(installed: readonly ModelInfo[]): ModelInfo | null {
    const wanted = this.deps.settings().model
    return installed.find((m) => m.name === wanted) ?? installed.find((m) => m.name.startsWith('promethee')) ?? installed[0] ?? null
  }

  async models(): Promise<{ installed: ModelInfo[]; loaded: LoadedModel[]; selected: string | null }> {
    const provider = this.deps.provider()
    const [installed, loaded] = await Promise.all([provider.listModels(), provider.loadedModels().catch(() => [])])
    return { installed, loaded, selected: this.pickModel(installed)?.name ?? null }
  }

  stop(conversationId: string): boolean {
    const controller = this.generating.get(conversationId)
    controller?.abort()
    return controller !== undefined
  }

  private begin(conversationId: string): AbortController {
    if (this.generating.has(conversationId)) throw new AppError('busy', 409, 'Une réponse est déjà en cours dans cette conversation.')
    const controller = new AbortController()
    this.generating.set(conversationId, controller)
    return controller
  }

  private async classify(conversation: Conversation): Promise<'action' | 'explication'> {
    const recent = conversation.messages.slice(-4).map((m): ChatTurn => ({ role: m.role, content: m.content.slice(0, 600) || (m.proposal ? `(commande proposée : ${m.proposal.command})` : '') }))
    try {
      const out = await this.deps.provider().structured({ model: conversation.model, messages: [{ role: 'system', content: ROUTER_SYSTEM }, ...recent], schema: ROUTER_SCHEMA, timeoutMs: 20_000 })
      return (out as { type?: unknown }).type === 'explication' ? 'explication' : 'action'
    } catch {
      return 'action'
    }
  }

  /** Envoie un message de l'utilisateur. Les vérifications ont lieu avant le premier événement. */
  async send(conversationId: string, text: string): Promise<AsyncGenerator<BrainEvent>> {
    const { store, provider } = this.deps
    const conversation = store.get(conversationId)
    const installed = await provider().listModels()
    const model = this.pickModel(installed)
    if (!model) throw new AppError('model_missing', 404, 'Aucun modèle n’est installé dans Ollama. Installe-en un avec « ollama pull » ou « ollama create ».')
    const controller = this.begin(conversationId)

    for (const m of conversation.messages) if (m.proposal?.status === 'pending' || m.proposal?.status === 'running') m.proposal = { ...m.proposal, status: 'expired', ticket: null }
    conversation.model = model.name
    const user: ChatMessage = { id: id16(), role: 'user', content: text, at: new Date().toISOString() }
    conversation.messages.push(user)
    if (conversation.messages.length === 1) conversation.title = text.replace(/\s+/g, ' ').slice(0, 64)
    store.save(conversation)

    const self = this
    return (async function* (): AsyncGenerator<BrainEvent> {
      try {
        yield { type: 'message', message: user }
        const mode = model.capabilities.includes('tools') ? await self.classify(conversation) : 'explication'
        yield* self.generate(conversation, model, mode, controller.signal)
        yield { type: 'done' }
      } finally {
        self.generating.delete(conversationId)
      }
    })()
  }

  /** Décision de l'utilisateur sur une proposition : exécuter ou refuser, puis laisser le modèle conclure. */
  async decide(conversationId: string, proposalId: string, decision: 'approve' | 'deny', acknowledge: boolean | undefined): Promise<AsyncGenerator<BrainEvent>> {
    const { store, engine, journal, provider } = this.deps
    const conversation = store.get(conversationId)
    const message = conversation.messages.find((m) => m.proposal?.id === proposalId)
    const proposal = message?.proposal
    if (!message || !proposal || proposal.status !== 'pending') throw badRequest('Cette proposition n’attend plus de décision.', 'not_pending')
    const installed = await provider().listModels()
    const model = installed.find((m) => m.name === conversation.model) ?? this.pickModel(installed)
    if (!model) throw new AppError('model_missing', 404, 'Le modèle de cette conversation n’est plus installé.')

    let execution: Execution | null = null
    if (decision === 'approve') {
      try {
        execution = engine.start(proposal.ticket ?? '', { acknowledge, confirmation: 'human' })
      } catch (err) {
        if (err instanceof AppError && err.code === 'ticket_expired') {
          message.proposal = { ...proposal, status: 'expired', ticket: null }
          store.save(conversation)
        }
        throw err
      }
    }
    let controller: AbortController
    try {
      controller = this.begin(conversationId)
    } catch (err) {
      if (execution) engine.cancel(execution.execId)
      throw err
    }

    const self = this
    return (async function* (): AsyncGenerator<BrainEvent> {
      try {
        if (!execution) {
          message.proposal = { ...proposal, status: 'denied', ticket: null }
          journal.add({ kind: 'ai', outcome: 'refused', title: `Proposition refusée par l’utilisateur : ${proposal.command.slice(0, 100)}`, data: { conversation: conversationId, command: proposal.command } })
          store.save(conversation)
          yield { type: 'proposal', messageId: message.id, proposal: message.proposal }
        } else {
          const running = execution
          const onAbort = (): void => void engine.cancel(running.execId)
          controller.signal.addEventListener('abort', onAbort, { once: true })
          message.proposal = { ...proposal, status: 'running', ticket: null }
          yield { type: 'proposal', messageId: message.id, proposal: message.proposal }
          let output = ''
          let done: Proposal = { ...message.proposal, status: 'failed', result: { exitCode: null, durationMs: 0, cancelled: true, timedOut: false, truncated: false, output: '' } }
          try {
            for await (const event of running.events) {
              yield { type: 'exec', proposalId, event }
              if (event.type === 'out') output = (output + event.text).slice(-60_000)
              else if (event.type === 'end')
                done = {
                  ...message.proposal,
                  status: event.exitCode === 0 ? 'done' : 'failed',
                  result: { exitCode: event.exitCode, durationMs: event.durationMs, cancelled: event.cancelled, timedOut: event.timedOut, truncated: event.truncated, output },
                }
            }
          } finally {
            controller.signal.removeEventListener('abort', onAbort)
            message.proposal = done
            store.save(conversation)
          }
          yield { type: 'proposal', messageId: message.id, proposal: done }
        }
        if (!controller.signal.aborted) yield* self.generate(conversation, model, 'action', controller.signal)
        yield { type: 'done' }
      } finally {
        self.generating.delete(conversationId)
      }
    })()
  }

  private async *generate(conversation: Conversation, model: ModelInfo, mode: 'action' | 'explication', signal: AbortSignal): AsyncGenerator<BrainEvent> {
    const { provider, engine, journal, settings, store } = this.deps
    const withTools = mode === 'action' && model.capabilities.includes('tools') && engine.available
    const cwd = engine.defaultCwd()
    let refusals = 0

    for (;;) {
      const message: ChatMessage = { id: id16(), role: 'assistant', content: '', at: new Date().toISOString(), model: model.name }
      conversation.messages.push(message)
      yield { type: 'message', message: { ...message } }

      let call: ToolCall | null = null
      try {
        const turns = toTurns({ ...conversation, messages: conversation.messages.slice(0, -1) })
        const chunks = provider().chat({
          model: model.name,
          messages: [{ role: 'system', content: systemPrompt(cwd, withTools) }, ...turns],
          ...(withTools ? { tools: [COMMAND_TOOL] } : {}),
          signal,
          firstTokenTimeoutMs: settings().ollama.replyTimeoutSec * 1000,
          idleTimeoutMs: 60_000,
          disableThinking: model.capabilities.includes('thinking'),
        })
        for await (const chunk of chunks) {
          if (chunk.type === 'token') {
            message.content += chunk.text
            yield { type: 'token', messageId: message.id, text: chunk.text }
          } else if (chunk.type === 'tool') {
            if (!call && chunk.call.name === TOOL_NAME) call = chunk.call
          } else {
            message.stats = chunk.stats
            yield { type: 'stats', messageId: message.id, stats: chunk.stats }
          }
        }
      } catch (err) {
        const { code, message: text } = describeError(err)
        message.error = text
        store.save(conversation)
        journal.add({ kind: 'ai', outcome: code === 'aborted' ? 'cancelled' : 'error', title: `Réponse de ${model.name} interrompue`, detail: text, data: { conversation: conversation.id, model: model.name, code } })
        yield { type: 'message', message: { ...message } }
        if (code !== 'aborted') yield { type: 'error', code, message: text }
        return
      }

      journal.add({
        kind: 'ai',
        outcome: 'ok',
        title: `Réponse de ${model.name}`,
        detail: message.stats ? `${message.stats.tokens} tokens à ${message.stats.tokensPerSec} tokens/s.` : undefined,
        data: { conversation: conversation.id, model: model.name, tokens: message.stats?.tokens ?? 0, tokensPerSec: message.stats?.tokensPerSec ?? 0, totalMs: message.stats?.totalMs ?? 0, proposed: call !== null },
      })

      if (!call) {
        const outputs = conversation.messages.flatMap((m) => (m.proposal?.result ? [m.proposal.result.output, m.proposal.command] : []))
        if (outputs.length > 0) {
          const references = [...outputs, ...conversation.messages.filter((m) => m.role === 'user').map((m) => m.content)].join('\n')
          const missing = unverifiedValues(message.content, references)
          if (missing.length > 0) message.unverified = missing.slice(0, 12)
        }
        store.save(conversation)
        yield { type: 'message', message: { ...message } }
        return
      }

      const command = typeof call.arguments.commande === 'string' ? call.arguments.commande.trim() : ''
      const explanation = typeof call.arguments.explication === 'string' ? call.arguments.explication.trim() : ''
      if (!command) {
        message.error = 'Le modèle a appelé l’outil sans donner de commande.'
        store.save(conversation)
        yield { type: 'message', message: { ...message } }
        return
      }
      let proposal: Proposal
      try {
        const preview = await engine.preview(command, cwd, 'ai')
        proposal = { id: id16(), command: preview.command, explanation, verdict: preview.verdict, status: preview.ticket ? 'pending' : 'refused', ticket: preview.ticket }
      } catch (err) {
        const { code, message: text } = describeError(err)
        const verdict: Verdict = { level: 'denied', reasons: [{ code, message: text, severity: 'block' }], commands: [], writes: [], network: [] }
        proposal = { id: id16(), command, explanation, verdict, status: 'refused', ticket: null }
      }
      message.proposal = proposal
      store.save(conversation)
      yield { type: 'proposal', messageId: message.id, proposal }
      // Proposition valide : on s'arrête et on attend la décision humaine.
      if (proposal.status === 'pending') return
      // Refusée par la politique : le modèle reçoit la raison et peut corriger, trois fois au plus.
      refusals++
      if (refusals >= MAX_REFUSALS || signal.aborted) return
    }
  }
}
