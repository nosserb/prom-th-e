import { VERSION } from '../config.js';
import { AppError } from '../errors.js';
import { cut } from './searxng.js';
/**
 * Deux instances publiques, dans l'ordre. Mesuré le 15/11/2026 aux heures chargées : la principale répondait 502 « at
 * capacity » ou en 38 s, celle de VK en 17 s, pour les hôtels de Paris (757 Ko). La seconde part si la première échoue
 * ou n'a pas répondu au bout de HEDGE_MS. La première réponse gagne, l'autre est abandonnée.
 */
export const OVERPASS_URLS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
/** Points rendus au plus. total dit combien il y en a en tout. */
export const MAX_POINTS = 2000;
const TIMEOUT_MS = 45_000;
const HEDGE_MS = 8_000;
/**
 * Quand toutes les instances refusent (429, 502, 503, 504), on réessaie après 3 s, puis 6 s, 12 s, tant que le tout
 * tient en une minute, comme le demande Overpass. Mesuré le 15/11/2026 : VK répondait 504 en 0,5 s pendant que la
 * principale refusait par moments, et répondait en 33 s à d'autres.
 */
const RETRY_MS = 3_000;
const BUDGET_MS = 60_000;
/** Attend `ms`, ou rejette dès que `signal` est arrêté. */
function sleep(ms, signal) {
    return new Promise((resolve, reject) => {
        if (signal.aborted)
            return reject(new DOMException('Opération interrompue.', 'AbortError'));
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', stop);
            resolve();
        }, ms);
        const stop = () => {
            clearTimeout(timer);
            reject(new DOMException('Opération interrompue.', 'AbortError'));
        };
        signal.addEventListener('abort', stop, { once: true });
    });
}
const clean = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
const coord = (n) => n.toFixed(7);
/** La requête Overpass : le nombre de lieux nommés de la catégorie dans la zone, puis leurs noms, centres et étiquettes. */
export function overpassQuery(filter, zone) {
    let scope = '';
    let clause;
    if (zone.kind === 'area') {
        scope = `area(${zone.id})->.zone;`;
        clause = '(area.zone)';
    }
    else if (zone.kind === 'bbox') {
        const [south, north, west, east] = zone.bbox;
        clause = `(${coord(south)},${coord(west)},${coord(north)},${coord(east)})`;
    }
    else
        clause = `(around:${Math.round(zone.radius)},${coord(zone.lat)},${coord(zone.lon)})`;
    return `[out:json][timeout:20];${scope}nwr${filter}["name"]${clause}->.lieux;.lieux out count;.lieux out tags center ${MAX_POINTS};`;
}
/** L'adresse d'après les étiquettes addr:* : « 12 Rue de Tolbiac, 75013 Paris », ou null. */
export function addressOf(tags) {
    const street = [clean(tags['addr:housenumber']), clean(tags['addr:street'])].filter(Boolean).join(' ');
    const city = [clean(tags['addr:postcode']), clean(tags['addr:city'])].filter(Boolean).join(' ');
    const out = [street, city].filter(Boolean).join(', ');
    return out ? cut(out, 160) : null;
}
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** Les lieux d'une réponse Overpass : nommés, avec des coordonnées, dans l'ordre d'Overpass. */
export function toPoints(body) {
    const elements = Array.isArray(body?.elements) ? body.elements : [];
    let total = 0;
    const points = [];
    for (const e of elements) {
        const tags = (e?.tags ?? {});
        if (e?.type === 'count') {
            total = Number(tags.total) || 0;
            continue;
        }
        if (!['node', 'way', 'relation'].includes(String(e?.type)) || typeof e.id !== 'number')
            continue;
        const center = (e.type === 'node' ? e : (e.center ?? {}));
        const lat = num(center.lat);
        const lon = num(center.lon);
        const name = clean(tags.name);
        if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !name)
            continue;
        points.push({ name: cut(name, 120), lat, lon, address: addressOf(tags), osm: `${String(e.type)}/${e.id}` });
    }
    return { total: Math.max(total, points.length), points };
}
export class Overpass {
    fetcher;
    urls;
    hedgeMs;
    retryMs;
    budgetMs;
    constructor(fetcher = fetch, urls = OVERPASS_URLS, hedgeMs = HEDGE_MS, retryMs = RETRY_MS, budgetMs = BUDGET_MS) {
        this.fetcher = fetcher;
        this.urls = urls;
        this.hedgeMs = hedgeMs;
        this.retryMs = retryMs;
        this.budgetMs = budgetMs;
    }
    /** Des tours sur les instances, avec une attente qui double entre deux tours refusés, dans le budget d'une minute. */
    async run(query, signal) {
        const started = Date.now();
        let wait = this.retryMs;
        for (;;) {
            try {
                return await this.round(query, signal);
            }
            catch (err) {
                const busy = err instanceof AppError && err.code === 'map_busy';
                if (signal.aborted || !busy || Date.now() - started + wait > this.budgetMs)
                    throw err;
                await sleep(wait, signal);
                wait *= 2;
            }
        }
    }
    /** Un tour : les instances l'une après l'autre, ou ensemble passé HEDGE_MS. La première réponse lisible gagne. */
    round(query, signal) {
        return new Promise((resolve, reject) => {
            const controllers = [];
            let next = 0;
            let running = 0;
            let settled = false;
            let lastError = null;
            let timer;
            const finish = (fn) => {
                if (settled)
                    return;
                settled = true;
                clearTimeout(timer);
                for (const c of controllers)
                    c.abort();
                signal.removeEventListener('abort', onAbort);
                fn();
            };
            const onAbort = () => finish(() => reject(signal.reason instanceof Error ? signal.reason : new DOMException('Opération interrompue.', 'AbortError')));
            const start = () => {
                const url = this.urls[next++];
                if (url === undefined)
                    return false;
                const controller = new AbortController();
                controllers.push(controller);
                running++;
                clearTimeout(timer);
                timer = setTimeout(() => {
                    if (!settled)
                        start();
                }, this.hedgeMs);
                this.once(url, query, controller.signal).then((body) => finish(() => resolve(body)), (err) => {
                    running--;
                    if (settled)
                        return;
                    lastError = err;
                    if (!start() && running === 0)
                        finish(() => reject(lastError));
                });
                return true;
            };
            if (signal.aborted)
                return onAbort();
            signal.addEventListener('abort', onAbort, { once: true });
            start();
        });
    }
    async once(url, query, signal) {
        let res;
        try {
            res = await this.fetcher(url, {
                method: 'POST',
                body: new URLSearchParams({ data: query }).toString(),
                headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': `Promethee/${VERSION} (console locale, carte des recherches)` },
                signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
            });
        }
        catch (err) {
            if (signal.aborted)
                throw err;
            if (err instanceof Error && err.name === 'TimeoutError')
                throw new AppError('map_timeout', 504, `OpenStreetMap (Overpass) n’a pas répondu en ${TIMEOUT_MS / 1000} s.`);
            throw new AppError('map_unreachable', 502, 'OpenStreetMap (Overpass) ne répond pas. Vérifie la connexion à internet.');
        }
        if ([429, 502, 503, 504].includes(res.status))
            throw new AppError('map_busy', 503, 'OpenStreetMap (Overpass) est occupé. Réessaie dans une minute.');
        if (!res.ok)
            throw new AppError('map_error', 502, `OpenStreetMap (Overpass) a répondu ${res.status}.`);
        let body;
        try {
            body = (await res.json());
        }
        catch {
            throw new AppError('map_error', 502, 'OpenStreetMap (Overpass) a renvoyé une réponse illisible.');
        }
        // Overpass répond 200 avec une remarque quand la requête dépasse son temps ou sa mémoire
        if (typeof body.remark === 'string' && /error|timed out/i.test(body.remark))
            throw new AppError('map_error', 502, 'OpenStreetMap (Overpass) n’a pas pu finir la recherche. Essaie une zone plus petite.');
        return body;
    }
    async many(filter, zone, signal) {
        const found = toPoints(await this.run(overpassQuery(filter, zone), signal));
        // Une relation sans zone calculée par Overpass (un site, un quartier récent) ne rend rien : sa boîte prend le relais
        if (found.total === 0 && zone.kind === 'area' && zone.bbox)
            return toPoints(await this.run(overpassQuery(filter, { kind: 'bbox', bbox: zone.bbox }), signal));
        return found;
    }
    async tags(osm, signal) {
        const m = /^(node|way|relation)\/(\d{1,12})$/.exec(osm);
        if (!m)
            return null;
        const body = await this.run(`[out:json][timeout:10];${m[1]}(${m[2]});out tags;`, signal);
        const elements = Array.isArray(body.elements) ? body.elements : [];
        const first = elements.find((e) => e?.type === m[1]);
        const tags = first?.tags;
        if (!tags || typeof tags !== 'object')
            return null;
        return Object.fromEntries(Object.entries(tags).filter((e) => typeof e[1] === 'string'));
    }
}
