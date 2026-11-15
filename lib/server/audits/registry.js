/** Registre des modules d'audit : contrôle du périmètre, exécution, historique, rapport. */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { SEVERITIES } from '../../shared/types.js';
import { describeError, forbidden, notFound } from '../errors.js';
import { hostInScope, isLoopback } from '../engine/paths.js';
import { readJson, writeJson } from '../stores.js';
import { configModule, filesModule } from './modules/local.js';
import { portsModule, surfaceModule, tlsModule } from './modules/network.js';
import { exposureModule, headersModule, webModule } from './modules/web.js';
import { parseHost } from './types.js';
export const MODULES = [surfaceModule, portsModule, headersModule, tlsModule, webModule, exposureModule, configModule, filesModule];
const SEVERITY_LABELS = { critical: 'Critique', high: 'Élevée', medium: 'Moyenne', low: 'Faible', info: 'Information' };
export function countBySeverity(findings) {
    const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
    for (const f of findings)
        counts[f.severity]++;
    return counts;
}
const summarize = (run) => ({ id: run.id, module: run.module, target: run.target, startedAt: run.startedAt, durationMs: run.durationMs, status: run.status, counts: countBySeverity(run.findings) });
export class Audits {
    runs = new Map();
    deps;
    constructor(deps) {
        this.deps = deps;
        if (!deps.dir)
            return;
        fs.mkdirSync(deps.dir, { recursive: true });
        for (const name of fs.readdirSync(deps.dir)) {
            if (!/^[a-f0-9]{16}\.json$/.test(name))
                continue;
            const run = readJson(path.join(deps.dir, name), null);
            if (run && typeof run.id === 'string' && Array.isArray(run.findings))
                this.runs.set(run.id, run);
        }
    }
    modules() {
        return MODULES.map((m) => m.info);
    }
    /** Lance un module. Le périmètre est vérifié avant le premier paquet. */
    async *run(moduleId, input) {
        const mod = MODULES.find((m) => m.info.id === moduleId);
        if (!mod)
            throw notFound('Module d’audit inconnu.');
        const { label, host } = mod.resolve(input);
        const targets = this.deps.targets();
        if (host !== null && !hostInScope(host, targets)) {
            this.deps.journal.add({ kind: 'refusal', outcome: 'refused', title: `Audit « ${mod.info.title} » refusé : ${host} hors périmètre`, data: { module: moduleId, host } });
            throw forbidden(`« ${host} » n’est pas dans ton périmètre autorisé. Déclare cette cible dans Audits › Périmètre si elle t’appartient ou si tu as une autorisation écrite.`, 'target_out_of_scope');
        }
        const queue = [];
        let wake = null;
        let finished = false;
        const push = (event) => {
            queue.push(event);
            wake?.();
            wake = null;
        };
        const started = Date.now();
        const base = { id: randomBytes(8).toString('hex'), module: moduleId, target: label, startedAt: new Date(started).toISOString() };
        const work = (async () => {
            let run;
            try {
                const out = await mod.run(input, {
                    progress: (text, done, total) => push({ type: 'progress', label: text, done, total }),
                    engine: this.deps.engine,
                    roots: this.deps.settings().engine.roots,
                    home: this.deps.home,
                    now: new Date(),
                    inScope: (h) => hostInScope(h, targets),
                });
                run = { ...base, durationMs: Date.now() - started, status: 'done', summary: out.summary, checks: out.checks, findings: out.findings.map((f) => ({ ...f, id: randomBytes(6).toString('hex') })) };
            }
            catch (err) {
                const { message } = describeError(err);
                run = { ...base, durationMs: Date.now() - started, status: 'error', error: message, summary: 'Le module n’a pas pu aller au bout.', checks: [], findings: [] };
            }
            this.runs.set(run.id, run);
            if (this.deps.dir)
                writeJson(path.join(this.deps.dir, `${run.id}.json`), run);
            const counts = countBySeverity(run.findings);
            this.deps.journal.add({
                kind: 'audit',
                outcome: run.status === 'done' ? 'ok' : 'error',
                title: `${mod.info.title} · ${label}`,
                detail: run.status === 'done' ? run.summary : run.error,
                data: { audit: run.id, module: moduleId, target: label, durationMs: run.durationMs, counts },
            });
            push({ type: 'result', run });
        })().finally(() => {
            finished = true;
            wake?.();
        });
        for (;;) {
            const event = queue.shift();
            if (event) {
                yield event;
                continue;
            }
            if (finished)
                break;
            await new Promise((resolve) => {
                wake = resolve;
            });
        }
        await work;
    }
    get(id) {
        const run = this.runs.get(id);
        if (!run)
            throw notFound('Audit introuvable.');
        return run;
    }
    remove(id) {
        this.get(id);
        this.runs.delete(id);
        if (this.deps.dir)
            fs.rmSync(path.join(this.deps.dir, `${id}.json`), { force: true });
    }
    history(filter = {}) {
        return [...this.runs.values()]
            .filter((r) => !filter.module || r.module === filter.module)
            .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
            .map(summarize);
    }
    /** Dernier audit réussi de chaque couple module + cible : c'est l'état actuel connu. */
    latest() {
        const byKey = new Map();
        for (const run of this.runs.values()) {
            if (run.status !== 'done')
                continue;
            const key = `${run.module}|${run.target}`;
            const known = byKey.get(key);
            if (!known || known.startedAt < run.startedAt)
                byKey.set(key, run);
        }
        return [...byKey.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    }
    report(id) {
        const run = this.get(id);
        const mod = MODULES.find((m) => m.info.id === run.module);
        const date = new Date(run.startedAt).toLocaleString('fr-FR');
        const lines = [
            `# ${mod?.info.title ?? run.module} · ${run.target}`,
            '',
            `- Date : ${date}`,
            `- Durée : ${(run.durationMs / 1000).toFixed(1)} s`,
            `- Module : ${mod?.info.title ?? run.module}`,
            `- Périmètre du test : ${mod?.info.perimeter ?? ''}`,
            '',
            `## Résumé`,
            '',
            run.status === 'done' ? run.summary : `Échec : ${run.error ?? 'erreur inconnue'}`,
            '',
        ];
        const counts = countBySeverity(run.findings);
        if (run.findings.length > 0) {
            lines.push('## Constats', '', '| Gravité | Nombre |', '|---|---|');
            for (const s of SEVERITIES)
                if (counts[s] > 0)
                    lines.push(`| ${SEVERITY_LABELS[s]} | ${counts[s]} |`);
            lines.push('');
            for (const s of SEVERITIES) {
                for (const f of run.findings.filter((x) => x.severity === s)) {
                    lines.push(`### [${SEVERITY_LABELS[s]}] ${f.title}`, '', f.detail, '');
                    if (f.evidence)
                        lines.push('```', f.evidence, '```', '');
                    if (f.recommendation)
                        lines.push(`**Correction :** ${f.recommendation}`, '');
                }
            }
        }
        if (run.checks.length > 0) {
            const status = { pass: 'conforme', fail: 'à corriger', warn: 'à surveiller', info: 'information', skip: 'non vérifié' };
            lines.push('## Vérifications', '', '| Vérification | État | Valeur |', '|---|---|---|');
            for (const c of run.checks)
                lines.push(`| ${c.label.replace(/\|/g, '\\|')} | ${status[c.status]} | ${c.value.replace(/\|/g, '\\|').replace(/\n/g, ' ')} |`);
            lines.push('');
        }
        lines.push('---', `Rapport produit par Prométhée, ${ouLeTestAPorte(run.target, mod)}.`);
        return lines.join('\n');
    }
}
/**
 * Où le test a porté, pour la dernière ligne du rapport exporté. « Une cible déclarée » est faux pour la machine elle-même
 * (127.0.0.1 n'est jamais déclarée) et pour les modules sans cible réseau (relecture D, groupe des « Haute »).
 */
export function ouLeTestAPorte(target, mod) {
    if (mod?.info.input === 'path')
        return 'sur des fichiers des dossiers autorisés de cette machine';
    if (mod?.info.input === 'none')
        return 'sur cette machine';
    let hote = null;
    try {
        hote = parseHost(target).host;
    }
    catch {
        hote = null;
    }
    return hote !== null && isLoopback(hote) ? 'sur cette machine' : 'sur une cible déclarée dans le périmètre autorisé';
}
