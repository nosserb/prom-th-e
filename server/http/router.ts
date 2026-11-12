/** Petit routeur HTTP : pas de dépendance, seulement ce dont le serveur local a besoin. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { z } from 'zod'
import { AppError, badRequest, describeError } from '../errors.ts'

const MAX_BODY = 256 * 1024

export interface NdjsonStream {
  readonly closed: boolean
  write(event: unknown): void
  end(): void
}

export interface Ctx {
  req: IncomingMessage
  res: ServerResponse
  url: URL
  params: Record<string, string>
  body<T>(schema: z.ZodType<T>): Promise<T>
  json(data: unknown, status?: number): void
  text(body: string, contentType: string, filename?: string): void
  stream(): NdjsonStream
}

export type Handler = (ctx: Ctx) => Promise<void> | void

interface Route {
  method: string
  parts: string[]
  handler: Handler
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buf = chunk as Buffer
    size += buf.length
    if (size > MAX_BODY) throw new AppError('too_large', 413, 'Requête trop volumineuse.')
    chunks.push(buf)
  }
  if (size === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw badRequest('Le corps de la requête n’est pas du JSON valide.')
  }
}

export function sendJson(res: ServerResponse, data: unknown, status = 200): void {
  if (res.headersSent) return
  const body = JSON.stringify(data)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' })
  res.end(body)
}

export function sendError(res: ServerResponse, err: unknown): void {
  const { code, message, status } = describeError(err)
  if (res.headersSent) {
    // Flux déjà commencé : l'erreur part comme dernier événement.
    res.write(`${JSON.stringify({ type: 'error', code, message })}\n`)
    res.end()
    return
  }
  sendJson(res, { error: { code, message } }, status === 499 ? 400 : status)
}

export class Router {
  private readonly routes: Route[] = []

  add(method: 'GET' | 'POST' | 'PUT' | 'DELETE', pattern: string, handler: Handler): void {
    this.routes.push({ method, parts: pattern.split('/').filter(Boolean), handler })
  }

  private match(method: string, pathname: string): { handler: Handler; params: Record<string, string> } | 'method' | null {
    const parts = pathname.split('/').filter(Boolean)
    let pathMatched = false
    for (const route of this.routes) {
      if (route.parts.length !== parts.length) continue
      const params: Record<string, string> = {}
      let ok = true
      for (let i = 0; i < parts.length; i++) {
        const expected = route.parts[i] ?? ''
        const actual = parts[i] ?? ''
        if (expected.startsWith(':')) {
          try {
            params[expected.slice(1)] = decodeURIComponent(actual)
          } catch {
            ok = false
          }
        } else if (expected !== actual) ok = false
        if (!ok) break
      }
      if (!ok) continue
      pathMatched = true
      if (route.method === method) return { handler: route.handler, params }
    }
    return pathMatched ? 'method' : null
  }

  /** Traite une requête d'API. Renvoie false si aucune route ne correspond. */
  async handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const found = this.match(req.method ?? 'GET', url.pathname)
    if (found === null) return false
    if (found === 'method') {
      sendJson(res, { error: { code: 'method_not_allowed', message: 'Méthode non autorisée pour cette adresse.' } }, 405)
      return true
    }
    const ctx: Ctx = {
      req,
      res,
      url,
      params: found.params,
      body: async (schema) => {
        const parsed = schema.safeParse(await readBody(req))
        if (!parsed.success) {
          const issue = parsed.error.issues[0]
          throw badRequest(issue ? `${issue.path.join('.') || 'requête'} : ${issue.message}` : 'Requête invalide.', 'invalid_input')
        }
        return parsed.data
      },
      json: (data, status) => sendJson(res, data, status),
      text: (body, contentType, filename) => {
        res.writeHead(200, {
          'Content-Type': `${contentType}; charset=utf-8`,
          'Cache-Control': 'no-store',
          ...(filename ? { 'Content-Disposition': `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"` } : {}),
        })
        res.end(body)
      },
      stream: () => {
        let closed = false
        res.on('close', () => {
          closed = true
        })
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' })
        return {
          get closed() {
            return closed || res.writableEnded
          },
          write: (event) => {
            if (!closed && !res.writableEnded) res.write(`${JSON.stringify(event)}\n`)
          },
          end: () => {
            if (!res.writableEnded) res.end()
          },
        }
      },
    }
    try {
      await found.handler(ctx)
    } catch (err) {
      sendError(res, err)
    }
    return true
  }
}

/** Envoie les événements d'un générateur. Si le client se déconnecte, le générateur est fermé (ce qui annule le travail en cours). */
export async function pipeEvents(ctx: Ctx, events: AsyncIterable<unknown>): Promise<void> {
  const stream = ctx.stream()
  try {
    for await (const event of events) {
      if (stream.closed) break
      stream.write(event)
    }
  } catch (err) {
    const { code, message } = describeError(err)
    stream.write({ type: 'error', code, message })
  } finally {
    stream.end()
  }
}
