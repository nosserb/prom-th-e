/** Sert l'interface construite (dossier dist). Aucun fichier en dehors de ce dossier n'est accessible. */
import fs from 'node:fs';
import path from 'node:path';
const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.json': 'application/json; charset=utf-8',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.txt': 'text/plain; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
};
export const SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};
const NOT_BUILT = `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Prométhée</title>
<body><h1>L’interface n’est pas encore construite</h1>
<p>Le serveur local tourne, mais le dossier <code>dist</code> est absent. Lance <code>npm run build</code> puis recharge cette page,
ou utilise <code>npm run dev</code> pendant le développement.</p></body></html>`;
export function serveStatic(res, distDir, pathname, method) {
    if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Méthode non autorisée.');
        return;
    }
    let relative;
    try {
        relative = decodeURIComponent(pathname);
    }
    catch {
        relative = '/';
    }
    const root = path.resolve(distDir);
    let file = path.resolve(root, `.${relative}`);
    const inside = file === root || file.startsWith(root + path.sep);
    if (!inside || relative.includes('\0'))
        file = path.join(root, 'index.html');
    let stat = fs.statSync(file, { throwIfNoEntry: false });
    if (!stat || stat.isDirectory()) {
        // Fichier demandé avec une extension mais absent : vraie 404. Sinon, on sert l'application.
        if (path.extname(relative) && relative !== '/index.html') {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Introuvable.');
            return;
        }
        file = path.join(root, 'index.html');
        stat = fs.statSync(file, { throwIfNoEntry: false });
    }
    if (!stat) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
        res.end(NOT_BUILT);
        return;
    }
    const ext = path.extname(file).toLowerCase();
    const hashed = /[\\/]assets[\\/]/.test(file);
    res.writeHead(200, {
        'Content-Type': TYPES[ext] ?? 'application/octet-stream',
        'Content-Length': stat.size,
        'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
        ...SECURITY_HEADERS,
    });
    if (method === 'HEAD') {
        res.end();
        return;
    }
    fs.createReadStream(file).pipe(res);
}
