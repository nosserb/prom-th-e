/**
 * Relie la TUI « prmt » à la console sans démarrer le serveur : écrit le fichier de rendez-vous
 * (Documents\Promethee\plateforme.json) que la TUI lit pour trouver le pont de politique.
 * Le serveur l'écrit aussi à chaque démarrage. Usage : npm run lier
 */
import { loadConfig } from '../server/config.js';
import { writeRendezvous } from '../server/lien.js';
const config = loadConfig();
const file = writeRendezvous(config);
if (!file) {
    console.error(`Impossible d'écrire dans ${config.tuiDir}.`);
    process.exit(1);
}
console.log(`TUI reliée : ${file}`);
console.log(`Données communes : ${config.dataDir}`);
