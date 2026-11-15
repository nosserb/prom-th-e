/** Conversations du cerveau : un fichier JSON par conversation. */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { notFound } from '../errors.js';
import { readJson, writeJson } from '../stores.js';
const ID = /^[a-f0-9]{16}$/;
export class ConversationStore {
    dir;
    memory = new Map();
    /** dir null : conversations en mémoire seulement (tests). */
    constructor(dir) {
        this.dir = dir;
        if (dir)
            fs.mkdirSync(dir, { recursive: true });
    }
    create(model) {
        const now = new Date().toISOString();
        const conversation = { id: randomBytes(8).toString('hex'), title: 'Nouvelle conversation', model, createdAt: now, updatedAt: now, messages: [] };
        this.save(conversation);
        return conversation;
    }
    get(id) {
        if (!ID.test(id))
            throw notFound('Conversation introuvable.');
        const cached = this.memory.get(id);
        if (cached)
            return cached;
        const loaded = this.dir ? readJson(path.join(this.dir, `${id}.json`), null) : null;
        if (!loaded || !Array.isArray(loaded.messages))
            throw notFound('Conversation introuvable.');
        this.memory.set(id, loaded);
        return loaded;
    }
    save(conversation) {
        conversation.updatedAt = new Date().toISOString();
        this.memory.set(conversation.id, conversation);
        if (this.dir)
            writeJson(path.join(this.dir, `${conversation.id}.json`), conversation);
    }
    remove(id) {
        this.get(id);
        this.memory.delete(id);
        if (this.dir)
            fs.rmSync(path.join(this.dir, `${id}.json`), { force: true });
    }
    list() {
        if (this.dir) {
            for (const name of fs.readdirSync(this.dir)) {
                const id = name.replace(/\.json$/, '');
                if (!name.endsWith('.json') || !ID.test(id) || this.memory.has(id))
                    continue;
                const loaded = readJson(path.join(this.dir, name), null);
                if (loaded && Array.isArray(loaded.messages))
                    this.memory.set(id, loaded);
            }
        }
        return [...this.memory.values()]
            .map((c) => ({ id: c.id, title: c.title, model: c.model, updatedAt: c.updatedAt, count: c.messages.length }))
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
}
/** Sessions enregistrées par la TUI « prmt » (lecture seule). */
export function listTuiSessions(tuiDir, limit = 12) {
    const dir = path.join(tuiDir, 'sessions');
    let names;
    try {
        names = fs.readdirSync(dir).filter((n) => n.endsWith('.json'));
    }
    catch {
        return [];
    }
    const sessions = [];
    for (const name of names.sort().reverse().slice(0, limit * 2)) {
        const raw = readJson(path.join(dir, name), null);
        if (!raw || typeof raw.id !== 'string')
            continue;
        const s = (v) => (typeof v === 'string' ? v : '');
        sessions.push({ id: raw.id, title: s(raw.title) || raw.id, model: s(raw.model), cwd: s(raw.cwd), updated: s(raw.updated) || s(raw.created), summary: s(raw.summary) });
    }
    return sessions.sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, limit);
}
