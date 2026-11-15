/**
 * Garde de l'API locale.
 *
 * Un serveur qui exécute des commandes ne doit répondre qu'à sa propre interface. Trois contrôles :
 *  - Host : seuls 127.0.0.1 et localhost sur le bon port (bloque le « DNS rebinding ») ;
 *  - Origin : si le navigateur l'envoie, ce doit être l'interface elle-même (bloque les autres sites) ;
 *  - jeton de session : exigé sur toute l'API, sauf la route qui le délivre à l'interface.
 */
import { timingSafeEqual } from 'node:crypto';
const DEV_PORT = 5173;
export function allowedHosts(options) {
    const ports = options.dev ? [options.port, DEV_PORT] : [options.port];
    return ports.flatMap((port) => [`127.0.0.1:${port}`, `localhost:${port}`]);
}
function sameToken(given, expected) {
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
}
export function checkRequest(req, pathname, options) {
    const hosts = allowedHosts(options);
    const host = (req.headers.host ?? '').toLowerCase();
    if (!hosts.includes(host))
        return { ok: false, status: 421, code: 'bad_host', message: 'Hôte non autorisé.' };
    const origin = req.headers.origin;
    if (origin !== undefined && !hosts.some((h) => origin.toLowerCase() === `http://${h}`))
        return { ok: false, status: 403, code: 'bad_origin', message: 'Origine non autorisée.' };
    if (!pathname.startsWith('/api/'))
        return { ok: true };
    const site = req.headers['sec-fetch-site'];
    if (site === 'cross-site')
        return { ok: false, status: 403, code: 'cross_site', message: 'Requête venant d’un autre site refusée.' };
    if (pathname === '/api/session') {
        if (req.method !== 'GET')
            return { ok: false, status: 405, code: 'method_not_allowed', message: 'Méthode non autorisée.' };
        if (site !== undefined && site !== 'same-origin' && site !== 'none')
            return { ok: false, status: 403, code: 'cross_site', message: 'Requête venant d’un autre site refusée.' };
        return { ok: true };
    }
    const token = req.headers['x-promethee-token'];
    if (typeof token !== 'string' || !sameToken(token, options.token))
        return { ok: false, status: 401, code: 'bad_token', message: 'Jeton de session absent ou invalide. Recharge la page.' };
    return { ok: true };
}
export const PAIR_PATH = '/api/telephone/appairer';
export function checkRemoteRequest(req, pathname, options) {
    const host = (req.headers.host ?? '').toLowerCase();
    if (!options.hosts.includes(host))
        return { ok: false, status: 421, code: 'bad_host', message: 'Hôte non autorisé.' };
    const origin = req.headers.origin;
    if (origin !== undefined && origin.toLowerCase() !== `https://${host}`)
        return { ok: false, status: 403, code: 'bad_origin', message: 'Origine non autorisée.' };
    if (!pathname.startsWith('/api/'))
        return { ok: true, device: null };
    const site = req.headers['sec-fetch-site'];
    if (site !== undefined && site !== 'same-origin' && site !== 'none')
        return { ok: false, status: 403, code: 'cross_site', message: 'Requête venant d’un autre site refusée.' };
    if (pathname === PAIR_PATH) {
        if (req.method !== 'POST')
            return { ok: false, status: 405, code: 'method_not_allowed', message: 'Méthode non autorisée.' };
        return { ok: true, device: null };
    }
    const device = options.device(req.headers.cookie);
    if (device === null)
        return { ok: false, status: 401, code: 'not_paired', message: 'Ce téléphone n’est pas appairé. Sur le PC, ouvre Réglages, Téléphone, puis scanne le QR code ou tape le code affiché.' };
    if (pathname === '/api/session') {
        if (req.method !== 'GET')
            return { ok: false, status: 405, code: 'method_not_allowed', message: 'Méthode non autorisée.' };
        return { ok: true, device };
    }
    const token = req.headers['x-promethee-token'];
    if (typeof token !== 'string' || !sameToken(token, options.token))
        return { ok: false, status: 401, code: 'bad_token', message: 'Jeton de session absent ou invalide. Recharge la page.' };
    return { ok: true, device };
}
