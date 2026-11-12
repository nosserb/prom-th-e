/**
 * Tests avec le vrai PowerShell de la machine (Windows uniquement) : analyse, exécution,
 * mode contraint, annulation, délai. Ce sont eux qui prouvent que le moteur exécute réellement.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PowerShellAnalyzer } from '../../server/engine/analyzer.ts'
import { Engine } from '../../server/engine/engine.ts'
import { evaluate } from '../../server/engine/policy.ts'
import { PowerShellRunner, engineEnv, probePowerShell, type ProbeResult, type RunnerEvent } from '../../server/engine/runner.ts'
import { Journal } from '../../server/journal.ts'
import { defaultSettings, loadConfig } from '../../server/config.ts'
import type { ExecEvent, Settings } from '../../shared/types.ts'
import { CASES } from './cases.ts'
import { context } from './helpers.ts'

const windows = process.platform === 'win32'

describe.skipIf(!windows)('moteur réel (PowerShell)', () => {
  const env = engineEnv(process.env)
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'promethee-moteur-'))
  const analyzer = new PowerShellAnalyzer({ env, cwd: os.tmpdir() })
  let probe: ProbeResult
  let runner: PowerShellRunner
  let engine: Engine
  let settings: Settings
  const journal = new Journal(null)

  beforeAll(async () => {
    probe = await probePowerShell(env)
    runner = new PowerShellRunner({ env, oemTable: probe.oemTable })
    const config = loadConfig(process.env, { home, dataDir: home })
    settings = defaultSettings(config)
    engine = new Engine({ analyzer, runner, journal, settings: () => settings, targets: () => [], probe, home, systemRoot: config.systemRoot })
  }, 60_000)
  afterAll(() => {
    analyzer.dispose()
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  })

  type Events = AsyncIterable<RunnerEvent | ExecEvent>
  const collect = async (source: Events | { events: Events }): Promise<{ out: string; err: string; end: Extract<RunnerEvent, { type: 'end' }> | null }> => {
    let out = ''
    let err = ''
    let end: Extract<RunnerEvent, { type: 'end' }> | null = null
    for await (const e of 'events' in source ? source.events : source) {
      if (e.type === 'out') e.stream === 'stdout' ? (out += e.text) : (err += e.text)
      else if (e.type === 'end') end = e
    }
    return { out, err, end }
  }
  const run = (command: string, over: Partial<{ constrained: boolean; timeoutMs: number; modules: string[] }> = {}) =>
    runner.run({ command, cwd: home, modules: over.modules ?? [], constrained: over.constrained ?? true, timeoutMs: over.timeoutMs ?? 30_000, maxBytes: 1024 * 1024 })

  it('la sonde lit la version, la page de codes et la table de décodage', () => {
    expect(probe.available).toBe(true)
    expect(probe.version).toMatch(/^\d+\.\d+/)
    expect(probe.codePage).toBeGreaterThan(0)
  })

  it('l’analyse en direct donne les mêmes verdicts que les cas enregistrés', async () => {
    const sample = CASES.filter((_, i) => i % 4 === 0)
    for (const c of sample) {
      const verdict = evaluate(await analyzer.analyze(c.command), context())
      expect(verdict.level, c.command).toBe(c.level)
    }
  }, 120_000)

  it('exécute réellement une commande et renvoie sa sortie et son code', async () => {
    const result = await collect(run("Get-Date -Format yyyy; 'accents : é à ü'"))
    expect(result.out).toContain(String(new Date().getFullYear()))
    expect(result.out).toContain('accents : é à ü')
    expect(result.end).toMatchObject({ exitCode: 0, cancelled: false, timedOut: false })
  }, 60_000)

  it('garde les tableaux mis en forme automatiquement, et l’ordre des sorties', async () => {
    const table = await collect(run('Get-Service | Select-Object -First 2 Name, Status'))
    expect(table.out).toMatch(/Name\s+Status/)
    expect(table.end?.exitCode).toBe(0)
    const mixed = await collect(run("Get-Service | Select-Object -First 1 Name | Format-Table -AutoSize; 'après le tableau'; whoami"))
    expect(mixed.out).toMatch(/Name[\s\S]*après le tableau[\s\S]*\\/)
  }, 60_000)

  it('rend le code de sortie d’un programme et un message d’erreur allégé', async () => {
    const result = await collect(run('Get-Item C:\\dossier-inexistant-promethee; whoami /option-inexistante'))
    expect(result.end?.exitCode).toBe(1)
    expect(result.err).toMatch(/dossier-inexistant-promethee/)
    expect(result.err).not.toMatch(/CategoryInfo|FullyQualifiedErrorId/)
  }, 60_000)

  it('le mode contraint bloque le .NET à l’exécution, même si la politique était contournée', async () => {
    const result = await collect(run("[IO.File]::WriteAllText('preuve.txt', 'x'); 'fin'"))
    expect(fs.existsSync(path.join(home, 'preuve.txt'))).toBe(false)
    expect(result.err.length).toBeGreaterThan(0)
  }, 60_000)

  it('charge les modules de fonctions avant le mode contraint', async () => {
    const result = await collect(run('(Get-NetTCPConnection -State Listen | Measure-Object).Count', { modules: ['NetTCPIP'] }))
    expect(Number(result.out.trim())).toBeGreaterThan(0)
    expect(result.end?.exitCode).toBe(0)
  }, 60_000)

  it('annule une commande en cours et arrête celle qui dépasse le délai', async () => {
    const handle = run('Start-Sleep -Seconds 60')
    setTimeout(() => handle.cancel(), 1500)
    const cancelled = await collect(handle.events)
    expect(cancelled.end).toMatchObject({ cancelled: true, exitCode: null })
    expect(cancelled.end?.durationMs).toBeLessThan(15_000)

    const late = await collect(run('Start-Sleep -Seconds 60', { timeoutMs: 1500 }).events)
    expect(late.end).toMatchObject({ timedOut: true, exitCode: null })
  }, 60_000)

  it('le moteur complet : prévisualisation, ticket, exécution, journal', async () => {
    const preview = await engine.preview("Set-Content -Path essai.txt -Value 'écrit par le test'", home, 'terminal')
    expect(preview.verdict.level).toBe('sensitive')
    expect(() => engine.start(preview.ticket ?? '', { confirmation: 'human' })).toThrow(/sensible/)
    const result = await engine.collect(engine.start(preview.ticket ?? '', { confirmation: 'human', acknowledge: true }))
    expect(result.exitCode).toBe(0)
    expect(fs.readFileSync(path.join(home, 'essai.txt'), 'utf8')).toContain('crit par le test')
    expect(journal.query({ kind: 'command' })[0]).toMatchObject({ outcome: 'ok', data: { level: 'sensitive' } })

    const refused = await engine.preview('Remove-Item essai.txt', home, 'terminal')
    expect(refused.ticket).toBeNull()
    expect(fs.existsSync(path.join(home, 'essai.txt'))).toBe(true)

    const outside = await engine.preview('Set-Content -Path C:\\Windows\\promethee-test.txt -Value x', home, 'terminal')
    expect(outside.verdict.level).toBe('denied')
    await expect(engine.runRead("Set-Content -Path autre.txt -Value 'x'")).rejects.toThrow(/refusée par la politique/)
  }, 90_000)
})
