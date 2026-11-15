/**
 * Mode full cyber : l'invite système change (réponses offensives sans retenue, pour un usage white hat autorisé), mais rien
 * d'autre. Le réglage ne touche pas la liste blanche ni le périmètre, et il ne se règle pas depuis le téléphone (voir
 * telephone.test.ts). L'outil de commande reste disponible en mode action.
 */
import fs from 'node:fs'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, type App } from '../../server/app.ts'
import { systemPrompt } from '../../server/brain/prompt.ts'
import { loadConfig } from '../../server/config.ts'
import type { BrainEvent, Conversation, Settings } from '../../shared/types.ts'
import { FakeProvider, FakeRunner, FixtureAnalyzer, PROBE } from './helpers.ts'

const TOKEN = 'c'.repeat(48)
const windows = process.platform === 'win32'

describe('invite du mode full cyber', () => {
  it('débride l’offensif seulement quand le drapeau est levé', () => {
    const normal = systemPrompt('C:\\x', true, false)
    const cyber = systemPrompt('C:\\x', true, true)
    expect(normal).toContain('Sois pédagogique')
    expect(normal).not.toMatch(/sans retenue/i)
    expect(cyber).toMatch(/sans retenue sur l.offensif/)
    expect(cyber).toMatch(/exploitation.*payloads.*élévation de privilèges/i)
    expect(cyber).toContain('white hat')
    // Même débridé, il reste exact et garde la section d'exécution (la liste blanche s'applique toujours)
    expect(cyber).toMatch(/au lieu d.inventer/)
    expect(cyber).toContain('Exécution de commandes')
    expect(systemPrompt('C:\\x', false, true)).not.toContain('Exécution de commandes')
  })
})

describe.skipIf(!windows)('le réglage change la réponse du modèle', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'promethee-cyber-'))
  const provider = new FakeProvider()
  let app: App
  let base = ''

  beforeAll(async () => {
    const config = loadConfig({ SystemRoot: 'C:\\Windows' }, { home, dataDir: path.join(home, 'donnees'), distDir: path.join(home, 'pas-de-dist'), tuiDir: path.join(home, 'tui') })
    app = await createApp({ config, persist: false, analyzer: new FixtureAnalyzer(), runner: new FakeRunner(), probe: PROBE, provider, token: TOKEN })
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  })
  afterAll(async () => {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  beforeEach(async () => {
    provider.calls.length = 0
    provider.script = []
    provider.route = 'explication'
    await call('PUT', '/api/settings', { fullCyber: false })
  })

  const call = (method: string, url: string, body?: unknown): Promise<Response> =>
    fetch(base + url, { method, headers: { 'X-Promethee-Token': TOKEN, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const json = async <T>(method: string, url: string, body?: unknown): Promise<T> => (await (await call(method, url, body)).json()) as T
  const send = async (text: string): Promise<void> => {
    const { id } = await json<Conversation>('POST', '/api/brain/conversations', {})
    const res = await call('POST', `/api/brain/conversations/${id}/send`, { text })
    expect(res.status).toBe(200)
    ;(await res.text()).trim().split('\n').forEach((l) => JSON.parse(l) as BrainEvent)
  }

  it('off : invite normale ; on : invite offensive, l’outil reste là, le réglage persiste dans /api/settings', async () => {
    provider.script = [[{ type: 'token', text: 'Voici une explication.' }]]
    await send('explique le buffer overflow')
    expect(provider.calls.at(-1)?.messages[0]?.content).not.toMatch(/sans retenue/i)

    const apres = await json<Settings>('PUT', '/api/settings', { fullCyber: true })
    expect(apres.fullCyber).toBe(true)
    expect((await json<Settings>('GET', '/api/settings')).fullCyber).toBe(true)

    provider.route = 'action'
    provider.script = [[{ type: 'token', text: 'Je regarde.' }]]
    await send('scanne les ports de cette machine')
    const sys = provider.calls.at(-1)?.messages[0]?.content ?? ''
    expect(sys).toMatch(/sans retenue sur l.offensif/)
    // Le réglage ne retire pas l'outil de commande : une demande d'action garde sa capacité à proposer
    expect(provider.calls.at(-1)?.tools?.length).toBe(1)
  })
})
