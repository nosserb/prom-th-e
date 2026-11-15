/**
 * Mode auto : à partir d'un but, le modèle enchaîne les commandes que la politique autorise, sans validation à chaque fois,
 * jusqu'au but ou la limite. Les garde-fous durs tiennent : une destructrice ou une cible hors périmètre ne part jamais seule.
 * N'a d'effet que si full cyber est actif.
 */
import fs from 'node:fs'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, type App } from '../../server/app.ts'
import { TOOL_NAME } from '../../server/brain/prompt.ts'
import type { ChatChunk } from '../../server/brain/provider.ts'
import { loadConfig } from '../../server/config.ts'
import type { BrainEvent, Conversation, JournalEntry } from '../../shared/types.ts'
import { FakeProvider, FakeRunner, FixtureAnalyzer, PROBE } from './helpers.ts'

const TOKEN = 'o'.repeat(48)
const windows = process.platform === 'win32'
/** Un tour du modèle qui propose une commande. */
const propose = (commande: string): ChatChunk[] => [{ type: 'tool', call: { name: TOOL_NAME, arguments: { commande, explication: 'étape' } } }]
/** Un tour du modèle qui conclut, sans commande. */
const conclut = (texte: string): ChatChunk[] => [{ type: 'token', text: texte }]

describe.skipIf(!windows)('mode auto', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'promethee-auto-'))
  const provider = new FakeProvider()
  const runner = new FakeRunner()
  let app: App
  let base = ''

  beforeAll(async () => {
    const config = loadConfig({ SystemRoot: 'C:\\Windows' }, { home, dataDir: path.join(home, 'donnees'), distDir: path.join(home, 'pas-de-dist'), tuiDir: path.join(home, 'tui') })
    app = await createApp({ config, persist: false, analyzer: new FixtureAnalyzer(), runner, probe: PROBE, provider, token: TOKEN })
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  })
  afterAll(async () => {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  beforeEach(async () => {
    provider.calls.length = 0
    provider.structuredCalls.length = 0
    provider.script = []
    provider.route = 'action'
    provider.searchRoute = { chercher: false, requete: '', lieu: '' }
    runner.requests.length = 0
    await call('PUT', '/api/settings', { fullCyber: true, autoRun: true, search: { enabled: false } })
  })

  const call = (method: string, url: string, body?: unknown): Promise<Response> =>
    fetch(base + url, { method, headers: { 'X-Promethee-Token': TOKEN, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const json = async <T>(method: string, url: string, body?: unknown): Promise<T> => (await (await call(method, url, body)).json()) as T
  const send = async (text: string): Promise<{ id: string; events: BrainEvent[] }> => {
    const { id } = await json<Conversation>('POST', '/api/brain/conversations', {})
    const res = await call('POST', `/api/brain/conversations/${id}/send`, { text })
    expect(res.status).toBe(200)
    return { id, events: (await res.text()).trim().split('\n').map((l) => JSON.parse(l) as BrainEvent) }
  }
  const journal = async (kind: string): Promise<JournalEntry[]> => (await json<{ entries: JournalEntry[] }>('GET', `/api/journal?kind=${kind}`)).entries

  it('enchaîne les commandes autorisées tout seul, sans attente, puis conclut', async () => {
    provider.script = [propose('whoami /all'), propose('ipconfig /all'), conclut('Fait : utilisateur et réseau relevés.')]
    const { id, events } = await send('relève l’utilisateur et la config réseau de cette machine')

    // Deux commandes vraiment exécutées par le moteur, dans l'ordre, sans décision humaine
    expect(runner.requests.map((r) => r.command)).toEqual(['whoami /all', 'ipconfig /all'])
    // Aucune proposition n'est restée « en attente » (aucun bouton à présenter) : elles passent à running puis done
    const propositions = events.flatMap((e) => (e.type === 'proposal' ? [e.proposal.status] : []))
    expect(propositions).not.toContain('pending')
    expect(propositions.filter((s) => s === 'done')).toHaveLength(2)
    expect(events.some((e) => e.type === 'exec')).toBe(true)

    const conversation = await json<Conversation>('GET', `/api/brain/conversations/${id}`)
    expect(conversation.messages.at(-1)?.content).toBe('Fait : utilisateur et réseau relevés.')
    expect(conversation.messages.filter((m) => m.proposal?.status === 'done')).toHaveLength(2)
    expect(events.at(-1)).toEqual({ type: 'done' })

    // L'invite du modèle portait les consignes du mode auto, l'outil était disponible
    expect(provider.calls[0]?.messages[0]?.content).toContain('## Mode auto')
    expect(provider.calls[0]?.tools?.length).toBe(1)
    // Le journal marque le lancement du mode auto
    expect((await journal('ai')).some((e) => e.title.startsWith('Mode auto lancé :'))).toBe(true)
  })

  it('s’arrête à la limite de commandes et le dit', async () => {
    provider.script = Array.from({ length: 25 }, () => propose('whoami /all'))
    const { id } = await send('continue sans fin')
    expect(runner.requests).toHaveLength(20)
    const conversation = await json<Conversation>('GET', `/api/brain/conversations/${id}`)
    expect(conversation.messages.at(-1)?.content).toMatch(/20 commandes.*par sécurité/)
  })

  it('ne lance jamais seule une commande destructrice : elle reste refusée, le modèle doit faire autrement', async () => {
    provider.script = [propose('Remove-Item notes.txt'), conclut('Je ne peux pas supprimer ce fichier sans ton déblocage.')]
    const { events } = await send('supprime notes.txt')
    expect(runner.requests).toEqual([])
    const refusee = events.find((e) => e.type === 'proposal' && e.proposal.status === 'refused')
    expect(refusee).toBeDefined()
    // Le modèle reçoit le refus et conclut sans rien exécuter
    expect(events.at(-2)).toMatchObject({ type: 'message' })
  })

  it('ne lance jamais seule un scan hors périmètre : refusé comme d’habitude', async () => {
    provider.script = [propose('nmap -Pn -sV --top-ports 100 labo.test'), conclut('Cible hors périmètre, déclare-la d’abord.')]
    const { events } = await send('scanne labo.test')
    expect(runner.requests).toEqual([])
    expect(events.some((e) => e.type === 'proposal' && e.proposal.status === 'refused')).toBe(true)
  })

  it('full cyber coupé : pas d’auto, la commande attend ta décision comme avant', async () => {
    await call('PUT', '/api/settings', { fullCyber: false, autoRun: true })
    provider.script = [propose('whoami /all')]
    const { events } = await send('relève l’utilisateur')
    expect(runner.requests).toEqual([])
    const pending = events.find((e) => e.type === 'proposal' && e.proposal.status === 'pending')
    expect(pending).toBeDefined()
    expect(provider.calls.at(-1)?.messages[0]?.content).not.toContain('## Mode auto')
  })

  it('auto coupé mais full cyber actif : la commande attend aussi ta décision', async () => {
    await call('PUT', '/api/settings', { fullCyber: true, autoRun: false })
    provider.script = [propose('whoami /all')]
    const { events } = await send('relève l’utilisateur')
    expect(runner.requests).toEqual([])
    expect(events.some((e) => e.type === 'proposal' && e.proposal.status === 'pending')).toBe(true)
  })
})
