/**
 * Pièces jointes d'un message : de longs textes collés, rangés hors du champ (comme ChatGPT). Leur contenu est donné au
 * modèle à la suite du texte tapé, sous un en-tête qui les nomme, et le message enregistré les garde pour l'historique.
 */
import fs from 'node:fs'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, type App } from '../../server/app.ts'
import { toTurns, userText } from '../../server/brain/brain.ts'
import { loadConfig } from '../../server/config.ts'
import { MAX_MESSAGE_CHARS, sendInput } from '../../shared/schemas.ts'
import type { BrainEvent, ChatMessage, Conversation } from '../../shared/types.ts'
import { FakeProvider, FakeRunner, FixtureAnalyzer, PROBE } from './helpers.ts'

const windows = process.platform === 'win32'
const TOKEN = 'j'.repeat(48)
const at = '2026-11-15T10:00:00.000Z'
const msg = (over: Partial<ChatMessage>): ChatMessage => ({ id: 'u1', role: 'user', content: '', at, ...over })

describe('texte envoyé au modèle', () => {
  it('ajoute chaque pièce jointe sous un en-tête, après le texte tapé', () => {
    expect(userText(msg({ content: 'Analyse ce log' }))).toBe('Analyse ce log')
    expect(userText(msg({ content: 'Analyse ce log', attachments: [{ name: 'log.txt', text: 'ligne 1\nligne 2' }] }))).toBe('Analyse ce log\n\n[Fichier joint : log.txt]\nligne 1\nligne 2')
    // Sans texte tapé : seulement les pièces jointes, l'une après l'autre
    expect(userText(msg({ content: '   ', attachments: [{ name: 'a.txt', text: 'AAA' }, { name: 'b.txt', text: 'BBB' }] }))).toBe('[Fichier joint : a.txt]\nAAA\n\n[Fichier joint : b.txt]\nBBB')
  })

  it('les pièces jointes passent dans le tour utilisateur de l’historique', () => {
    const conv = { id: 'c', title: 't', model: 'm', createdAt: at, updatedAt: at, messages: [msg({ content: 'tiens', attachments: [{ name: 'gros.txt', text: 'X'.repeat(50) }] })] } as Conversation
    const turns = toTurns(conv)
    expect(turns).toHaveLength(1)
    expect(turns[0]).toMatchObject({ role: 'user' })
    expect(turns[0]?.content).toBe(`tiens\n\n[Fichier joint : gros.txt]\n${'X'.repeat(50)}`)
  })
})

describe('validation de l’entrée', () => {
  it('refuse un message vide, accepte texte seul ou pièce jointe seule, et borne la taille', () => {
    expect(sendInput.safeParse({ text: '   ' }).success).toBe(false)
    expect(sendInput.safeParse({}).success).toBe(false)
    expect(sendInput.safeParse({ text: 'salut' }).success).toBe(true)
    expect(sendInput.safeParse({ text: '', attachments: [{ name: 'a.txt', text: 'du texte' }] }).success).toBe(true)
    expect(sendInput.safeParse({ attachments: Array.from({ length: 7 }, () => ({ name: 'a.txt', text: 'x' })) }).success).toBe(false)
    expect(sendInput.safeParse({ text: 'a'.repeat(MAX_MESSAGE_CHARS - 5), attachments: [{ name: 'a.txt', text: 'bbbbbb' }] }).success).toBe(false)
    expect(sendInput.safeParse({ text: 'a'.repeat(100), attachments: [{ name: 'a.txt', text: 'b'.repeat(MAX_MESSAGE_CHARS - 100) }] }).success).toBe(true)
  })
})

describe.skipIf(!windows)('un tour avec pièce jointe', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'promethee-piece-'))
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
  beforeEach(() => {
    provider.calls.length = 0
    provider.script = []
    provider.route = 'explication'
  })

  const call = (method: string, url: string, body?: unknown): Promise<Response> =>
    fetch(base + url, { method, headers: { 'X-Promethee-Token': TOKEN, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const json = async <T>(method: string, url: string, body?: unknown): Promise<T> => (await (await call(method, url, body)).json()) as T

  it('donne le texte collé au modèle, le garde sur le message, et titre la conversation', async () => {
    provider.script = [[{ type: 'token', text: 'Dans ce log, deux erreurs 500.' }]]
    const { id } = await json<Conversation>('POST', '/api/brain/conversations', {})
    const gros = 'ERREUR 500 sur /api/x\n'.repeat(120)
    const res = await call('POST', `/api/brain/conversations/${id}/send`, { text: 'analyse ce log', attachments: [{ name: 'serveur.log', text: gros }] })
    expect(res.status).toBe(200)
    const events = (await res.text()).trim().split('\n').map((l) => JSON.parse(l) as BrainEvent)

    // Le message utilisateur rendu à l'interface porte la pièce jointe
    const envoye = events.find((e) => e.type === 'message' && e.message.role === 'user')
    expect(envoye?.type === 'message' && envoye.message.attachments).toEqual([{ name: 'serveur.log', text: gros }])

    // Le modèle a reçu le texte collé sous son en-tête, après la question
    const dernierTour = provider.calls.at(-1)?.messages.at(-1)
    expect(dernierTour?.role).toBe('user')
    expect(dernierTour?.content).toContain('analyse ce log')
    expect(dernierTour?.content).toContain('[Fichier joint : serveur.log]')
    expect(dernierTour?.content).toContain('ERREUR 500 sur /api/x')

    const conversation = await json<Conversation>('GET', `/api/brain/conversations/${id}`)
    expect(conversation.title).toBe('analyse ce log')
    expect(conversation.messages[0]?.attachments).toHaveLength(1)
  })

  it('sans texte tapé, la pièce jointe seule suffit et donne le titre', async () => {
    provider.script = [[{ type: 'token', text: 'Résumé du texte.' }]]
    const { id } = await json<Conversation>('POST', '/api/brain/conversations', {})
    const res = await call('POST', `/api/brain/conversations/${id}/send`, { text: '', attachments: [{ name: 'Texte collé.txt', text: 'Contenu '.repeat(300) }] })
    expect(res.status).toBe(200)
    await res.text()
    const conversation = await json<Conversation>('GET', `/api/brain/conversations/${id}`)
    expect(conversation.title).toBe('Texte collé.txt')
    expect(conversation.messages[0]?.content).toBe('')
    expect(conversation.messages[0]?.attachments?.[0]?.name).toBe('Texte collé.txt')
  })

  it('un message tout à fait vide est refusé', async () => {
    const { id } = await json<Conversation>('POST', '/api/brain/conversations', {})
    const res = await call('POST', `/api/brain/conversations/${id}/send`, { text: '  ' })
    expect(res.status).toBe(400)
  })
})
