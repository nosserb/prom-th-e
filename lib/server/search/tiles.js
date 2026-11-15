/**
 * Tuiles de carte d'OpenStreetMap, servies par le serveur local.
 *
 * La CSP de la console n'autorise que ses propres images : le serveur va chercher la tuile, la garde sept jours
 * sur le disque et la renvoie. Règles d'usage d'OSM respectées : User-Agent qui nomme l'application, deux
 * connexions au plus, cache local. https://operations.osmfoundation.org/policies/tiles/
 */
import fs from 'node:fs';
import path from 'node:path';
import { VERSION } from '../config.js';
import { AppError, badRequest } from '../errors.js';
export const TILE_URL = 'https://tile.openstreetmap.org';
export const MAX_ZOOM = 19;
const KEEP_MS = 7 * 86_400_000;
const MAX_PARALLEL = 2;
const MAX_TILE_BYTES = 512 * 1024;
/** z, x, y entiers et dans la grille du niveau de zoom. */
export function parseTile(z, x, y) {
    const ok = (s) => /^\d{1,7}$/.test(s);
    if (!ok(z) || !ok(x) || !ok(y.replace(/\.png$/, '')))
        throw badRequest('Tuile invalide.');
    const t = { z: Number(z), x: Number(x), y: Number(y.replace(/\.png$/, '')) };
    const size = 2 ** t.z;
    if (t.z > MAX_ZOOM || t.x >= size || t.y >= size)
        throw badRequest('Tuile hors de la carte.');
    return t;
}
export class TileCache {
    dir;
    fetcher;
    memory = new Map();
    pending = new Map();
    active = 0;
    queue = [];
    /** dir null : cache en mémoire seulement (tests). */
    constructor(dir, fetcher = fetch) {
        this.dir = dir;
        this.fetcher = fetcher;
    }
    file(z, x, y) {
        return this.dir ? path.join(this.dir, String(z), String(x), `${y}.png`) : null;
    }
    cached(key, file, fresh) {
        if (!file)
            return this.memory.get(key) ?? null;
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (!stat || (fresh && Date.now() - stat.mtimeMs > KEEP_MS))
            return null;
        return fs.readFileSync(file);
    }
    async slot(work) {
        if (this.active >= MAX_PARALLEL)
            await new Promise((resolve) => this.queue.push(resolve));
        this.active++;
        try {
            return await work();
        }
        finally {
            this.active--;
            this.queue.shift()?.();
        }
    }
    async get(z, x, y) {
        const key = `${z}/${x}/${y}`;
        const file = this.file(z, x, y);
        const fresh = this.cached(key, file, true);
        if (fresh)
            return fresh;
        const running = this.pending.get(key);
        if (running)
            return running;
        const work = this.slot(() => this.download(key, file)).finally(() => this.pending.delete(key));
        this.pending.set(key, work);
        return work;
    }
    async download(key, file) {
        let body;
        try {
            const res = await this.fetcher(`${TILE_URL}/${key}.png`, { headers: { 'User-Agent': `Promethee/${VERSION} (console locale, carte des recherches)` }, signal: AbortSignal.timeout(10_000) });
            if (!res.ok)
                throw new Error(`HTTP ${res.status}`);
            body = Buffer.from(await res.arrayBuffer());
            if (body.length === 0 || body.length > MAX_TILE_BYTES)
                throw new Error('taille inattendue');
        }
        catch {
            // Hors ligne : une tuile ancienne vaut mieux qu'un trou dans la carte
            const stale = this.cached(key, file, false);
            if (stale)
                return stale;
            throw new AppError('tile_unreachable', 502, 'Impossible de charger la carte depuis OpenStreetMap.');
        }
        if (file) {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            const tmp = `${file}.${process.pid}.tmp`;
            fs.writeFileSync(tmp, body);
            fs.renameSync(tmp, file);
        }
        else
            this.memory.set(key, body);
        return body;
    }
}
