/**
 * Contrat d'un fournisseur de modèles.
 *
 * Le cerveau ne connaît que cette interface : pour brancher un autre moteur d'inférence
 * (llama.cpp, LM Studio, vLLM…), il suffit d'en écrire une implémentation et de l'enregistrer.
 */
import type { LoadedModel, ModelInfo } from '../../shared/types.ts'

export interface ToolCall {
  name: string
  arguments: Record<string, unknown>
}

export interface ChatTurn {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  toolCalls?: ToolCall[]
  toolName?: string
}

export interface ToolSpec {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface ChatStats {
  tokens: number
  tokensPerSec: number
  totalMs: number
  loadMs: number
}

export type ChatChunk = { type: 'token'; text: string } | { type: 'tool'; call: ToolCall } | { type: 'done'; stats: ChatStats }

export interface ChatRequest {
  model: string
  messages: ChatTurn[]
  tools?: ToolSpec[]
  signal: AbortSignal
  /** Délai avant le premier fragment (inclut le chargement du modèle en mémoire). */
  firstTokenTimeoutMs: number
  /** Délai maximal entre deux fragments. */
  idleTimeoutMs: number
  /** Le modèle sait raisonner à part : on lui demande de répondre directement. */
  disableThinking?: boolean
}

export interface StructuredRequest {
  model: string
  messages: ChatTurn[]
  schema: Record<string, unknown>
  timeoutMs: number
  /** Longueur maximale de la réponse, en tokens. 40 par défaut, assez pour un classement. */
  maxTokens?: number
}

export interface ProviderHealth {
  available: boolean
  version: string | null
  latencyMs: number | null
  error: string | null
}

export interface ModelProvider {
  readonly id: string
  readonly label: string
  readonly baseUrl: string
  health(): Promise<ProviderHealth>
  listModels(): Promise<ModelInfo[]>
  loadedModels(): Promise<LoadedModel[]>
  chat(request: ChatRequest): AsyncGenerator<ChatChunk>
  /** Réponse courte contrainte par un schéma JSON (classement d'une demande, par exemple). */
  structured(request: StructuredRequest): Promise<unknown>
}
