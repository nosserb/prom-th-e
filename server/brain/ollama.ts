/** Fournisseur Ollama : API HTTP locale (/api/version, /api/tags, /api/ps, /api/chat). */
import type { LoadedModel, ModelInfo } from '../../shared/types.ts'
import { AppError } from '../errors.ts'
import type { ChatChunk, ChatRequest, ChatTurn, ModelProvider, ProviderHealth } from './provider.ts'

interface OllamaMessage {
  role: string
  content: string
  tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[]
  tool_name?: string
}

interface OllamaChatLine {
  message?: { content?: string; tool_calls?: { function?: { name?: string; arguments?: unknown } }[] }
  done?: boolean
  error?: string
  eval_count?: number
  eval_duration?: number
  total_duration?: number
  load_duration?: number
}

const toOllama = (turn: ChatTurn): OllamaMessage => ({
  role: turn.role,
  content: turn.content,
  ...(turn.toolCalls ? { tool_calls: turn.toolCalls.map((c) => ({ function: { name: c.name, arguments: c.arguments } })) } : {}),
  ...(turn.toolName ? { tool_name: turn.toolName } : {}),
})

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback)
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

function unreachable(baseUrl: string, err: unknown): AppError {
  const cause = err instanceof Error ? (err.cause instanceof Error ? err.cause.message : err.message) : String(err)
  return new AppError('ollama_unreachable', 503, `Ollama ne répond pas sur ${baseUrl} (${cause}). Vérifie qu’il est lancé.`)
}

export class OllamaProvider implements ModelProvider {
  readonly id = 'ollama'
  readonly label = 'Ollama'
  readonly baseUrl: string

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
  }

  private async getJson(path: string, timeoutMs: number): Promise<Record<string, unknown>> {
    let res: Response
    try {
      res = await fetch(this.baseUrl + path, { signal: AbortSignal.timeout(timeoutMs) })
    } catch (err) {
      throw unreachable(this.baseUrl, err)
    }
    if (!res.ok) throw new AppError('ollama_error', 502, `Ollama a répondu ${res.status} sur ${path}.`)
    return (await res.json()) as Record<string, unknown>
  }

  async health(): Promise<ProviderHealth> {
    const started = performance.now()
    try {
      const body = await this.getJson('/api/version', 2500)
      return { available: true, version: str(body.version, '?'), latencyMs: Math.round(performance.now() - started), error: null }
    } catch (err) {
      return { available: false, version: null, latencyMs: null, error: err instanceof Error ? err.message : String(err) }
    }
  }

  async listModels(): Promise<ModelInfo[]> {
    const body = await this.getJson('/api/tags', 5000)
    const models = Array.isArray(body.models) ? (body.models as Record<string, unknown>[]) : []
    return models.map((m) => {
      const details = (m.details ?? {}) as Record<string, unknown>
      return {
        name: str(m.name),
        family: str(details.family, 'inconnue'),
        parameterSize: str(details.parameter_size),
        quantization: str(details.quantization_level),
        contextLength: typeof details.context_length === 'number' ? details.context_length : null,
        sizeBytes: num(m.size),
        capabilities: Array.isArray(m.capabilities) ? m.capabilities.filter((c): c is string => typeof c === 'string') : [],
        modifiedAt: str(m.modified_at),
      }
    })
  }

  async loadedModels(): Promise<LoadedModel[]> {
    const body = await this.getJson('/api/ps', 4000)
    const models = Array.isArray(body.models) ? (body.models as Record<string, unknown>[]) : []
    return models.map((m) => ({ name: str(m.name), sizeVram: num(m.size_vram), sizeTotal: num(m.size), expiresAt: typeof m.expires_at === 'string' ? m.expires_at : null }))
  }

  async *chat(request: ChatRequest): AsyncGenerator<ChatChunk> {
    const controller = new AbortController()
    const onAbort = (): void => controller.abort(request.signal.reason)
    if (request.signal.aborted) onAbort()
    request.signal.addEventListener('abort', onAbort, { once: true })
    let timedOut = false
    let timer: NodeJS.Timeout | undefined
    const arm = (ms: number): void => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, ms)
    }
    arm(request.firstTokenTimeoutMs)
    try {
      let res: Response
      try {
        res = await fetch(`${this.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            model: request.model,
            messages: request.messages.map(toOllama),
            stream: true,
            ...(request.tools ? { tools: request.tools.map((t) => ({ type: 'function', function: t })) } : {}),
            ...(request.disableThinking ? { think: false } : {}),
          }),
        })
      } catch (err) {
        if (request.signal.aborted) throw new AppError('aborted', 499, 'Réponse interrompue.')
        if (timedOut) throw new AppError('ollama_timeout', 504, `Le modèle n’a rien répondu en ${Math.round(request.firstTokenTimeoutMs / 1000)} s (chargement trop long ?).`)
        throw unreachable(this.baseUrl, err)
      }
      if (!res.ok || !res.body) {
        const detail = await res.text().catch(() => '')
        let message = detail.slice(0, 300)
        try {
          message = str((JSON.parse(detail) as { error?: unknown }).error, message)
        } catch {
          /* corps non JSON */
        }
        if (res.status === 404) throw new AppError('model_missing', 404, `Le modèle « ${request.model} » n’est pas installé dans Ollama (${message}).`)
        throw new AppError('ollama_error', 502, `Ollama a refusé la demande (${res.status}) : ${message}`)
      }
      const decoder = new TextDecoder()
      let buffer = ''
      try {
        for await (const chunk of res.body) {
          arm(request.idleTimeoutMs)
          buffer += decoder.decode(chunk as Uint8Array, { stream: true })
          let nl = buffer.indexOf('\n')
          while (nl >= 0) {
            const line = buffer.slice(0, nl).trim()
            buffer = buffer.slice(nl + 1)
            nl = buffer.indexOf('\n')
            if (!line) continue
            let data: OllamaChatLine
            try {
              data = JSON.parse(line) as OllamaChatLine
            } catch {
              continue
            }
            if (data.error) throw new AppError('ollama_error', 502, `Ollama : ${data.error}`)
            if (data.message?.content) yield { type: 'token', text: data.message.content }
            for (const call of data.message?.tool_calls ?? []) {
              const name = call.function?.name
              const args = call.function?.arguments
              if (typeof name === 'string') yield { type: 'tool', call: { name, arguments: args && typeof args === 'object' ? (args as Record<string, unknown>) : {} } }
            }
            if (data.done) {
              const evalNs = num(data.eval_duration)
              const tokens = num(data.eval_count)
              yield {
                type: 'done',
                stats: {
                  tokens,
                  tokensPerSec: evalNs > 0 ? Math.round((tokens / (evalNs / 1e9)) * 10) / 10 : 0,
                  totalMs: Math.round(num(data.total_duration) / 1e6),
                  loadMs: Math.round(num(data.load_duration) / 1e6),
                },
              }
              return
            }
          }
        }
      } catch (err) {
        if (err instanceof AppError) throw err
        if (request.signal.aborted) throw new AppError('aborted', 499, 'Réponse interrompue.')
        if (timedOut) throw new AppError('ollama_timeout', 504, 'Le modèle a cessé de répondre en cours de réponse.')
        throw unreachable(this.baseUrl, err)
      }
    } finally {
      clearTimeout(timer)
      request.signal.removeEventListener('abort', onAbort)
    }
  }

  async structured(request: { model: string; messages: ChatTurn[]; schema: Record<string, unknown>; timeoutMs: number }): Promise<unknown> {
    let res: Response
    try {
      res = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(request.timeoutMs),
        body: JSON.stringify({ model: request.model, messages: request.messages.map(toOllama), stream: false, format: request.schema, think: false, options: { temperature: 0, num_predict: 40 } }),
      })
    } catch (err) {
      throw unreachable(this.baseUrl, err)
    }
    if (!res.ok) throw new AppError('ollama_error', 502, `Ollama a répondu ${res.status}.`)
    const body = (await res.json()) as { message?: { content?: string } }
    return JSON.parse(body.message?.content ?? '{}')
  }
}
