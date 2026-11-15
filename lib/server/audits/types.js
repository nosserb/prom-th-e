import { badRequest } from '../errors.js';
import { isSingleHost } from '../engine/paths.js';
/** « exemple.fr », « https://exemple.fr/chemin » ou « exemple.fr:8443 » : renvoie l'hôte et le port éventuel. */
export function parseHost(value, field = 'Cible') {
    const raw = (value ?? '').trim();
    if (!raw)
        throw badRequest(`${field} : indique un nom d’hôte ou une adresse IP.`);
    let host = raw;
    let port = null;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
        try {
            const url = new URL(raw);
            host = url.hostname;
            port = url.port ? Number(url.port) : null;
        }
        catch {
            throw badRequest(`${field} : adresse invalide.`);
        }
    }
    else {
        if (raw.includes('/'))
            throw badRequest(`${field} : indique seulement l’hôte, sans chemin ni masque (« ${raw} »).`);
        host = raw;
        const m = /^(.*):(\d{1,5})$/.exec(host);
        if (m && !host.includes('::')) {
            host = m[1] ?? host;
            port = Number(m[2]);
        }
    }
    host = host.toLowerCase().replace(/^\[|\]$/g, '');
    if (!isSingleHost(host))
        throw badRequest(`${field} : « ${raw} » n’est pas un hôte unique (ni plage, ni masque).`);
    if (port !== null && (port < 1 || port > 65535))
        throw badRequest(`${field} : port invalide.`);
    return { host, port };
}
export function parseUrl(value, field = 'URL') {
    const raw = (value ?? '').trim();
    if (!raw)
        throw badRequest(`${field} : indique une adresse, par exemple https://exemple.fr.`);
    let url;
    try {
        url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    }
    catch {
        throw badRequest(`${field} : adresse invalide.`);
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:')
        throw badRequest(`${field} : seules les adresses http et https sont acceptées.`);
    if (url.username || url.password)
        throw badRequest(`${field} : pas d’identifiants dans l’adresse.`);
    return url;
}
export const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
/** Le compte d'un résumé de passage, dans les mots de la console (relecture D, décision D2) : « rien à corriger » à zéro. */
export const resteACorriger = (n) => (n === 0 ? 'rien à corriger' : plural(n, 'constat à corriger', 'constats à corriger'));
/** Le même compte en tête de phrase : « Rien à corriger », « 2 constats à corriger ». */
export const resteACorrigerEnTete = (n) => (n === 0 ? 'Rien à corriger' : resteACorriger(n));
