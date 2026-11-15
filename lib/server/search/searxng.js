import { AppError } from '../errors.js';
export const SEARCH_TIMEOUT_MS = 12_000;
export const MAX_SOURCES = 6;
const MAX_SNIPPET = 280;
/** Même règle que le schéma des réglages : l'adresse de SearXNG reste sur cette machine. */
export const isLoopbackUrl = (url) => /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?\/?$/i.test(url);
const clean = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
/** Coupe sans casser un mot (sauf un mot seul plus long que la limite). */
export function cut(text, max) {
    if (text.length <= max)
        return text;
    const head = text.slice(0, max);
    const space = text[max] === ' ' ? max : head.lastIndexOf(' ');
    return `${(space > 0 ? head.slice(0, space) : head).replace(/[\s,.;:]+$/, '')}…`;
}
/** Les sources d'une recherche générale : adresses http(s) seulement, sans doublon, dans l'ordre de SearXNG. */
export function toSources(results) {
    if (!Array.isArray(results))
        return [];
    const seen = new Set();
    const out = [];
    for (const r of results) {
        const url = clean(r?.url);
        const title = clean(r?.title);
        if (!/^https?:\/\/[^\s]+$/i.test(url) || !title || seen.has(url))
            continue;
        seen.add(url);
        const engines = Array.isArray(r.engines) ? r.engines.filter((e) => typeof e === 'string') : [];
        out.push({
            n: out.length + 1,
            title: cut(title, 160),
            url,
            snippet: cut(clean(r.content), MAX_SNIPPET),
            engines,
            publishedDate: typeof r.publishedDate === 'string' && r.publishedDate ? r.publishedDate : null,
        });
        if (out.length >= MAX_SOURCES)
            break;
    }
    return out;
}
const STOP = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'a', 'au', 'aux', 'en', 'et', 'un', 'une', 'the', 'of']);
/** Mots significatifs d'un nom de lieu, sans accents ni majuscules. */
export function placeWords(name) {
    return name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3 && !STOP.has(w));
}
/** Mots qui disent ce qu'on veut savoir d'un lieu (son adresse, sa carte, le chemin), pas le lieu lui-même. */
const PLACE_NOISE = new Set(['adresse', 'carte', 'plan', 'itineraire', 'localisation', 'emplacement', 'coordonnees', 'gps', 'trouver', 'situe', 'ou', 'acces']);
const plain = (word) => word
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9']/g, '');
/**
 * Ce qu'on cherche sur la carte, dans l'ordre : la requête sans ses mots de service, puis le lieu du classificateur.
 * Le lieu se réduit souvent à la ville (« Amiens, France » pour la gare d'Amiens), la requête garde l'endroit.
 */
export function placeCandidates(query, place) {
    const fromQuery = query
        .split(/\s+/)
        .filter((w) => w && !PLACE_NOISE.has(plain(w)))
        .join(' ');
    const seen = new Set();
    return [fromQuery, place.trim()].filter((q) => {
        const key = q.split(/\s+/).map(plain).join(' ');
        if (!q || seen.has(key))
            return false;
        seen.add(key);
        return true;
    });
}
function formatAddress(address, name) {
    if (!address || typeof address !== 'object')
        return null;
    const a = address;
    const street = [clean(a.house_number), clean(a.road)].filter(Boolean).join(' ');
    const city = [clean(a.postcode), clean(a.locality)].filter(Boolean).join(' ');
    const parts = [street, city, clean(a.country)].filter((p) => p && p !== name);
    return parts.length > 0 ? parts.join(', ') : null;
}
/** Un nombre fini, ou null. Une chaîne vide ou blanche n'est pas 0. */
const num = (v) => {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN;
    return Number.isFinite(n) ? n : null;
};
/** Plus de la moitié des mots voulus (placeWords) se trouvent dans le texte. Sans mot voulu, rien ne passe. */
export function hasMajority(wanted, text) {
    if (wanted.length === 0)
        return false;
    const own = new Set(placeWords(text));
    return wanted.filter((w) => own.has(w)).length * 2 > wanted.length;
}
/** Les images d'une recherche : vignettes en https ou en data:image, sans doublon, dans l'ordre de SearXNG. */
export function toImages(results) {
    if (!Array.isArray(results))
        return [];
    const seen = new Set();
    const out = [];
    for (const r of results) {
        const thumbnail = clean(r?.thumbnail_src) || clean(r?.thumbnail) || clean(r?.img_src);
        const url = clean(r?.url);
        if (!/^(https:\/\/|data:image\/)/i.test(thumbnail) || !/^https?:\/\/[^\s]+$/i.test(url) || seen.has(thumbnail))
            continue;
        seen.add(thumbnail);
        const engines = Array.isArray(r.engines) ? r.engines.filter((e) => typeof e === 'string') : typeof r.engine === 'string' ? [r.engine] : [];
        out.push({ thumbnail, url, title: cut(clean(r.title), 160), engines });
        if (out.length >= 40)
            break;
    }
    return out;
}
/**
 * Le lieu à montrer : le premier résultat avec des coordonnées dont le nom et l'adresse contiennent PLUS de la moitié
 * des mots du lieu demandé (la partie avant la virgule). Sinon, pas de carte : « ANSSI, Paris » ne doit montrer ni une
 * assurance (« Assurances ANSSUR ») ni le « Boulevard de Paris ».
 */
export function toPlace(results, wanted) {
    if (!Array.isArray(results))
        return null;
    const words = placeWords(wanted.split(',')[0] ?? wanted);
    for (const r of results) {
        const lat = num(r?.latitude);
        const lon = num(r?.longitude);
        const name = clean(r?.title);
        if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !name)
            continue;
        const address = (r.address ?? {});
        if (words.length > 0 && !hasMajority(words, `${name} ${clean(address.name)} ${clean(address.locality)}`))
            continue;
        const box = Array.isArray(r.boundingbox) ? r.boundingbox.map(num) : [];
        const bbox = box.length === 4 && box.every((v) => v !== null) ? box : null;
        const url = clean(r.url);
        const osm = (r.osm ?? {});
        const osmId = ['node', 'way', 'relation'].includes(String(osm.type)) && /^\d{1,12}$/.test(String(osm.id)) ? `${String(osm.type)}/${String(osm.id)}` : null;
        return {
            name: cut(name, 120),
            address: formatAddress(r.address, name),
            lat,
            lon,
            bbox,
            osmUrl: /^https:\/\/(www\.)?openstreetmap\.org\//.test(url) ? url : osmLink(lat, lon),
            osm: osmId,
            city: clean(address.locality) || null,
        };
    }
    return null;
}
export const osmLink = (lat, lon) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=16/${lat}/${lon}`;
export class Searxng {
    url;
    fetcher;
    constructor(url, fetcher = fetch) {
        this.url = url;
        this.fetcher = fetcher;
    }
    base() {
        const url = this.url().replace(/\/+$/, '');
        if (!isLoopbackUrl(url))
            throw new AppError('search_url', 400, 'L’adresse de SearXNG doit rester sur cette machine (127.0.0.1).');
        return url;
    }
    async get(params, signal) {
        const base = this.base();
        const query = new URLSearchParams({ format: 'json', language: 'fr', safesearch: '1', ...params });
        let res;
        try {
            res = await this.fetcher(`${base}/search?${query}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(SEARCH_TIMEOUT_MS)]), headers: { Accept: 'application/json' } });
        }
        catch (err) {
            if (signal.aborted)
                throw err;
            if (err instanceof Error && err.name === 'TimeoutError')
                throw new AppError('search_timeout', 504, `SearXNG n’a pas répondu en ${SEARCH_TIMEOUT_MS / 1000} s.`);
            throw new AppError('search_unreachable', 502, `SearXNG ne répond pas sur ${base}. Lance « npm run searxng » pour le démarrer.`);
        }
        if (res.status === 403)
            throw new AppError('search_format', 502, 'SearXNG refuse le format JSON : ajoute json à search.formats dans son settings.yml.');
        if (!res.ok)
            throw new AppError('search_error', 502, `SearXNG a répondu ${res.status}.`);
        try {
            return (await res.json());
        }
        catch {
            throw new AppError('search_error', 502, 'SearXNG a renvoyé une réponse illisible.');
        }
    }
    async web(query, signal) {
        const body = await this.get({ q: query }, signal);
        return toSources(body.results);
    }
    async place(name, signal) {
        const body = await this.get({ q: name, categories: 'map' }, signal);
        return toPlace(body.results, name);
    }
    async images(query, signal) {
        const body = await this.get({ q: query, categories: 'images' }, signal);
        return toImages(body.results);
    }
    async health() {
        const started = performance.now();
        let base;
        try {
            base = this.base();
        }
        catch (err) {
            return { available: false, latencyMs: null, error: err.message };
        }
        try {
            const res = await this.fetcher(`${base}/healthz`, { signal: AbortSignal.timeout(2000) });
            if (!res.ok)
                return { available: false, latencyMs: null, error: `SearXNG a répondu ${res.status}.` };
            return { available: true, latencyMs: Math.round(performance.now() - started), error: null };
        }
        catch {
            return { available: false, latencyMs: null, error: `SearXNG ne répond pas sur ${base}. Lance « npm run searxng ».` };
        }
    }
}
