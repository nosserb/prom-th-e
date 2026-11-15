/**
 * Installe et démarre SearXNG, le moteur de recherche web de Prométhée, dans Docker.
 *
 * Usage :
 *   npm run searxng            installe au premier lancement, sinon redémarre le conteneur
 *   npm run searxng -- arreter arrête le conteneur (la recherche web répond alors « injoignable »)
 *
 * Ce que fait le script, et rien d'autre :
 *  - copie searxng/settings.yml dans Documents\Promethee\searxng\ s'il n'y est pas encore (tes modifications y restent) ;
 *  - tire un secret au hasard une seule fois, gardé dans ce même dossier (fichier « secret ») ;
 *  - lance l'image officielle searxng/searxng, publiée sur 127.0.0.1:8888 seulement, redémarrée avec Docker ;
 *  - attend que /healthz réponde, puis vérifie que la sortie JSON est active.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PACKAGE_ROOT, loadConfig } from '../server/config.js';
const NOM = 'promethee-searxng';
const IMAGE = 'searxng/searxng:latest';
const ADRESSE = 'http://127.0.0.1:8888';
function docker(args) {
    const r = spawnSync('docker', args, { encoding: 'utf8' });
    return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() };
}
function stop(message) {
    console.error(message);
    process.exit(1);
}
const config = loadConfig();
const dossier = path.join(config.tuiDir, 'searxng');
if (process.argv[2] === 'arreter') {
    const r = docker(['stop', NOM]);
    console.log(r.ok ? 'SearXNG arrêté. La recherche web de Prométhée répondra « injoignable » jusqu’au prochain « npm run searxng ».' : r.out);
    process.exit(r.ok ? 0 : 1);
}
const moteur = docker(['info', '--format', '{{.ServerVersion}}']);
if (!moteur.ok)
    stop('Docker ne répond pas. Lance Docker Desktop, attends qu’il soit prêt, puis relance « npm run searxng ».');
fs.mkdirSync(dossier, { recursive: true });
const reglages = path.join(dossier, 'settings.yml');
if (!fs.existsSync(reglages)) {
    fs.copyFileSync(path.join(PACKAGE_ROOT, 'searxng', 'settings.yml'), reglages);
    console.log(`Réglages copiés : ${reglages}`);
}
else
    console.log(`Réglages gardés : ${reglages}`);
const fichierSecret = path.join(dossier, 'secret');
if (!fs.existsSync(fichierSecret))
    fs.writeFileSync(fichierSecret, randomBytes(32).toString('hex'), { mode: 0o600 });
const secret = fs.readFileSync(fichierSecret, 'utf8').trim();
const existe = docker(['container', 'inspect', '--format', '{{.State.Running}}', NOM]);
if (existe.ok) {
    if (existe.out !== 'true') {
        const r = docker(['start', NOM]);
        if (!r.ok)
            stop(r.out);
    }
    console.log('Conteneur déjà installé, démarré.');
}
else {
    const r = docker([
        'run', '--detach', '--name', NOM, '--restart', 'unless-stopped',
        '--publish', '127.0.0.1:8888:8080',
        '--volume', `${dossier}:/etc/searxng`,
        '--env', `SEARXNG_SECRET=${secret}`,
        '--env', `SEARXNG_BASE_URL=${ADRESSE}/`,
        IMAGE,
    ]);
    if (!r.ok)
        stop(r.out);
    console.log('Conteneur installé et démarré.');
}
let pret = false;
for (let i = 0; i < 40 && !pret; i++) {
    try {
        pret = (await fetch(`${ADRESSE}/healthz`, { signal: AbortSignal.timeout(2000) })).ok;
    }
    catch {
        // pas encore prêt
    }
    if (!pret)
        await new Promise((r) => setTimeout(r, 1000));
}
if (!pret)
    stop(`SearXNG ne répond pas sur ${ADRESSE}/healthz après 40 s. Journal : docker logs ${NOM}`);
const essai = await fetch(`${ADRESSE}/search?q=searxng&format=json`, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
if (!essai || !essai.ok)
    stop(`SearXNG répond, mais pas en JSON (${essai?.status ?? 'aucune réponse'}). Vérifie « formats » dans ${reglages}.`);
const corps = (await essai.json());
console.log(`SearXNG prêt sur ${ADRESSE} : ${corps.results?.length ?? 0} résultats pour l’essai.`);
