/**
 * Exécution réelle d'une commande PowerShell déjà validée par la politique.
 *
 * Le script complet (préambule, commande, épilogue) est transmis par l'entrée standard, encodé en
 * base64 : ni fichier temporaire, ni contournement de la politique d'exécution, ni citation à échapper.
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { createErrorTidier, createLineDecoder } from './decoder.ts'

export type RunnerEvent =
  | { type: 'out'; stream: 'stdout' | 'stderr'; text: string }
  | { type: 'end'; exitCode: number | null; durationMs: number; cancelled: boolean; timedOut: boolean; truncated: boolean }

export interface RunRequest {
  command: string
  cwd: string
  /** Modules à charger avant le passage en mode contraint. */
  modules: string[]
  constrained: boolean
  timeoutMs: number
  maxBytes: number
}

export interface RunHandle {
  events: AsyncIterable<RunnerEvent>
  cancel(): void
}

export interface Runner {
  run(request: RunRequest): RunHandle
}

export interface ProbeResult {
  available: boolean
  version: string | null
  codePage: number | null
  /** Les 128 caractères hauts de la page de codes OEM, dans l'ordre. */
  oemTable: string | null
  error: string | null
}

/** PATH de l'exécution : les dossiers de Windows d'abord, pour qu'un « whoami » soit bien celui de Windows. */
export function engineEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const root = base.SystemRoot ?? base.windir ?? 'C:\\Windows'
  const current = base.PATH ?? base.Path ?? ''
  const head = [`${root}\\System32`, root, `${root}\\System32\\Wbem`, `${root}\\System32\\WindowsPowerShell\\v1.0`]
  const env: NodeJS.ProcessEnv = { ...base }
  delete env.Path
  env.PATH = [...head, ...current.split(';').filter((p) => p && !head.some((h) => h.toLowerCase() === p.toLowerCase()))].join(';')
  return env
}

const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64')

/** Ligne unique envoyée sur l'entrée standard : décode le script puis l'exécute. */
const bootstrap = (script: string): string =>
  `& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64(script)}'))))\n`

export function buildScript(request: Pick<RunRequest, 'command' | 'modules' | 'constrained'>): string {
  const imports = request.modules.filter((m) => /^[A-Za-z0-9._-]{1,80}$/.test(m)).map((m) => `Import-Module -Name '${m}' -ErrorAction SilentlyContinue`)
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
  ].join('\n')
}

/** Lignes envoyées à PowerShell : le bloc, puis la sortie avec le code noté par le bloc. */
const runLines = (script: string): string => `${bootstrap(script)}exit $global:__prm_exit\n`

const POWERSHELL_ARGS = ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '-']

function killTree(pid: number | undefined, env: NodeJS.ProcessEnv): void {
  if (pid === undefined) return
  if (process.platform === 'win32') {
    const root = env.SystemRoot ?? 'C:\\Windows'
    spawn(path.win32.join(root, 'System32', 'taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => undefined)
  } else {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      /* déjà terminé */
    }
  }
}

export class PowerShellRunner implements Runner {
  private readonly env: NodeJS.ProcessEnv
  private readonly oemTable: string | null
  private readonly executable: string

  constructor(options: { env: NodeJS.ProcessEnv; oemTable: string | null; executable?: string }) {
    this.env = options.env
    this.oemTable = options.oemTable
    this.executable = options.executable ?? 'powershell.exe'
  }

  run(request: RunRequest): RunHandle {
    const queue: RunnerEvent[] = []
    let wake: (() => void) | null = null
    let finished = false
    const push = (event: RunnerEvent): void => {
      queue.push(event)
      wake?.()
      wake = null
    }

    const started = Date.now()
    let cancelled = false
    let timedOut = false
    let truncated = false
    let bytes = 0

    const child = spawn(this.executable, POWERSHELL_ARGS, { cwd: request.cwd, env: this.env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const stop = (): void => killTree(child.pid, this.env)
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, request.timeoutMs)

    const tidy = createErrorTidier()
    const wire = (stream: 'stdout' | 'stderr', source: NodeJS.ReadableStream): void => {
      const decoder = createLineDecoder(this.oemTable)
      let partial: NodeJS.Timeout | null = null
      const emit = (text: string): void => {
        if (!text || truncated) return
        const shown = stream === 'stderr' ? tidy(text) : text
        if (shown) push({ type: 'out', stream, text: shown })
      }
      source.on('data', (chunk: Buffer) => {
        bytes += chunk.length
        if (bytes > request.maxBytes && !truncated) {
          emit(decoder.push(chunk))
          truncated = true
          stop()
          return
        }
        emit(decoder.push(chunk))
        // Une invite ou une barre de progression n'a pas de fin de ligne : on la montre après un court délai.
        if (partial) clearTimeout(partial)
        partial = setTimeout(() => emit(decoder.flush()), 120)
      })
      source.on('end', () => {
        if (partial) clearTimeout(partial)
        emit(decoder.flush())
      })
    }
    wire('stdout', child.stdout)
    wire('stderr', child.stderr)

    const end = (exitCode: number | null): void => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      push({ type: 'end', exitCode: cancelled || timedOut ? null : exitCode, durationMs: Date.now() - started, cancelled, timedOut, truncated })
    }
    child.on('error', (err) => {
      push({ type: 'out', stream: 'stderr', text: `PowerShell n’a pas pu démarrer : ${err.message}\n` })
      end(null)
    })
    child.on('close', (code) => end(code))
    child.stdin.on('error', () => undefined)
    child.stdin.end(runLines(buildScript(request)))

    const events: AsyncIterable<RunnerEvent> = {
      [Symbol.asyncIterator]: () => ({
        next: async (): Promise<IteratorResult<RunnerEvent>> => {
          for (;;) {
            const event = queue.shift()
            if (event) return { value: event, done: false }
            if (finished) return { value: undefined, done: true }
            await new Promise<void>((resolve) => {
              wake = resolve
            })
          }
        },
      }),
    }
    return {
      events,
      cancel: () => {
        if (finished) return
        cancelled = true
        stop()
      },
    }
  }
}

/** Interroge PowerShell une fois au démarrage : version, page de codes, table de décodage OEM. */
export function probePowerShell(env: NodeJS.ProcessEnv, executable = 'powershell.exe', timeoutMs = 20_000): Promise<ProbeResult> {
  const script = [
    `$t = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([Console]::OutputEncoding.GetString([byte[]](128..255))))`,
    `[Console]::Out.WriteLine('PRM|' + $PSVersionTable.PSVersion.ToString() + '|' + [Console]::OutputEncoding.CodePage + '|' + $t)`,
  ].join('\n')
  return new Promise((resolve) => {
    const fail = (error: string): void => resolve({ available: false, version: null, codePage: null, oemTable: null, error })
    let out = ''
    const child = spawn(executable, POWERSHELL_ARGS, { env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    const timer = setTimeout(() => {
      child.kill()
      fail('PowerShell ne répond pas.')
    }, timeoutMs)
    child.on('error', (err) => {
      clearTimeout(timer)
      fail(`PowerShell est introuvable (${err.message}).`)
    })
    child.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString('latin1')
    })
    child.on('close', () => {
      clearTimeout(timer)
      const line = out.split(/\r?\n/).find((l) => l.startsWith('PRM|'))
      const [, version, codePage, table] = line?.split('|') ?? []
      if (!version || !codePage || !table) return fail('Réponse inattendue de PowerShell.')
      const oemTable = Buffer.from(table, 'base64').toString('utf8')
      resolve({ available: true, version, codePage: Number(codePage), oemTable: oemTable.length === 128 ? oemTable : null, error: null })
    })
    child.stdin.on('error', () => undefined)
    child.stdin.end(bootstrap(script))
  })
}
