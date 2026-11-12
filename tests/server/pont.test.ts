/** Pont de la TUI : politique stricte ou souple, « cd » seul, liste blanche et périmètre partagés, journal commun. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { JournalEntry, PlatformStatus } from '../../shared/types.ts'
import { createApp } from '../../server/app.ts'
import { Bridge, BridgeError, explicitTargets, scriptPath, soleCd } from '../../server/cli/bridge.ts'
import { mentionedHosts } from '../../server/engine/paths.ts'
import { defaultSettings, loadConfig } from '../../server/config.ts'
import { evaluate } from '../../server/engine/policy.ts'
import { decide } from '../../server/engine/relax.ts'
import { Journal, parseEntry } from '../../server/journal.ts'
import { RENDEZVOUS, rendezvous, writeRendezvous } from '../../server/lien.ts'
import { catalogItems } from '../../server/status.ts'
import { ScopeStore, SettingsStore } from '../../server/stores.ts'
import { CASES } from './cases.ts'
import { FakeProvider, FakeRunner, FixtureAnalyzer, PROBE, context, fixture } from './helpers.ts'

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'promethee-pont-')))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

describe('politique de la TUI : stricte ou souple', () => {
  const outcome = (command: string, mode: 'stricte' | 'souple', overrides = {}): string => decide(evaluate(fixture(command), context(overrides)), mode).outcome

  it('laisse passer telles quelles les commandes autorisées', () => {
    for (const mode of ['stricte', 'souple'] as const) {
      expect(outcome('ipconfig /all', mode)).toBe('read')
      expect(outcome('winget search git', mode)).toBe('read')
      expect(outcome('nmap -Pn -sV --top-ports 100 labo.test', mode)).toBe('sensitive')
    }
  })

  it('en mode strict, tout refus de la liste blanche est appliqué', () => {
    for (const c of CASES.filter((x) => x.level === 'denied')) expect(outcome(c.command, 'stricte'), c.command).toBe('refused')
  })

  it('en mode souple, ce que l’analyse ne sait pas vérifier passe à ta validation', () => {
    expect(outcome('python -m py_compile x.py', 'souple')).toBe('outside')
    expect(outcome('.\\outil.exe', 'souple')).toBe('outside')
    expect(outcome('function f { Get-Date }; f', 'souple')).toBe('outside')
    expect(outcome('cd C:\\Windows; Get-ChildItem', 'souple')).toBe('outside')
  })

  it('les planchers refusent dans les deux modes', () => {
    const floors = ['Remove-Item notes.txt', 'winget install Git.Git', 'Set-MpPreference -DisableRealtimeMonitoring $true', 'nmap -Pn scanme.example.org', 'Test-NetConnection 8.8.8.8 -Port 53', 'Get-Content \\\\10.0.0.5\\partage\\x.txt', 'Get-ChildItem | Where-Object {', 'Start-Process calc.exe']
    for (const command of floors) {
      const decision = decide(evaluate(fixture(command), context()), 'souple')
      expect(decision.outcome, command).toBe('refused')
      expect(decision.blocking.every((r) => r.floor === true), command).toBe(true)
    }
  })

  it('une commande destructrice débloquée devient sensible, pas hors politique', () => {
    expect(outcome('Remove-Item notes.txt', 'souple', { unlocked: ['remove-item'] })).toBe('sensitive')
    expect(outcome('winget install Git.Git', 'stricte', { unlocked: ['winget'] })).toBe('sensitive')
  })

  it('winget peut être débloqué depuis la liste blanche de la console', () => {
    const settings = { ...defaultSettings(loadConfig({}, { home: tmp, dataDir: tmp })), allowlist: { custom: [], unlocked: ['winget'] } }
    expect(catalogItems(settings).find((i) => i.name === 'winget.exe')).toMatchObject({ level: 'read', unlocked: true })
    expect(catalogItems(settings).find((i) => i.name === 'ipconfig.exe')?.unlocked).toBeUndefined()
  })
})

describe('pont : machines et scripts cités par une commande', () => {
  it('repère les adresses et les hôtes d’URL écrits en clair', () => {
    expect(mentionedHosts('10.0.0.5')).toEqual(['10.0.0.5'])
    expect(mentionedHosts('10.0.0.5:8080')).toEqual(['10.0.0.5'])
    expect(mentionedHosts('10.0.0.0/24')).toEqual(['10.0.0.0/24'])
    expect(mentionedHosts('10.0.0.1-50')).toEqual(['10.0.0.1-50'])
    expect(mentionedHosts('https://exemple.fr:8443/x?y=1')).toEqual(['exemple.fr'])
    expect(mentionedHosts('ftp://moi@serveur.test/f')).toEqual(['serveur.test'])
    expect(mentionedHosts('file://C:/x')).toEqual([])
    for (const plain of ['scan.py', 'Cargo.toml', '--version', '1.2.3', '999.1.1.1', 'a@b.fr'])
      expect(mentionedHosts(plain), plain).toEqual([])
    expect(explicitTargets(fixture('python scan.py --url https://exemple.fr/x -p 80'))).toEqual(['exemple.fr'])
    expect(explicitTargets(fixture('python -m py_compile x.py'))).toEqual([])
  })

  it('reconnaît un script PowerShell lancé par son chemin', () => {
    expect(scriptPath(fixture('.\\scan.ps1'))).toBe('.\\scan.ps1')
    expect(scriptPath(fixture('& .\\scan.ps1 -Verbose'))).toBe('.\\scan.ps1')
    expect(scriptPath(fixture('powershell -File .\\scan.ps1'))).toBe('.\\scan.ps1')
    expect(scriptPath(fixture('.\\outil.exe'))).toBeNull()
    expect(scriptPath(fixture('Get-Date'))).toBeNull()
  })
})

describe('pont : « cd » seul', () => {
  it('reconnaît un changement de dossier seul sur sa ligne', () => {
    expect(soleCd(fixture('cd ..'))).toBe('..')
    expect(soleCd(fixture('Set-Location -Path sous-dossier'))).toBe('sous-dossier')
    expect(soleCd(fixture('cd $env:TEMP'))).toBeNull()
    expect(soleCd(fixture('cd C:\\Windows; Get-ChildItem'))).toBeNull()
    expect(soleCd(fixture('Get-Date'))).toBeNull()
  })
})

describe('pont : demandes de la TUI', () => {
  let bridge: Bridge
  let journal: Journal
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(tmp, 'donnees-'))
    fs.mkdirSync(path.join(dir, 'sous-dossier'))
    const config = loadConfig({ SystemRoot: 'C:\\Windows' }, { home: dir, dataDir: dir })
    journal = new Journal(path.join(dir, 'journal.jsonl'))
    bridge = new Bridge({ analyzer: new FixtureAnalyzer(), settings: new SettingsStore(path.join(dir, 'reglages.json'), defaultSettings(config)), scope: new ScopeStore(path.join(dir, 'perimetre.json')), journal, home: dir, systemRoot: 'C:\\Windows', dataDir: dir })
  })

  it('valide « cd » vers un dossier existant et donne le dossier réel', async () => {
    const ok = await bridge.verdict('Set-Location -Path sous-dossier', dir, 'stricte')
    expect(ok).toMatchObject({ outcome: 'read', level: 'read', cd: path.join(dir, 'sous-dossier'), blocking: [] })
    const parent = await bridge.verdict('cd ..', dir, 'stricte')
    expect(parent.cd).toBe(path.dirname(dir))
    expect(parent.reasons.map((r) => r.code)).toEqual(['cd', 'cd-outside'])
    const missing = await bridge.verdict('cd ..', path.join(dir, 'absent', 'plus-loin'), 'souple')
    expect(missing).toMatchObject({ outcome: 'refused', level: 'denied' })
    expect(missing.blocking.map((r) => r.code)).toEqual(['bad-cwd'])
  })

  it('rend le verdict avec la décision du mode demandé', async () => {
    const strict = (await bridge.handle({ op: 'verdict', command: 'python -m py_compile x.py', cwd: dir })) as { outcome: string; mode: string; blocking: { code: string }[] }
    expect(strict).toMatchObject({ outcome: 'refused', mode: 'stricte' })
    expect(strict.blocking.map((r) => r.code)).toEqual(['not-allowlisted'])
    expect(await bridge.handle({ op: 'verdict', command: 'python -m py_compile x.py', cwd: dir, mode: 'souple' })).toMatchObject({ outcome: 'outside', blocking: [] })
    await expect(bridge.handle({ op: 'verdict', command: 'x'.repeat(4001) })).rejects.toMatchObject({ code: 'too_long' })
    await expect(bridge.handle({ op: 'verdict' })).rejects.toBeInstanceOf(BridgeError)
    await expect(bridge.handle({ op: 'inconnue' })).rejects.toMatchObject({ code: 'unknown_op' })
  })

  it('autorise par nom : débloque une destructrice, ajoute une inconnue, refuse une interdite', async () => {
    const res = (await bridge.handle({ op: 'autoriser', names: ['Remove-Item', 'python', 'winget', 'powershell', 'Get-Date', 'a b'] })) as { added: string[]; unlocked: string[]; already: string[]; refused: { name: string }[]; policy: { custom: { name: string; level: string }[]; unlocked: string[] } }
    expect(res.unlocked).toEqual(['Remove-Item', 'winget'])
    expect(res.added).toEqual(['python'])
    expect(res.already).toEqual(['Get-Date'])
    expect(res.refused.map((r) => r.name)).toEqual(['powershell', 'a b'])
    expect(res.policy.custom).toEqual([{ name: 'python', level: 'sensitive' }])
    expect(res.policy.unlocked).toEqual(['remove-item', 'winget'])
    expect(await bridge.verdict('python -m py_compile x.py', dir, 'stricte')).toMatchObject({ outcome: 'sensitive' })
    expect(await bridge.verdict('winget install Git.Git', dir, 'stricte')).toMatchObject({ outcome: 'sensitive' })

    const again = (await bridge.handle({ op: 'autoriser', names: ['python', 'winget'] })) as { already: string[] }
    expect(again.already).toEqual(['python', 'winget'])
    const removed = (await bridge.handle({ op: 'retirer', names: ['python', 'Remove-Item'] })) as { removed: string[]; policy: { unlocked: string[] } }
    expect(removed.removed).toEqual(['python', 'remove-item'])
    expect(removed.policy.unlocked).toEqual(['winget'])
    expect(await bridge.verdict('python -m py_compile x.py', dir, 'stricte')).toMatchObject({ outcome: 'refused' })
    expect(journal.query({ kind: 'settings' }).map((e) => e.data?.origin)).toEqual(['tui', 'tui'])
  })

  it('n’ajoute une cible au périmètre qu’avec l’attestation', async () => {
    await expect(bridge.handle({ op: 'cible-ajouter', host: 'scanme.example.org' })).rejects.toMatchObject({ code: 'bad_request' })
    expect(await bridge.verdict('nmap -Pn scanme.example.org', dir, 'souple')).toMatchObject({ outcome: 'refused' })
    const added = (await bridge.handle({ op: 'cible-ajouter', host: 'scanme.example.org', attest: true, note: 'cible d’entraînement' })) as { policy: { targets: { host: string }[] } }
    expect(added.policy.targets.map((t) => t.host)).toEqual(['scanme.example.org'])
    expect(await bridge.verdict('nmap -Pn scanme.example.org', dir, 'stricte')).toMatchObject({ outcome: 'sensitive', network: ['scanme.example.org'] })
    await bridge.handle({ op: 'cible-retirer', host: 'scanme.example.org' })
    await expect(bridge.handle({ op: 'cible-retirer', host: 'scanme.example.org' })).rejects.toMatchObject({ code: 'not_found' })
    expect(journal.query({ kind: 'scope' })).toHaveLength(2)
  })

  it('dit si la commande doit s’exécuter en mode de langage contraint', async () => {
    expect(await bridge.verdict('Get-Date', dir, 'stricte')).toMatchObject({ outcome: 'read', constrained: true })
    expect(await bridge.verdict('python -m py_compile x.py', dir, 'souple')).toMatchObject({ outcome: 'outside', constrained: false })
    expect(bridge.summary()).toMatchObject({ constrained: true })
    const config = loadConfig({ SystemRoot: 'C:\\Windows' }, { home: dir, dataDir: dir })
    new SettingsStore(path.join(dir, 'reglages.json'), defaultSettings(config)).patch({ engine: { constrainedLanguage: false } })
    const later = new Date(Date.now() + 5000)
    fs.utimesSync(path.join(dir, 'reglages.json'), later, later)
    expect(await bridge.verdict('Get-Date', dir, 'stricte')).toMatchObject({ outcome: 'read', constrained: false })
  })

  it('en mode souple, refuse une commande non analysable qui cite une machine hors périmètre', async () => {
    const refused = await bridge.verdict('python scan.py 10.0.0.5', dir, 'souple')
    expect(refused).toMatchObject({ outcome: 'refused', network: ['10.0.0.5'] })
    expect(refused.blocking).toMatchObject([{ code: 'target-out-of-scope', floor: true, subject: '10.0.0.5' }])
    expect(await bridge.verdict('python scan.py --url https://exemple.fr/x -p 80', dir, 'souple')).toMatchObject({ outcome: 'refused' })
    // Une plage ou un masque ne peut jamais être dans le périmètre
    expect(await bridge.verdict('python scan.py 10.0.0.0/24', dir, 'souple')).toMatchObject({ outcome: 'refused' })
    // Cette machine, ou une cible déclarée : la commande passe à ta validation
    expect(await bridge.verdict('python scan.py 127.0.0.1', dir, 'souple')).toMatchObject({ outcome: 'outside' })
    await bridge.handle({ op: 'cible-ajouter', host: '10.0.0.5', attest: true })
    expect(await bridge.verdict('python scan.py 10.0.0.5', dir, 'souple')).toMatchObject({ outcome: 'outside', blocking: [] })
  })

  it('en mode souple, analyse le contenu d’un script PowerShell lancé par son chemin', async () => {
    const script = path.join(dir, 'scan.ps1')
    // Le script vise une cible hors périmètre : refusé, avec le nom du script dans la raison
    fs.writeFileSync(script, '\uFEFFnmap -Pn scanme.example.org\r\n')
    const scan = await bridge.verdict('.\\scan.ps1', dir, 'souple')
    expect(scan.outcome).toBe('refused')
    expect(scan.blocking[0]).toMatchObject({ code: 'target-out-of-scope', floor: true, subject: 'scanme.example.org' })
    expect(scan.blocking[0]?.message).toBe('Dans scan.ps1 : nmap : « scanme.example.org » n’est pas dans ton périmètre autorisé.')
    // Il supprime : refusé tant que Remove-Item n'est pas débloquée
    fs.writeFileSync(script, 'Remove-Item notes.txt')
    for (const command of ['.\\scan.ps1', '& .\\scan.ps1 -Verbose', 'powershell -File .\\scan.ps1'])
      expect((await bridge.verdict(command, dir, 'souple')).blocking.map((r) => r.code), command).toEqual(['destructive'])
    bridge.allow(['Remove-Item'])
    const unlocked = await bridge.verdict('.\\scan.ps1', dir, 'souple')
    expect(unlocked).toMatchObject({ outcome: 'outside', writes: [path.join(dir, 'notes.txt')] })
    // Il ne fait que lire : hors politique (un script reste à ta validation), avec la note d'analyse
    fs.writeFileSync(script, 'ipconfig /all')
    const read = await bridge.verdict('.\\scan.ps1', dir, 'souple')
    expect(read).toMatchObject({ outcome: 'outside', constrained: false })
    expect(read.reasons.find((r) => r.code === 'script')?.message).toContain('Contenu de scan.ps1 analysé')
    // Script absent : la note le dit, rien n'est inventé
    fs.rmSync(script)
    expect((await bridge.verdict('.\\scan.ps1', dir, 'souple')).reasons.find((r) => r.code === 'script')?.message).toContain('introuvable')
    // En mode strict, un script lancé par son chemin est refusé sans être lu
    expect((await bridge.verdict('.\\scan.ps1', dir, 'stricte')).blocking.map((r) => r.code)).toEqual(['path-invocation'])
  })

  it('voit les réglages changés par la console pendant qu’il tourne', async () => {
    expect(await bridge.verdict('Remove-Item notes.txt', dir, 'stricte')).toMatchObject({ outcome: 'refused' })
    const config = loadConfig({ SystemRoot: 'C:\\Windows' }, { home: dir, dataDir: dir })
    const other = new SettingsStore(path.join(dir, 'reglages.json'), defaultSettings(config))
    other.patch({ allowlist: { custom: [], unlocked: ['remove-item'] } })
    // Les dates de modification ont une précision limitée : on force un écart visible.
    const later = new Date(Date.now() + 5000)
    fs.utimesSync(path.join(dir, 'reglages.json'), later, later)
    expect(await bridge.verdict('Remove-Item notes.txt', dir, 'stricte')).toMatchObject({ outcome: 'sensitive' })
  })
})

describe('journal commun aux deux interfaces', () => {
  it('fusionne le journal de la TUI, sans jamais y écrire', () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'journal-'))
    const own = path.join(dir, 'console.jsonl')
    const tui = path.join(dir, 'tui.jsonl')
    const line = (id: string, at: string, title: string): string => `${JSON.stringify({ id, at, kind: 'command', outcome: 'ok', title, data: { origin: 'tui', command: title } })}\n`
    fs.writeFileSync(tui, line('t1', '2026-11-10T10:00:00.000Z', 'ipconfig') + 'ligne abîmée\n' + '{"id":"x","at":"pas une date","kind":"command","outcome":"ok","title":"y"}\n')
    const journal = new Journal(own, { extra: [tui] })
    expect(journal.query().map((e) => e.title)).toEqual(['ipconfig'])

    const added = journal.add({ kind: 'command', outcome: 'ok', title: 'Get-Date' })
    const before = fs.readFileSync(tui, 'utf8')
    expect(fs.readFileSync(own, 'utf8')).toContain(added.id)
    expect(before).not.toContain(added.id)

    // La TUI écrit pendant que la console tourne : l'entrée apparaît à la lecture suivante, à sa place dans le temps.
    fs.appendFileSync(tui, line('t2', '2026-11-11T08:00:00.000Z', 'whoami'))
    expect(journal.query().map((e) => e.title)).toEqual(['Get-Date', 'whoami', 'ipconfig'])
    expect(journal.size).toBe(3)
    expect(journal.query({ q: 'whoami' })).toHaveLength(1)
    expect(fs.readFileSync(tui, 'utf8')).toBe(before + line('t2', '2026-11-11T08:00:00.000Z', 'whoami'))
  })

  it('ignore les lignes d’un format inconnu', () => {
    expect(parseEntry('')).toBeNull()
    expect(parseEntry('{"id":"a","at":"2026-11-12T10:00:00Z","kind":"inconnu","outcome":"ok","title":"t"}')).toBeNull()
    expect(parseEntry('{"id":"a","at":"2026-11-12T10:00:00Z","kind":"command","outcome":"ok","title":"t"}')).toMatchObject({ id: 'a' })
  })
})

describe('la console montre l’activité de la TUI', () => {
  it('compte les actions de la TUI dans le tableau de bord et les liste dans le journal', async () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'console-'))
    const config = loadConfig({ SystemRoot: 'C:\\Windows' }, { home: dir, dataDir: path.join(dir, 'donnees'), distDir: path.join(dir, 'pas-de-dist'), tuiDir: path.join(dir, 'tui') })
    const app = await createApp({ config, analyzer: new FixtureAnalyzer(), runner: new FakeRunner(), probe: PROBE, provider: new FakeProvider(), token: 'j'.repeat(48) })
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
    const port = (app.server.address() as AddressInfo).port
    const get = async <T>(url: string): Promise<T> => (await (await fetch(`http://127.0.0.1:${port}${url}`, { headers: { 'X-Promethee-Token': 'j'.repeat(48) } })).json()) as T
    try {
      expect((await get<PlatformStatus>('/api/status')).tui).toEqual({ linked: false, lastAt: null, actions: 0 })

      // La TUI est reliée et écrit dans son journal pendant que la console tourne
      writeRendezvous(config)
      const at = new Date().toISOString()
      fs.appendFileSync(path.join(config.tuiDir, 'journal.jsonl'), [
        { id: 't1', at, kind: 'command', outcome: 'ok', title: 'Get-Date', data: { origin: 'tui', command: 'Get-Date' } },
        { id: 't2', at, kind: 'refusal', outcome: 'refused', title: 'Remove-Item x', data: { origin: 'tui', codes: ['destructive'] } },
        { id: 't3', at, kind: 'settings', outcome: 'info', title: 'Politique de la TUI : souple', data: { origin: 'tui' } },
      ].map((e) => `${JSON.stringify(e)}\n`).join(''))

      await new Promise((resolve) => setTimeout(resolve, 3100))
      const status = await get<PlatformStatus>('/api/status')
      expect(status.tui).toEqual({ linked: true, lastAt: at, actions: 2 })
      expect(status.stats.days.at(-1)).toMatchObject({ executed: 1, refused: 1 })
      expect(status.alerts.find((a) => a.source === 'policy')?.detail).toBe('Remove-Item x (dans la TUI prmt)')
      const titles = (await get<{ entries: JournalEntry[] }>('/api/journal')).entries.map((e) => e.title)
      expect(titles).toEqual(expect.arrayContaining(['Get-Date', 'Remove-Item x', 'Politique de la TUI : souple']))
    } finally {
      await app.close()
    }
  }, 15_000)
})

describe('rendez-vous avec la TUI', () => {
  it('écrit où trouver le pont et les données, et ne réécrit pas un fichier à jour', () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'lien-'))
    const config = loadConfig({ SystemRoot: 'C:\\Windows' }, { home: dir, dataDir: path.join(dir, 'donnees'), tuiDir: path.join(dir, 'tui') })
    const file = writeRendezvous(config)
    expect(file).toBe(path.join(dir, 'tui', RENDEZVOUS))
    const written = JSON.parse(fs.readFileSync(file ?? '', 'utf8')) as ReturnType<typeof rendezvous>
    expect(written).toMatchObject({ donnees: path.join(dir, 'donnees'), port: 4317, node: process.execPath })
    expect(fs.existsSync(written.pont)).toBe(true)
    const stamp = fs.statSync(file ?? '').mtimeMs
    expect(writeRendezvous(config)).toBe(file)
    expect(fs.statSync(file ?? '').mtimeMs).toBe(stamp)
    expect(JSON.parse(fs.readFileSync(file ?? '', 'utf8'))).toEqual(written)
  })

  it('lit le dossier de la TUI dans PROMETHEE_TUI', () => {
    expect(loadConfig({ PROMETHEE_TUI: path.join(tmp, 'ailleurs') }).tuiDir).toBe(path.join(tmp, 'ailleurs'))
  })
})
