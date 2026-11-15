import { httpRequest, pool } from '../net.js';
import { parseUrl, plural, resteACorrigerEnTete } from '../types.js';
const urlField = { key: 'url', label: 'Adresse du site', help: 'Le site doit être dans ton périmètre autorisé.', placeholder: 'https://exemple.fr', required: true };
/** Suit au plus trois redirections, sans jamais sortir du périmètre autorisé. */
async function fetchPage(start, ctx) {
    const hops = [];
    let current = start.href;
    let result = await httpRequest(current);
    for (let i = 0; i < 3 && result.status >= 300 && result.status < 400 && result.location; i++) {
        const next = new URL(result.location);
        if (!ctx.inScope(next.hostname))
            return { result, hops, leftScope: next.hostname };
        hops.push(next.href);
        current = next.href;
        result = await httpRequest(current);
    }
    return { result, hops, leftScope: null };
}
// ------------------------------------------------------------------ En-têtes HTTP
const SESSION_COOKIE = /sess|sid|auth|token|login|jwt/i;
export function analyzeHeaders(headers, setCookies, isHttps) {
    const findings = [];
    const checks = [];
    const has = (name) => headers[name];
    const check = (label, status, value) => void checks.push({ label, status, value });
    const hsts = has('strict-transport-security');
    if (!isHttps)
        check('Strict-Transport-Security', 'skip', 'page servie en HTTP');
    else if (!hsts) {
        check('Strict-Transport-Security', 'fail', 'absent');
        findings.push({ severity: 'medium', title: 'HSTS absent', detail: 'Sans Strict-Transport-Security, le navigateur accepte de revenir en HTTP : un attaquant sur le réseau peut intercepter la première requête.', recommendation: 'Ajouter « Strict-Transport-Security: max-age=31536000; includeSubDomains ».' });
    }
    else {
        const age = Number(/max-age=(\d+)/i.exec(hsts)?.[1] ?? 0);
        check('Strict-Transport-Security', age >= 15552000 ? 'pass' : 'warn', hsts);
        if (age < 15552000)
            findings.push({ severity: 'low', title: 'HSTS trop court', detail: `max-age vaut ${age} s, soit moins de six mois.`, evidence: hsts, recommendation: 'Passer max-age à 31536000 (un an).' });
    }
    const csp = has('content-security-policy');
    if (!csp) {
        check('Content-Security-Policy', 'fail', 'absent');
        findings.push({ severity: 'medium', title: 'Content-Security-Policy absente', detail: 'Aucune politique ne limite les scripts que la page peut charger : une injection de script (XSS) s’exécute sans obstacle.', recommendation: 'Définir une CSP, en commençant par « default-src \'self\' ».' });
    }
    else {
        // Seule la directive qui gouverne les scripts compte ici : script-src, sinon default-src.
        const directives = new Map(csp.split(';').map((d) => d.trim().split(/\s+/)).filter((parts) => parts[0]).map((parts) => [(parts[0] ?? '').toLowerCase(), parts.slice(1).join(' ')]));
        const scripts = directives.get('script-src') ?? directives.get('default-src') ?? '';
        const loose = /'unsafe-inline'|'unsafe-eval'/.test(scripts);
        check('Content-Security-Policy', loose ? 'warn' : 'pass', csp.length > 120 ? `${csp.slice(0, 120)}…` : csp);
        if (loose)
            findings.push({ severity: 'low', title: 'CSP permissive', detail: 'La politique autorise unsafe-inline ou unsafe-eval pour les scripts, ce qui annule une bonne partie de la protection contre les XSS.', evidence: csp.slice(0, 300), recommendation: 'Remplacer unsafe-inline par des nonces ou des empreintes.' });
    }
    const xfo = has('x-frame-options');
    const frameAncestors = csp ? /frame-ancestors/i.test(csp) : false;
    if (xfo || frameAncestors)
        check('Protection contre l’encadrement', 'pass', xfo ?? 'frame-ancestors (CSP)');
    else {
        check('Protection contre l’encadrement', 'fail', 'ni X-Frame-Options ni frame-ancestors');
        findings.push({ severity: 'medium', title: 'Page encadrable par un autre site', detail: 'Sans X-Frame-Options ni frame-ancestors, la page peut être affichée dans une iframe invisible (détournement de clic).', recommendation: 'Ajouter « X-Frame-Options: DENY » ou « frame-ancestors \'none\' » dans la CSP.' });
    }
    const nosniff = has('x-content-type-options');
    if (nosniff?.toLowerCase().includes('nosniff'))
        check('X-Content-Type-Options', 'pass', nosniff);
    else {
        check('X-Content-Type-Options', 'fail', nosniff ?? 'absent');
        findings.push({ severity: 'low', title: 'X-Content-Type-Options absent', detail: 'Le navigateur peut deviner le type d’un fichier et exécuter comme script un contenu qui n’en est pas un.', recommendation: 'Ajouter « X-Content-Type-Options: nosniff ».' });
    }
    const referrer = has('referrer-policy');
    check('Referrer-Policy', referrer ? 'pass' : 'warn', referrer ?? 'absent');
    if (!referrer)
        findings.push({ severity: 'low', title: 'Referrer-Policy absente', detail: 'L’adresse complète des pages peut être transmise aux sites tiers.', recommendation: 'Ajouter « Referrer-Policy: strict-origin-when-cross-origin ».' });
    const permissions = has('permissions-policy');
    check('Permissions-Policy', permissions ? 'pass' : 'info', permissions ? (permissions.length > 100 ? `${permissions.slice(0, 100)}…` : permissions) : 'absent');
    for (const name of ['server', 'x-powered-by', 'x-aspnet-version']) {
        const value = has(name);
        if (!value)
            continue;
        const versioned = /\d+\.\d+/.test(value);
        check(`En-tête ${name}`, versioned ? 'warn' : 'info', value);
        if (versioned)
            findings.push({ severity: 'low', title: `Version divulguée par l’en-tête ${name}`, detail: 'Connaître la version exacte aide à choisir une faille connue.', evidence: `${name}: ${value}`, recommendation: 'Masquer la version (server_tokens off sous nginx, ServerTokens Prod sous Apache).' });
    }
    for (const cookie of setCookies) {
        const cookieName = cookie.split('=')[0]?.trim() ?? 'cookie';
        const flags = cookie.toLowerCase();
        const missing = [isHttps && !/;\s*secure/.test(flags) ? 'Secure' : null, !/;\s*httponly/.test(flags) ? 'HttpOnly' : null, !/;\s*samesite=/.test(flags) ? 'SameSite' : null].filter((f) => f !== null);
        check(`Cookie ${cookieName}`, missing.length === 0 ? 'pass' : 'fail', missing.length === 0 ? 'Secure, HttpOnly, SameSite' : `manque ${missing.join(', ')}`);
        if (missing.length > 0) {
            const sensitive = SESSION_COOKIE.test(cookieName);
            findings.push({
                severity: sensitive && (missing.includes('Secure') || missing.includes('HttpOnly')) ? 'medium' : 'low',
                title: `Cookie « ${cookieName} » mal protégé`,
                detail: `Attributs manquants : ${missing.join(', ')}.${sensitive ? ' Son nom laisse penser qu’il porte la session.' : ''}`,
                recommendation: 'Poser Secure, HttpOnly et SameSite=Lax (ou Strict) sur les cookies de session.',
            });
        }
    }
    const acao = has('access-control-allow-origin');
    if (acao === '*' && has('access-control-allow-credentials')?.toLowerCase() === 'true') {
        check('CORS', 'fail', 'origine * avec identifiants');
        findings.push({ severity: 'high', title: 'CORS ouvert avec identifiants', detail: 'Access-Control-Allow-Origin: * combiné à Allow-Credentials: true expose les réponses authentifiées à tous les sites.', recommendation: 'Lister les origines autorisées une par une.' });
    }
    else if (acao)
        check('CORS', acao === '*' ? 'info' : 'pass', `Access-Control-Allow-Origin: ${acao}`);
    const summary = `${resteACorrigerEnTete(findings.filter((f) => f.severity !== 'info').length)} sur ${checks.length} vérifications.`;
    return { summary, findings, checks };
}
export const headersModule = {
    info: {
        id: 'headers',
        letter: 'γ',
        title: 'En-têtes HTTP',
        objective: 'Vérifier que le site envoie les en-têtes qui protègent ses visiteurs : HSTS, CSP, anti-encadrement, cookies.',
        perimeter: 'Une requête GET sur l’adresse donnée, plus trois redirections au maximum, sans sortir du périmètre autorisé.',
        results: 'Chaque en-tête attendu avec sa valeur, et pour chaque manque le risque et la ligne à ajouter.',
        input: 'url',
        fields: [urlField],
    },
    resolve: (input) => {
        const url = parseUrl(input.url);
        return { label: url.origin + (url.pathname === '/' ? '' : url.pathname), host: url.hostname };
    },
    async run(input, ctx) {
        const url = parseUrl(input.url);
        ctx.progress('Requête sur le site', 0, 1);
        const { result, leftScope } = await fetchPage(url, ctx);
        ctx.progress('Analyse des en-têtes', 1, 1);
        const out = analyzeHeaders(result.headers, result.setCookies, new URL(result.url).protocol === 'https:');
        out.checks.unshift({ label: 'Réponse', status: result.status < 400 ? 'info' : 'warn', value: `${result.status} sur ${result.url}` });
        if (leftScope)
            out.checks.push({ label: 'Redirection', status: 'info', value: `vers ${leftScope}, hors périmètre : non suivie` });
        return out;
    },
};
// ------------------------------------------------------------------ Audit de sécurité web
export function analyzeHtml(body, isHttps) {
    const findings = [];
    if (isHttps) {
        const mixed = [...body.matchAll(/<(?:script|img|iframe|link|audio|video|source)\b[^>]*?(?:src|href)\s*=\s*["'](http:\/\/[^"']+)["']/gi)].map((m) => m[1] ?? '');
        if (mixed.length > 0)
            findings.push({ severity: 'medium', title: 'Contenu mixte', detail: `${plural(mixed.length, 'ressource chargée', 'ressources chargées')} en HTTP depuis une page HTTPS : elles peuvent être modifiées en chemin.`, evidence: mixed.slice(0, 3).join('\n'), recommendation: 'Charger toutes les ressources en HTTPS.' });
    }
    const insecureForm = /<form\b[^>]*action\s*=\s*["']http:\/\//i.test(body);
    const password = /<input\b[^>]*type\s*=\s*["']password["']/i.test(body);
    if (insecureForm)
        findings.push({ severity: 'high', title: 'Formulaire envoyé en HTTP', detail: 'Un formulaire de la page envoie ses données en clair.', recommendation: 'Faire pointer l’attribut action vers une adresse HTTPS.' });
    if (password && !isHttps)
        findings.push({ severity: 'high', title: 'Mot de passe saisi sur une page HTTP', detail: 'Le champ mot de passe est servi sans chiffrement.', recommendation: 'Servir la page de connexion en HTTPS uniquement.' });
    if (/<title>\s*Index of \//i.test(body))
        findings.push({ severity: 'medium', title: 'Listage de répertoire activé', detail: 'Le serveur affiche le contenu du dossier au lieu d’une page.', recommendation: 'Désactiver l’index automatique (autoindex off, Options -Indexes).' });
    return findings;
}
export const webModule = {
    info: {
        id: 'web',
        letter: 'ε',
        title: 'Audit de sécurité web',
        objective: 'Contrôler le comportement de l’application : passage forcé en HTTPS, contenu mixte, formulaires, méthodes HTTP, fichiers de contact sécurité.',
        perimeter: 'Huit requêtes au plus : la racine du site en HTTP, l’adresse donnée et trois redirections au plus dans ton périmètre, une requête OPTIONS, robots.txt et /.well-known/security.txt.',
        results: 'Les constats sur la page d’accueil et la configuration du serveur, avec leur gravité.',
        input: 'url',
        fields: [urlField],
    },
    resolve: (input) => {
        const url = parseUrl(input.url);
        return { label: url.origin, host: url.hostname };
    },
    async run(input, ctx) {
        const url = parseUrl(input.url);
        const findings = [];
        const checks = [];
        const total = 5;
        const httpsOrigin = `https://${url.host}`;
        ctx.progress('Redirection HTTP vers HTTPS', 0, total);
        try {
            const plain = await httpRequest(`http://${url.hostname}/`, { method: 'GET', timeoutMs: 6000 });
            const forced = plain.status >= 300 && plain.status < 400 && (plain.location ?? '').startsWith('https://');
            checks.push({ label: 'HTTP redirigé vers HTTPS', status: forced ? 'pass' : 'fail', value: forced ? `${plain.status} vers ${plain.location}` : `réponse ${plain.status} sans redirection HTTPS` });
            if (!forced)
                findings.push({ severity: 'medium', title: 'Le site répond en HTTP sans rediriger', detail: 'Un visiteur qui tape l’adresse sans « https:// » reste en clair.', recommendation: 'Rediriger tout le trafic du port 80 vers HTTPS (301).' });
        }
        catch {
            checks.push({ label: 'HTTP redirigé vers HTTPS', status: 'info', value: 'port 80 fermé ou injoignable' });
        }
        ctx.progress('Page d’accueil', 1, total);
        const { result: page, leftScope } = await fetchPage(url, ctx);
        const isHttps = new URL(page.url).protocol === 'https:';
        checks.push({ label: 'Page d’accueil', status: page.status < 400 ? 'info' : 'warn', value: `${page.status} sur ${page.url}` });
        if (leftScope)
            checks.push({ label: 'Redirection', status: 'info', value: `vers ${leftScope}, hors périmètre : non suivie` });
        const html = analyzeHtml(page.body, isHttps);
        findings.push(...html);
        checks.push({ label: 'Contenu de la page', status: html.length === 0 ? 'pass' : 'fail', value: html.length === 0 ? 'ni contenu mixte ni formulaire en clair' : html.map((f) => f.title).join(', ') });
        ctx.progress('Méthodes HTTP', 2, total);
        try {
            const options = await httpRequest(url.href, { method: 'OPTIONS', timeoutMs: 6000 });
            const allow = options.headers.allow ?? options.headers['access-control-allow-methods'] ?? '';
            const risky = allow.split(',').map((m) => m.trim().toUpperCase()).filter((m) => ['TRACE', 'PUT', 'DELETE', 'CONNECT'].includes(m));
            checks.push({ label: 'Méthodes annoncées', status: risky.length > 0 ? 'warn' : 'pass', value: allow || 'non annoncées' });
            if (risky.length > 0)
                findings.push({ severity: 'low', title: `Méthodes ${risky.join(', ')} annoncées`, detail: 'Le serveur annonce des méthodes rarement nécessaires sur un site public.', evidence: `Allow: ${allow}`, recommendation: 'Limiter les méthodes à GET, HEAD et POST si l’application n’en utilise pas d’autres.' });
        }
        catch {
            checks.push({ label: 'Méthodes annoncées', status: 'skip', value: 'pas de réponse à OPTIONS' });
        }
        ctx.progress('robots.txt', 3, total);
        try {
            const robots = await httpRequest(`${isHttps ? httpsOrigin : url.origin}/robots.txt`, { timeoutMs: 6000, maxBytes: 32 * 1024 });
            const disallow = robots.status === 200 ? [...robots.body.matchAll(/^\s*Disallow:\s*(\S+)/gim)].map((m) => m[1] ?? '') : [];
            checks.push({ label: 'robots.txt', status: 'info', value: robots.status === 200 ? `${plural(disallow.length, 'chemin déclaré', 'chemins déclarés')}` : `absent (${robots.status})` });
            const sensitive = disallow.filter((p) => /admin|backup|private|secret|config|\.git|intern/i.test(p));
            if (sensitive.length > 0)
                findings.push({ severity: 'info', title: 'robots.txt signale des chemins sensibles', detail: 'Ces chemins sont cachés aux moteurs de recherche, mais lisibles par tous dans robots.txt.', evidence: sensitive.slice(0, 6).join('\n'), recommendation: 'Vérifier que chacun exige une authentification.' });
        }
        catch {
            checks.push({ label: 'robots.txt', status: 'skip', value: 'injoignable' });
        }
        ctx.progress('security.txt', 4, total);
        try {
            const sec = await httpRequest(`${isHttps ? httpsOrigin : url.origin}/.well-known/security.txt`, { timeoutMs: 6000, maxBytes: 16 * 1024 });
            const present = sec.status === 200 && /^contact:/im.test(sec.body);
            // Une réponse 200 sans ligne Contact peut être un vrai fichier incomplet, ou la page d'accueil servie pour tout chemin.
            checks.push({ label: 'security.txt', status: present ? 'pass' : 'info', value: present ? 'présent, avec un contact' : sec.status === 200 ? 'réponse 200 sans ligne Contact' : `absent (${sec.status})` });
            if (!present)
                findings.push({ severity: 'info', title: sec.status === 200 ? 'Pas de ligne Contact dans security.txt' : 'Pas de fichier security.txt', detail: 'Un chercheur qui trouve une faille ne sait pas à qui la signaler.', recommendation: 'Publier /.well-known/security.txt avec une ligne Contact.' });
        }
        catch {
            checks.push({ label: 'security.txt', status: 'skip', value: 'injoignable' });
        }
        ctx.progress('Terminé', total, total);
        const real = findings.filter((f) => f.severity !== 'info').length;
        return { summary: `${resteACorrigerEnTete(real)} sur la page d’accueil et le serveur.`, findings, checks };
    },
};
export const PROBES = [
    { path: '/.git/HEAD', label: 'Dépôt Git', signature: /^ref: refs\//m, severity: 'critical', detail: 'Le dossier .git est servi : tout le code source et son historique sont téléchargeables.', recommendation: 'Interdire l’accès à /.git/ et retirer le dossier du serveur.' },
    { path: '/.env', label: 'Fichier .env', signature: /^[A-Z][A-Z0-9_]{2,}\s*=\s*\S/m, severity: 'critical', detail: 'Le fichier .env est lisible : il contient en général des mots de passe et des clés d’API.', recommendation: 'Bloquer l’accès aux fichiers cachés et changer tous les secrets exposés.' },
    { path: '/.svn/entries', label: 'Dépôt Subversion', signature: /^\d+\s*$|svn:/m, severity: 'high', detail: 'Les métadonnées Subversion sont servies.', recommendation: 'Interdire l’accès à /.svn/.' },
    { path: '/.htaccess', label: 'Fichier .htaccess', signature: /RewriteEngine|AuthType|Require |<Files/i, severity: 'medium', detail: 'La configuration Apache du dossier est lisible.', recommendation: 'Bloquer l’accès aux fichiers commençant par un point.' },
    { path: '/web.config', label: 'web.config', signature: /<configuration[\s>]/i, severity: 'high', detail: 'La configuration IIS est lisible, parfois avec des chaînes de connexion.', recommendation: 'Vérifier le filtrage des requêtes IIS.' },
    { path: '/phpinfo.php', label: 'phpinfo()', signature: /phpinfo\(\)|PHP Version \d/i, severity: 'high', detail: 'La page phpinfo détaille la configuration du serveur, ses chemins et ses variables d’environnement.', recommendation: 'Supprimer ce fichier.' },
    { path: '/server-status', label: 'Statut Apache', signature: /Apache Server Status/i, severity: 'medium', detail: 'La page de statut montre les requêtes en cours et les adresses des visiteurs.', recommendation: 'Restreindre mod_status à la machine locale.' },
    { path: '/actuator/env', label: 'Spring Actuator', signature: /"propertySources"|"activeProfiles"/, severity: 'high', detail: 'L’environnement de l’application Spring est exposé.', recommendation: 'Fermer ou authentifier les points d’accès Actuator.' },
    { path: '/config.php.bak', label: 'Sauvegarde de configuration', signature: /<\?php/, severity: 'high', detail: 'Une sauvegarde de fichier PHP est servie en texte : son code et ses secrets sont lisibles.', recommendation: 'Supprimer les sauvegardes du dossier public.' },
    { path: '/wp-config.php.bak', label: 'Sauvegarde WordPress', signature: /DB_PASSWORD|<\?php/, severity: 'critical', detail: 'La sauvegarde de wp-config.php expose les identifiants de la base de données.', recommendation: 'Supprimer le fichier et changer le mot de passe de la base.' },
    { path: '/.DS_Store', label: 'Fichier .DS_Store', signature: /Bud1/, severity: 'low', detail: 'Ce fichier macOS révèle les noms des fichiers du dossier.', recommendation: 'Le supprimer et l’exclure du déploiement.' },
    { path: '/composer.json', label: 'composer.json', signature: /"require"\s*:/, severity: 'low', detail: 'La liste des dépendances PHP et leurs versions sont publiques.', recommendation: 'Ne pas servir ce fichier.' },
    { path: '/package.json', label: 'package.json', signature: /"dependencies"\s*:|"name"\s*:/, severity: 'low', detail: 'La liste des dépendances JavaScript et leurs versions sont publiques.', recommendation: 'Ne pas servir ce fichier.' },
];
export const exposureModule = {
    info: {
        id: 'exposure',
        letter: 'ζ',
        title: 'Mauvaises configurations',
        objective: 'Repérer les fichiers qui ne devraient jamais être servis : dépôt Git, .env, sauvegardes, pages de diagnostic.',
        perimeter: `${PROBES.length} requêtes GET sur des chemins connus (${PROBES.slice(0, 4).map((p) => p.path).join(', ')}…). Chaque réponse est comparée à la signature du vrai fichier.`,
        results: 'La liste des chemins testés et, pour chaque fichier exposé, ce qu’il révèle et comment le fermer.',
        input: 'url',
        fields: [urlField],
    },
    resolve: (input) => {
        const url = parseUrl(input.url);
        return { label: url.origin, host: url.hostname };
    },
    async run(input, ctx) {
        const url = parseUrl(input.url);
        const findings = [];
        let done = 0;
        ctx.progress('Chemins sensibles', 0, PROBES.length);
        const results = await pool(PROBES, 4, async (probe) => {
            let status = 0;
            let exposed = false;
            try {
                const res = await httpRequest(url.origin + probe.path, { timeoutMs: 6000, maxBytes: 64 * 1024 });
                status = res.status;
                exposed = res.status === 200 && probe.signature.test(res.body);
            }
            catch {
                status = -1;
            }
            ctx.progress(probe.path, ++done, PROBES.length);
            return { probe, status, exposed };
        });
        const checks = results.map(({ probe, status, exposed }) => ({
            label: probe.path,
            status: exposed ? 'fail' : status === -1 ? 'skip' : 'pass',
            value: exposed ? `exposé (${probe.label})` : status === -1 ? 'pas de réponse' : status === 200 ? 'réponse 200 sans le contenu attendu' : `réponse ${status}`,
        }));
        for (const { probe, exposed } of results) {
            if (exposed)
                findings.push({ severity: probe.severity, title: `${probe.label} accessible`, detail: probe.detail, evidence: url.origin + probe.path, recommendation: probe.recommendation });
        }
        // Un chemin sans réponse ne prouve rien : il ne compte pas parmi les chemins « non exposés ».
        const muets = results.filter((r) => r.status === -1).length;
        const rien = muets === 0
            ? `Aucun des ${PROBES.length} fichiers sensibles testés n’est exposé.`
            : muets === PROBES.length
                ? `Aucun des ${PROBES.length} chemins testés n’a répondu.`
                : `Aucun fichier exposé parmi ${plural(PROBES.length - muets, 'chemin qui a répondu', 'chemins qui ont répondu')}, ${muets} sans réponse.`;
        return { summary: findings.length === 0 ? rien : `${plural(findings.length, 'fichier sensible exposé', 'fichiers sensibles exposés')} sur ${PROBES.length} testés.`, findings, checks };
    },
};
