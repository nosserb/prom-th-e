/**
 * Exécution réelle d'une commande PowerShell déjà validée par la politique.
 *
 * Le script complet (préambule, commande, épilogue) est transmis par l'entrée standard, encodé en
 * base64 : ni fichier temporaire, ni contournement de la politique d'exécution, ni citation à échapper.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createErrorTidier, createLineDecoder } from './decoder.js';
/** PATH de l'exécution : les dossiers de Windows d'abord, pour qu'un « whoami » soit bien celui de Windows. */
export function engineEnv(base) {
    const root = base.SystemRoot ?? base.windir ?? 'C:\\Windows';
    const current = base.PATH ?? base.Path ?? '';
    const head = [`${root}\\System32`, root, `${root}\\System32\\Wbem`, `${root}\\System32\\WindowsPowerShell\\v1.0`];
    const env = { ...base };
    delete env.Path;
    env.PATH = [...head, ...current.split(';').filter((p) => p && !head.some((h) => h.toLowerCase() === p.toLowerCase()))].join(';');
    return env;
}
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
/** Ligne unique envoyée sur l'entrée standard : décode le script puis l'exécute. */
const bootstrap = (script) => `& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64(script)}'))))\n`;
export function buildScript(request) {
    const imports = request.modules.filter((m) => /^[A-Za-z0-9._-]{1,80}$/.test(m)).map((m) => `Import-Module -Name '${m}' -ErrorAction SilentlyContinue`);
    return [
        `$ProgressPreference = 'SilentlyContinue'`,
        `$OutputEncoding = [Console]::OutputEncoding`,
        ...imports,
        ...(request.constrained ? [`$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'`] : []),
        request.command,
        // Le code de sortie est seulement noté ici. « exit » n'est appelé qu'après la fin du bloc (voir runLines) :
        // appelé dans le bloc, il couperait les tableaux que PowerShell met en forme à la fin du pipeline.
        `$__ok = $?; $__code = $LASTEXITCODE`,
        `$global:__prm_exit = 0`,
        `if (-not $__ok) { if ($__code) { $global:__prm_exit = $__code } else { $global:__prm_exit = 1 } }`,
    ].join('\n');
}
/** Lignes envoyées à PowerShell : le bloc, puis la sortie avec le code noté par le bloc. */
const runLines = (script) => `${bootstrap(script)}exit $global:__prm_exit\n`;
const POWERSHELL_ARGS = ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '-'];
function killTree(pid, env) {
    if (pid === undefined)
        return;
    if (process.platform === 'win32') {
        const root = env.SystemRoot ?? 'C:\\Windows';
        spawn(path.win32.join(root, 'System32', 'taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => undefined);
    }
    else {
        try {
            process.kill(pid, 'SIGKILL');
        }
        catch {
            /* déjà terminé */
        }
    }
}
export class PowerShellRunner {
    env;
    oemTable;
    executable;
    constructor(options) {
        this.env = options.env;
        this.oemTable = options.oemTable;
        this.executable = options.executable ?? 'powershell.exe';
    }
    run(request) {
        const queue = [];
        let wake = null;
        let finished = false;
        const push = (event) => {
            queue.push(event);
            wake?.();
            wake = null;
        };
        const started = Date.now();
        let cancelled = false;
        let timedOut = false;
        let truncated = false;
        let bytes = 0;
        const child = spawn(this.executable, POWERSHELL_ARGS, { cwd: request.cwd, env: this.env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
        const stop = () => killTree(child.pid, this.env);
        const timer = setTimeout(() => {
            timedOut = true;
            stop();
        }, request.timeoutMs);
        const tidy = createErrorTidier();
        const wire = (stream, source) => {
            const decoder = createLineDecoder(this.oemTable);
            let partial = null;
            const emit = (text) => {
                if (!text || truncated)
                    return;
                const shown = stream === 'stderr' ? tidy(text) : text;
                if (shown)
                    push({ type: 'out', stream, text: shown });
            };
            source.on('data', (chunk) => {
                bytes += chunk.length;
                if (bytes > request.maxBytes && !truncated) {
                    emit(decoder.push(chunk));
                    truncated = true;
                    stop();
                    return;
                }
                emit(decoder.push(chunk));
                // Une invite ou une barre de progression n'a pas de fin de ligne : on la montre après un court délai.
                if (partial)
                    clearTimeout(partial);
                partial = setTimeout(() => emit(decoder.flush()), 120);
            });
            source.on('end', () => {
                if (partial)
                    clearTimeout(partial);
                emit(decoder.flush());
            });
        };
        wire('stdout', child.stdout);
        wire('stderr', child.stderr);
        const end = (exitCode) => {
            if (finished)
                return;
            finished = true;
            clearTimeout(timer);
            push({ type: 'end', exitCode: cancelled || timedOut ? null : exitCode, durationMs: Date.now() - started, cancelled, timedOut, truncated });
        };
        child.on('error', (err) => {
            push({ type: 'out', stream: 'stderr', text: `PowerShell n’a pas pu démarrer : ${err.message}\n` });
            end(null);
        });
        child.on('close', (code) => end(code));
        child.stdin.on('error', () => undefined);
        child.stdin.end(runLines(buildScript(request)));
        const events = {
            [Symbol.asyncIterator]: () => ({
                next: async () => {
                    for (;;) {
                        const event = queue.shift();
                        if (event)
                            return { value: event, done: false };
                        if (finished)
                            return { value: undefined, done: true };
                        await new Promise((resolve) => {
                            wake = resolve;
                        });
                    }
                },
            }),
        };
        return {
            events,
            cancel: () => {
                if (finished)
                    return;
                cancelled = true;
                stop();
            },
        };
    }
}
/** Interroge PowerShell une fois au démarrage : version, page de codes, table de décodage OEM. */
export function probePowerShell(env, executable = 'powershell.exe', timeoutMs = 20_000) {
    const script = [
        `$t = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([Console]::OutputEncoding.GetString([byte[]](128..255))))`,
        `[Console]::Out.WriteLine('PRM|' + $PSVersionTable.PSVersion.ToString() + '|' + [Console]::OutputEncoding.CodePage + '|' + $t)`,
    ].join('\n');
    return new Promise((resolve) => {
        const fail = (error) => resolve({ available: false, version: null, codePage: null, oemTable: null, error });
        let out = '';
        const child = spawn(executable, POWERSHELL_ARGS, { env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
        const timer = setTimeout(() => {
            child.kill();
            fail('PowerShell ne répond pas.');
        }, timeoutMs);
        child.on('error', (err) => {
            clearTimeout(timer);
            fail(`PowerShell est introuvable (${err.message}).`);
        });
        child.stdout.on('data', (chunk) => {
            out += chunk.toString('latin1');
        });
        child.on('close', () => {
            clearTimeout(timer);
            const line = out.split(/\r?\n/).find((l) => l.startsWith('PRM|'));
            const [, version, codePage, table] = line?.split('|') ?? [];
            if (!version || !codePage || !table)
                return fail('Réponse inattendue de PowerShell.');
            const oemTable = Buffer.from(table, 'base64').toString('utf8');
            resolve({ available: true, version, codePage: Number(codePage), oemTable: oemTable.length === 128 ? oemTable : null, error: null });
        });
        child.stdin.on('error', () => undefined);
        child.stdin.end(bootstrap(script));
    });
}
