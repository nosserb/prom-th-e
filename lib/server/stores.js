/** Données persistantes : réglages, périmètre autorisé. Fichiers JSON écrits de façon atomique. */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { badRequest, notFound } from './errors.js';
import { isLoopback } from './engine/paths.js';
export function readJson(file, fallback) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
    catch {
        return fallback;
    }
}
/** Écrit dans un fichier voisin puis renomme : un arrêt brutal ne laisse pas de fichier à moitié écrit. */
export function writeJson(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
    fs.renameSync(tmp, file);
}
/** Date de modification d'un fichier, ou 0 s'il n'existe pas. */
const stamp = (file) => (file ? (fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0) : 0);
export class SettingsStore {
    current;
    file;
    defaults;
    seen = 0;
    constructor(file, defaults) {
        this.file = file;
        this.defaults = defaults;
        this.current = this.read();
    }
    read() {
        const saved = this.file ? readJson(this.file, {}) : {};
        this.seen = stamp(this.file);
        return {
            model: saved.model ?? this.defaults.model,
            engine: { ...this.defaults.engine, ...saved.engine },
            allowlist: { ...this.defaults.allowlist, ...saved.allowlist },
            policy: saved.policy ?? this.defaults.policy,
            ollama: { ...this.defaults.ollama, ...saved.ollama },
            search: { ...this.defaults.search, ...saved.search },
            fullCyber: saved.fullCyber ?? this.defaults.fullCyber,
            autoRun: saved.autoRun ?? this.defaults.autoRun,
        };
    }
    /** La console et la TUI partagent ce fichier : il est relu dès que l'autre l'a modifié. */
    get() {
        if (this.file && stamp(this.file) !== this.seen)
            this.current = this.read();
        return this.current;
    }
    patch(patch) {
        const base = this.get();
        const next = {
            model: patch.model === undefined ? base.model : patch.model,
            engine: { ...base.engine, ...patch.engine },
            allowlist: { ...base.allowlist, ...patch.allowlist },
            policy: patch.policy ?? base.policy,
            ollama: { ...base.ollama, ...patch.ollama },
            search: { ...base.search, ...patch.search },
            fullCyber: patch.fullCyber ?? base.fullCyber,
            autoRun: patch.autoRun ?? base.autoRun,
        };
        if (patch.engine?.roots) {
            next.engine.roots = patch.engine.roots.map((root) => {
                const resolved = path.win32.resolve(root);
                if (!path.win32.isAbsolute(root) || /^[\\/]{2}/.test(root))
                    throw badRequest(`« ${root} » doit être un chemin local absolu.`);
                if (path.win32.parse(resolved).root === resolved)
                    throw badRequest('Un lecteur entier ne peut pas être autorisé en écriture.');
                let stat;
                try {
                    stat = fs.statSync(resolved);
                }
                catch {
                    throw badRequest(`Le dossier « ${resolved} » n’existe pas.`);
                }
                if (!stat.isDirectory())
                    throw badRequest(`« ${resolved} » n’est pas un dossier.`);
                return resolved;
            });
        }
        this.current = next;
        if (this.file) {
            writeJson(this.file, next);
            this.seen = stamp(this.file);
        }
        return next;
    }
}
export class ScopeStore {
    targets = [];
    file;
    seen = 0;
    constructor(file) {
        this.file = file;
        this.reload();
    }
    reload() {
        this.targets = this.file ? readJson(this.file, []) : this.targets;
        this.seen = stamp(this.file);
    }
    list() {
        if (this.file && stamp(this.file) !== this.seen)
            this.reload();
        return this.targets;
    }
    add(input) {
        this.list();
        if (isLoopback(input.host))
            throw badRequest('La machine locale est toujours autorisée, inutile de la déclarer.');
        if (this.targets.some((t) => t.host === input.host))
            throw badRequest(`« ${input.host} » est déjà dans le périmètre.`);
        if (this.targets.length >= 100)
            throw badRequest('Le périmètre est limité à 100 cibles.');
        const target = {
            id: randomBytes(6).toString('hex'),
            host: input.host,
            note: input.note,
            includeSubdomains: input.includeSubdomains,
            attestedAt: new Date().toISOString(),
        };
        this.targets = [...this.targets, target];
        this.save();
        return target;
    }
    remove(id) {
        const target = this.list().find((t) => t.id === id);
        if (!target)
            throw notFound('Cible introuvable dans le périmètre.');
        this.targets = this.targets.filter((t) => t.id !== id);
        this.save();
        return target;
    }
    save() {
        if (!this.file)
            return;
        writeJson(this.file, this.targets);
        this.seen = stamp(this.file);
    }
}
