/**
 * Pont entre la TUI « prmt » (Python) et le moteur de politique de la console.
 *
 * La TUI lance ce programme et lui parle en JSON, une demande par ligne sur l'entrée standard,
 * une réponse par ligne sur la sortie standard. Les deux interfaces partagent ainsi la même
 * liste blanche, le même périmètre et les mêmes réglages, sans que le serveur web ait besoin de tourner.
 *
 *   {"id":1,"op":"verdict","command":"Get-Date","cwd":"C:\\Users\\moi","mode":"stricte"}
 *   {"id":1,"ok":true,"result":{"level":"read","outcome":"read","reasons":[],…}}
 *
 * Opérations : verdict, politique, autoriser, retirer, cible-ajouter, cible-retirer.
 * Ce programme n'exécute jamais la commande : il l'analyse et rend un verdict.
 */
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { VERSION, defaultSettings, loadConfig } from '../config.js';
import { PowerShellAnalyzer } from '../engine/analyzer.js';
import { engineEnv } from '../engine/runner.js';
import { describeError } from '../errors.js';
import { Journal } from '../journal.js';
import { ScopeStore, SettingsStore } from '../stores.js';
import { Bridge, BridgeError } from './bridge.js';
const config = loadConfig();
const analyzer = new PowerShellAnalyzer({ env: engineEnv(process.env), cwd: os.tmpdir() });
const bridge = new Bridge({
    analyzer,
    settings: new SettingsStore(path.join(config.dataDir, 'reglages.json'), defaultSettings(config)),
    scope: new ScopeStore(path.join(config.dataDir, 'perimetre.json')),
    journal: new Journal(path.join(config.dataDir, 'journal.jsonl')),
    home: config.home,
    systemRoot: config.systemRoot,
    dataDir: config.dataDir,
});
const send = (message) => void process.stdout.write(`${JSON.stringify(message)}\n`);
send({ ready: true, version: VERSION, dataDir: config.dataDir });
const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on('line', (line) => {
    if (!line.trim())
        return;
    let req;
    try {
        req = JSON.parse(line);
    }
    catch {
        send({ id: null, ok: false, error: { code: 'bad_json', message: 'Demande illisible.' } });
        return;
    }
    const id = typeof req.id === 'string' || typeof req.id === 'number' ? req.id : null;
    bridge.handle(req).then((result) => send({ id, ok: true, result }), (err) => {
        if (err instanceof BridgeError)
            send({ id, ok: false, error: { code: err.code, message: err.message } });
        else {
            const described = describeError(err);
            send({ id, ok: false, error: { code: described.code, message: described.code === 'internal' && err instanceof Error ? err.message : described.message } });
        }
    });
});
lines.on('close', () => {
    analyzer.dispose();
    process.exit(0);
});
