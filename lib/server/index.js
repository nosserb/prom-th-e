/** Point d'entrée : npm start (ou « node server/index.ts »). */
import { createApp } from './app.js';
import { VERSION, loadConfig } from './config.js';
import { writeRendezvous } from './lien.js';
const config = loadConfig();
const app = await createApp({ config });
app.server.on('error', (err) => {
    if (err.code === 'EADDRINUSE')
        console.error(`Le port ${config.port} est déjà pris. Ferme l'autre instance de Prométhée, ou change de port avec la variable PROMETHEE_PORT.`);
    else
        console.error(`Le serveur n'a pas pu démarrer : ${err.message}`);
    process.exit(1);
});
app.server.listen(config.port, config.host, () => {
    const url = config.dev ? 'http://127.0.0.1:5173' : `http://${config.host}:${config.port}`;
    console.log(`\n  Prométhée ${VERSION}`);
    console.log(`  Console   ${url}`);
    console.log(`  Écoute    ${config.host}:${config.port} (cette machine)`);
    console.log(`  Données   ${config.dataDir}`);
    console.log(`  Moteur    ${app.engine.available ? 'PowerShell prêt' : 'PowerShell indisponible'}`);
    // La TUI « prmt » lit ce fichier pour partager la liste blanche, le périmètre et le journal.
    const lien = writeRendezvous(config);
    console.log(`  TUI prmt  ${lien ? `reliée (${lien})` : 'non reliée : dossier Documents\\Promethee inaccessible'}`);
    // L'accès téléphone rouvre s'il était ouvert à l'arrêt. Il se ferme dans les Réglages, partie Téléphone.
    void app.phone.resume().then(() => {
        const phone = app.phone.state();
        const ligne = !phone.active ? 'fermé (Réglages, Téléphone, pour l’ouvrir)' : phone.urls.length > 0 ? `${phone.urls.join(', ')} (appareils appairés seulement)` : `ouvert, mais sans écoute : ${phone.error ?? '?'}`;
        console.log(`  Téléphone ${ligne}\n`);
    });
});
let closing = false;
const shutdown = () => {
    if (closing)
        return;
    closing = true;
    void app.close().then(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
