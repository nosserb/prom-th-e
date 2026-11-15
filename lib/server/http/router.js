import { AppError, badRequest, describeError } from '../errors.js';
const MAX_BODY = 256 * 1024;
async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        const buf = chunk;
        size += buf.length;
        if (size > MAX_BODY)
            throw new AppError('too_large', 413, 'Requête trop volumineuse.');
        chunks.push(buf);
    }
    if (size === 0)
        return {};
    try {
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    }
    catch {
        throw badRequest('Le corps de la requête n’est pas du JSON valide.');
    }
}
export function sendJson(res, data, status = 200) {
    if (res.headersSent)
        return;
    const body = JSON.stringify(data);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
    res.end(body);
}
export function sendError(res, err) {
    const { code, message, status } = describeError(err);
    if (res.headersSent) {
        // Flux déjà commencé : l'erreur part comme dernier événement.
        res.write(`${JSON.stringify({ type: 'error', code, message })}\n`);
        res.end();
        return;
    }
    sendJson(res, { error: { code, message } }, status === 499 ? 400 : status);
}
export class Router {
    routes = [];
    add(method, pattern, handler) {
        this.routes.push({ method, parts: pattern.split('/').filter(Boolean), handler });
    }
    match(method, pathname) {
        const parts = pathname.split('/').filter(Boolean);
        let pathMatched = false;
        for (const route of this.routes) {
            if (route.parts.length !== parts.length)
                continue;
            const params = {};
            let ok = true;
            for (let i = 0; i < parts.length; i++) {
                const expected = route.parts[i] ?? '';
                const actual = parts[i] ?? '';
                if (expected.startsWith(':')) {
                    try {
                        params[expected.slice(1)] = decodeURIComponent(actual);
                    }
                    catch {
                        ok = false;
                    }
                }
                else if (expected !== actual)
                    ok = false;
                if (!ok)
                    break;
            }
            if (!ok)
                continue;
            pathMatched = true;
            if (route.method === method)
                return { handler: route.handler, params };
        }
        return pathMatched ? 'method' : null;
    }
    /** Traite une requête d'API. Renvoie false si aucune route ne correspond. */
    async handle(req, res, url) {
        const found = this.match(req.method ?? 'GET', url.pathname);
        if (found === null)
            return false;
        if (found === 'method') {
            sendJson(res, { error: { code: 'method_not_allowed', message: 'Méthode non autorisée pour cette adresse.' } }, 405);
            return true;
        }
        const ctx = {
            req,
            res,
            url,
            params: found.params,
            body: async (schema) => {
                const parsed = schema.safeParse(await readBody(req));
                if (!parsed.success) {
                    const issue = parsed.error.issues[0];
                    throw badRequest(issue ? `${issue.path.join('.') || 'requête'} : ${issue.message}` : 'Requête invalide.', 'invalid_input');
                }
                return parsed.data;
            },
            json: (data, status) => sendJson(res, data, status),
            text: (body, contentType, filename) => {
                res.writeHead(200, {
                    'Content-Type': `${contentType}; charset=utf-8`,
                    'Cache-Control': 'no-store',
                    ...(filename ? { 'Content-Disposition': `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"` } : {}),
                });
                res.end(body);
            },
            stream: () => {
                let closed = false;
                res.on('close', () => {
                    closed = true;
                });
                res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
                return {
                    get closed() {
                        return closed || res.writableEnded;
                    },
                    write: (event) => {
                        if (!closed && !res.writableEnded)
                            res.write(`${JSON.stringify(event)}\n`);
                    },
                    end: () => {
                        if (!res.writableEnded)
                            res.end();
                    },
                };
            },
        };
        try {
            await found.handler(ctx);
        }
        catch (err) {
            sendError(res, err);
        }
        return true;
    }
}
/** Envoie les événements d'un générateur. Si le client se déconnecte, le générateur est fermé (ce qui annule le travail en cours). */
export async function pipeEvents(ctx, events) {
    const stream = ctx.stream();
    try {
        for await (const event of events) {
            if (stream.closed)
                break;
            stream.write(event);
        }
    }
    catch (err) {
        const { code, message } = describeError(err);
        stream.write({ type: 'error', code, message });
    }
    finally {
        stream.end();
    }
}
