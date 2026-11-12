/**
 * Tests d'intégration de l'API : le vrai serveur HTTP, avec des analyses PowerShell enregistrées,
 * un faux moteur d'exécution et un faux fournisseur de modèles. Rien n'est écrit sur le disque.
 */
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp, type App } from '../../server/app.ts'
import { loadConfig } from '../../server/config.ts'
import type { AuditEvent, BrainEvent, Conversation, ExecEvent, JournalEntry, PlatformStatus, Preview } from '../../shared/types.ts'
import { FakeProvider, FakeRunner, FixtureAnalyzer, PROBE } from './helpers.ts'

const TOKEN = 'c'.repeat(48)
const windows = process.platform === 'win32'

describe.skipIf(!windows)('API locale', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'promethee-api-'))
  const runner = new FakeRunner()
  const provider = new FakeProvider()
  let app: App
  let base = ''
  let port = 0

  beforeAll(async () => {
    const config = loadConfig({ SystemRoot: 'C:\\Windows' }, { home, dataDir: path.join(home, 'donnees'), distDir: path.join(home, 'pas-de-dist'), tuiDir: path.join(home, 'tui') })
    app = await createApp({ config, persist: false, analyzer: new FixtureAnalyzer(), runner, probe: PROBE, provider, token: TOKEN })
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
    port = (app.server.address() as AddressInfo).port
    base = `http://127.0.0.1:${port}`
  })
  afterAll(async () => {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  })

  const call = (method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> =>
    fetch(base + url, { method, headers: { 'X-Promethee-Token': TOKEN, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const json = async <T>(method: string, url: string, body?: unknown): Promise<T> => (await (await call(method, url, body)).json()) as T
  const events = async <E>(url: string, body: unknown): Promise<E[]> => {
    const res = await call('POST', url, body)
    expect(res.status, await res.clone().text()).toBe(200)
    return (await res.text()).trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as E)
  }
  const errorCode = async (res: Response): Promise<string> => ((await res.json()) as { error: { code: string } }).error.code
  const journal = async (kind: string): Promise<JournalEntry[]> => (await json<{ entries: JournalEntry[] }>('GET', `/api/journal?kind=${kind}`)).entries
  const rawRequest = (headers: Record<string, string>): Promise<number> =>
    new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/api/status', headers }, (res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      }).on('error', reject)
    })

  describe('garde', () => {
    it('refuse sans jeton, avec un autre hôte ou une autre origine', async () => {
      expect((await fetch(`${base}/api/status`)).status).toBe(401)
      expect(await rawRequest({ Host: 'evil.test', 'X-Promethee-Token': TOKEN })).toBe(421)
      expect((await call('GET', '/api/status', undefined, { Origin: 'http://evil.test' })).status).toBe(403)
      expect((await call('GET', '/api/status')).status).toBe(200)
    })

    it('délivre le jeton à l’interface, et note les rejets au journal et dans les alertes', async () => {
      expect(await (await fetch(`${base}/api/session`)).json()).toMatchObject({ token: TOKEN, version: '2.0.0' })
      expect((await journal('security')).length).toBeGreaterThan(0)
      const status = await json<PlatformStatus>('GET', '/api/status')
      expect(status.alerts.some((a) => a.source === 'guard')).toBe(true)
    })

    it('sert la page avec ses en-têtes de sécurité et ne sort jamais du dossier de l’interface', async () => {
      const page = await fetch(`${base}/`)
      expect(page.headers.get('content-security-policy')).toContain("default-src 'self'")
      expect(page.headers.get('x-frame-options')).toBe('DENY')
      const escape = await fetch(`${base}/..%2f..%2fpackage.json`)
      expect(await escape.text()).not.toContain('"promethee"')
      expect((await call('GET', '/api/inconnu')).status).toBe(404)
      expect((await call('DELETE', '/api/status')).status).toBe(405)
    })
  })

  describe('moteur d’exécution', () => {
    it('lecture : prévisualise, exige la confirmation, exécute une seule fois et journalise', async () => {
      const preview = await json<Preview>('POST', '/api/engine/preview', { command: 'Get-NetTCPConnection -State Listen | Select-Object LocalAddress, LocalPort' })
      expect(preview.verdict.level).toBe('read')
      expect(preview.ticket).toMatch(/^[a-f0-9]{32}$/)

      const unconfirmed = await call('POST', '/api/engine/run', { ticket: preview.ticket })
      expect(unconfirmed.status).toBe(400)
      expect(await errorCode(unconfirmed)).toBe('invalid_input')

      const before = runner.requests.length
      const stream = await events<ExecEvent>('/api/engine/run', { ticket: preview.ticket, confirm: true })
      expect(stream.map((e) => e.type)).toEqual(['start', 'out', 'end'])
      expect(stream[2]).toMatchObject({ type: 'end', exitCode: 0, cancelled: false })
      expect(runner.requests).toHaveLength(before + 1)
      expect(runner.requests.at(-1)).toMatchObject({ constrained: true, modules: ['NetTCPIP'], timeoutMs: 120_000 })

      const replay = await call('POST', '/api/engine/run', { ticket: preview.ticket, confirm: true })
      expect(replay.status).toBe(410)
      expect(runner.requests).toHaveLength(before + 1)
      const logged = (await journal('command'))[0]
      expect(logged).toMatchObject({ outcome: 'ok', data: { origin: 'terminal', confirmation: 'human', level: 'read', exitCode: 0 } })
    })

    it('sensible : la confirmation renforcée est obligatoire', async () => {
      const preview = await json<Preview>('POST', '/api/engine/preview', { command: 'Set-Content -Path rapport.txt -Value "ok"' })
      expect(preview.verdict.level).toBe('sensitive')
      expect(preview.verdict.writes[0]?.endsWith('rapport.txt')).toBe(true)
      const before = runner.requests.length
      const refused = await call('POST', '/api/engine/run', { ticket: preview.ticket, confirm: true })
      expect(refused.status).toBe(428)
      expect(await errorCode(refused)).toBe('ack_required')
      expect(runner.requests).toHaveLength(before)
      const ok = await events<ExecEvent>('/api/engine/run', { ticket: preview.ticket, confirm: true, acknowledge: true })
      expect(ok.at(-1)?.type).toBe('end')
    })

    it('refus : aucune exécution possible, trace au journal, déblocage explicite', async () => {
      const preview = await json<Preview>('POST', '/api/engine/preview', { command: 'Remove-Item notes.txt' })
      expect(preview).toMatchObject({ ticket: null, verdict: { level: 'denied' } })
      expect((await journal('refusal'))[0]).toMatchObject({ outcome: 'refused', data: { codes: ['destructive'], origin: 'terminal' } })

      await call('PUT', '/api/settings', { allowlist: { unlocked: ['remove-item'] } })
      const unlocked = await json<Preview>('POST', '/api/engine/preview', { command: 'Remove-Item notes.txt' })
      expect(unlocked.verdict.level).toBe('sensitive')
      expect(unlocked.ticket).not.toBeNull()
      await call('PUT', '/api/settings', { allowlist: { unlocked: [] } })
      expect((await json<Preview>('POST', '/api/engine/preview', { command: 'Remove-Item notes.txt' })).ticket).toBeNull()
      expect((await journal('settings')).length).toBeGreaterThanOrEqual(2)
    })

    it('la confirmation automatique ne vaut que pour une lecture, et seulement si le réglage le permet', async () => {
      const preview = (): Promise<Preview> => json<Preview>('POST', '/api/engine/preview', { command: 'whoami /all' })
      const first = await preview()
      expect((await call('POST', '/api/engine/run', { ticket: first.ticket, confirm: true, confirmation: 'auto' })).status).toBe(428)

      await call('PUT', '/api/settings', { engine: { confirmRead: false } })
      const second = await preview()
      expect((await events<ExecEvent>('/api/engine/run', { ticket: second.ticket, confirm: true, confirmation: 'auto' })).at(-1)?.type).toBe('end')
      expect((await journal('command'))[0]?.data).toMatchObject({ confirmation: 'auto' })

      const sensitive = await json<Preview>('POST', '/api/engine/preview', { command: 'Set-Content -Path rapport.txt -Value "ok"' })
      expect((await call('POST', '/api/engine/run', { ticket: sensitive.ticket, confirm: true, acknowledge: true, confirmation: 'auto' })).status).toBe(428)
      await call('PUT', '/api/settings', { engine: { confirmRead: true } })
    })

    it('annule une commande en cours', async () => {
      runner.hang = true
      const preview = await json<Preview>('POST', '/api/engine/preview', { command: 'Start-Sleep -Seconds 30' })
      const res = await call('POST', '/api/engine/run', { ticket: preview.ticket, confirm: true })
      const reader = res.body?.getReader()
      const decoder = new TextDecoder()
      let text = ''
      while (!text.includes('"start"')) text += decoder.decode((await reader?.read())?.value)
      const execId = (JSON.parse(text.split('\n')[0] ?? '{}') as { execId: string }).execId
      expect(await json('POST', '/api/engine/cancel', { execId })).toEqual({ cancelled: true })
      for (let chunk = await reader?.read(); chunk && !chunk.done; chunk = await reader?.read()) text += decoder.decode(chunk.value)
      runner.hang = false
      expect(text).toContain('"cancelled":true')
      expect((await journal('command'))[0]?.outcome).toBe('cancelled')
      expect(await json('POST', '/api/engine/cancel', { execId })).toEqual({ cancelled: false })
    })

    it('refuse un dossier de travail hors périmètre', async () => {
      const outside = await call('POST', '/api/engine/cwd', { from: home, to: 'C:\\Windows' })
      expect(outside.status).toBe(400)
      expect(await errorCode(outside)).toBe('cwd_out_of_scope')
      fs.mkdirSync(path.join(home, 'projet'))
      expect((await json<{ cwd: string }>('POST', '/api/engine/cwd', { from: home, to: 'projet' })).cwd.toLowerCase()).toBe(fs.realpathSync.native(path.join(home, 'projet')).toLowerCase())
      expect((await call('POST', '/api/engine/preview', { command: 'whoami /all', cwd: 'C:\\Windows' })).status).toBe(400)
    })
  })

  describe('périmètre et audits', () => {
    it('une cible exige l’attestation, et un audit hors périmètre est refusé avant tout envoi', async () => {
      expect((await call('POST', '/api/scope', { host: 'labo.test', attest: false })).status).toBe(400)
      const refused = await call('POST', '/api/audits/run', { module: 'tls', input: { target: 'example.org' }, confirm: true })
      expect(refused.status).toBe(403)
      expect(await errorCode(refused)).toBe('target_out_of_scope')
      expect((await call('POST', '/api/audits/run', { module: 'tls', input: { target: 'example.org' } })).status).toBe(400)

      const added = await call('POST', '/api/scope', { host: 'Labo.Test', note: 'mon labo', includeSubdomains: true, attest: true })
      expect(added.status).toBe(201)
      expect((await journal('scope'))[0]?.title).toContain('labo.test')
      expect((await json<PlatformStatus>('GET', '/api/status')).policy.targets).toBe(1)
    })

    it('le module de configuration passe par le moteur, puis son résultat est conservé et exportable', async () => {
      runner.output = '[{"Name":"Domain","Enabled":0}]\n'
      const stream = await events<AuditEvent>('/api/audits/run', { module: 'config', input: {}, confirm: true })
      runner.output = 'sortie de test\n'
      const result = stream.find((e) => e.type === 'result')
      if (result?.type !== 'result') throw new Error('pas de résultat')
      expect(stream.filter((e) => e.type === 'progress').length).toBeGreaterThan(5)
      expect(result.run.findings.map((f) => f.title)).toContain('Pare-feu désactivé')
      expect(runner.requests.at(-1)?.command).toBe('Get-ExecutionPolicy')

      const history = await json<{ runs: { id: string }[] }>('GET', '/api/audits/history?module=config')
      expect(history.runs[0]?.id).toBe(result.run.id)
      const report = await (await call('GET', `/api/audits/${result.run.id}/report`)).text()
      expect(report).toContain('# Configuration de la machine · Cette machine')
      expect(report).toContain('Pare-feu désactivé')
      expect((await json<PlatformStatus>('GET', '/api/status')).stats.findings.high).toBeGreaterThan(0)
      expect((await call('DELETE', `/api/audits/${result.run.id}`)).status).toBe(200)
      expect((await call('GET', `/api/audits/${result.run.id}`)).status).toBe(404)
    })
  })

  describe('cerveau', () => {
    const newConversation = async (): Promise<string> => (await json<Conversation>('POST', '/api/brain/conversations', {})).id
    const call1 = (commande: string) => [{ type: 'tool' as const, call: { name: 'proposer_commande', arguments: { commande, explication: 'pour répondre' } } }]

    it('le modèle propose, l’humain approuve, la commande s’exécute, le modèle conclut', async () => {
      const id = await newConversation()
      provider.route = 'action'
      provider.script = [call1('Get-Date -Format yyyy'), [{ type: 'token', text: 'Nous sommes en 2026.' }]]
      runner.output = '2026\n'
      const before = runner.requests.length

      const first = await events<BrainEvent>(`/api/brain/conversations/${id}/send`, { text: 'En quelle année sommes-nous sur ce PC ?' })
      const proposal = first.flatMap((e) => (e.type === 'proposal' ? [e.proposal] : []))[0]
      expect(proposal).toMatchObject({ status: 'pending', command: 'Get-Date -Format yyyy', verdict: { level: 'read' } })
      expect(runner.requests).toHaveLength(before)
      expect(provider.calls.at(-1)?.tools?.[0]?.name).toBe('proposer_commande')

      const second = await events<BrainEvent>(`/api/brain/conversations/${id}/decision`, { proposalId: proposal?.id, decision: 'approve' })
      expect(runner.requests).toHaveLength(before + 1)
      expect(second.some((e) => e.type === 'exec' && e.event.type === 'out' && e.event.text === '2026\n')).toBe(true)
      expect(second.filter((e) => e.type === 'token').map((e) => (e.type === 'token' ? e.text : '')).join('')).toBe('Nous sommes en 2026.')
      expect(provider.calls.at(-1)?.messages.at(-1)).toMatchObject({ role: 'tool', content: 'Code de sortie : 0\n2026' })

      const saved = await json<Conversation>('GET', `/api/brain/conversations/${id}`)
      expect(saved.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'assistant'])
      expect(saved.messages[1]?.proposal).toMatchObject({ status: 'done', result: { exitCode: 0, output: '2026\n' } })
      expect((await journal('command'))[0]?.data).toMatchObject({ origin: 'ai', confirmation: 'human' })
      expect((await call('POST', `/api/brain/conversations/${id}/decision`, { proposalId: proposal?.id, decision: 'approve' })).status).toBe(400)
      runner.output = 'sortie de test\n'
    })

    it('une commande refusée par la politique n’est jamais exécutée, et le modèle en est informé', async () => {
      const id = await newConversation()
      provider.script = [call1('Remove-Item notes.txt'), [{ type: 'token', text: 'Je ne peux pas supprimer ce fichier.' }]]
      const before = runner.requests.length
      const stream = await events<BrainEvent>(`/api/brain/conversations/${id}/send`, { text: 'supprime notes.txt' })
      expect(stream.flatMap((e) => (e.type === 'proposal' ? [e.proposal.status] : []))).toEqual(['refused'])
      expect(runner.requests).toHaveLength(before)
      expect(provider.calls.at(-1)?.messages.at(-1)?.content).toContain("n'a PAS été exécutée")
      expect((await journal('refusal'))[0]?.data).toMatchObject({ origin: 'ai' })
    })

    it('si l’humain refuse, rien ne s’exécute', async () => {
      const id = await newConversation()
      provider.script = [call1('whoami /all'), [{ type: 'token', text: 'D’accord, je ne lance rien.' }]]
      const before = runner.requests.length
      const first = await events<BrainEvent>(`/api/brain/conversations/${id}/send`, { text: 'qui suis-je ?' })
      const proposal = first.flatMap((e) => (e.type === 'proposal' ? [e.proposal] : []))[0]
      const second = await events<BrainEvent>(`/api/brain/conversations/${id}/decision`, { proposalId: proposal?.id, decision: 'deny' })
      expect(second.flatMap((e) => (e.type === 'proposal' ? [e.proposal.status] : []))).toEqual(['denied'])
      expect(runner.requests).toHaveLength(before)
      expect(provider.calls.at(-1)?.messages.at(-1)?.content).toContain('refusé cette commande')
    })

    it('une question de cours part sans outil, et une valeur inventée est signalée', async () => {
      const id = await newConversation()
      provider.route = 'explication'
      provider.script = [[{ type: 'token', text: 'Un port TCP identifie un service.' }]]
      await events<BrainEvent>(`/api/brain/conversations/${id}/send`, { text: 'explique un port TCP' })
      expect(provider.calls.at(-1)?.tools).toBeUndefined()

      const other = await newConversation()
      provider.route = 'action'
      provider.script = [call1('whoami /all'), [{ type: 'token', text: 'Le port 19444 est ouvert.' }]]
      runner.output = 'pc\\utilisateur\n'
      const first = await events<BrainEvent>(`/api/brain/conversations/${other}/send`, { text: 'quels ports ?' })
      const proposal = first.flatMap((e) => (e.type === 'proposal' ? [e.proposal] : []))[0]
      const second = await events<BrainEvent>(`/api/brain/conversations/${other}/decision`, { proposalId: proposal?.id, decision: 'approve' })
      runner.output = 'sortie de test\n'
      const last = second.flatMap((e) => (e.type === 'message' ? [e.message] : [])).at(-1)
      expect(last?.unverified).toEqual(['19444'])
    })

    it('sans Ollama, l’état le dit et rien n’est inventé', async () => {
      // L'état d'Ollama est gardé trois secondes : on laisse ce délai passer.
      await new Promise((resolve) => setTimeout(resolve, 3100))
      provider.available = false
      const status = await json<PlatformStatus>('GET', '/api/status')
      provider.available = true
      expect(status.ollama).toMatchObject({ available: false, version: null })
      expect(status.models).toEqual({ installed: [], loaded: [], selected: null })
    })
  })

  it('le tableau de bord ne compte que ce qui s’est réellement passé', async () => {
    await new Promise((resolve) => setTimeout(resolve, 3100))
    const status = await json<PlatformStatus>('GET', '/api/status')
    const commands = await journal('command')
    const today = status.stats.days.at(-1)
    // Une commande annulée n'est ni exécutée ni en échec
    expect(commands.some((c) => c.outcome === 'cancelled')).toBe(true)
    expect((today?.executed ?? 0) + (today?.failed ?? 0)).toBe(commands.filter((c) => c.outcome !== 'cancelled').length)
    expect(status.tui).toEqual({ linked: false, lastAt: null, actions: 0 })
    expect(status.stats.refused).toBe((await journal('refusal')).length)
    expect(status.engine).toMatchObject({ available: true, constrained: true, running: 0 })
    expect(status.models.selected).toBe('promethee:latest')
    expect(status.stats.speeds.every((v) => v === 50)).toBe(true)
  })
})
