/** Tests unitaires : décodage, garde de l'API, journal, réglages, consignes du cerveau, statistiques. */
import fs from 'node:fs'
import type { IncomingMessage } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { refusalText, toolResultText, unverifiedValues } from '../../server/brain/prompt.ts'
import { toTurns } from '../../server/brain/brain.ts'
import { defaultSettings, loadConfig, ollamaUrlFromEnv } from '../../server/config.ts'
import { createErrorTidier, createLineDecoder, decodeLine } from '../../server/engine/decoder.ts'
import { buildScript, engineEnv } from '../../server/engine/runner.ts'
import { checkRequest } from '../../server/http/guard.ts'
import { Journal } from '../../server/journal.ts'
import { dayStats } from '../../server/status.ts'
import { ScopeStore, SettingsStore } from '../../server/stores.ts'
import { settingsPatch, scopeInput, previewInput, runInput } from '../../shared/schemas.ts'
import type { Conversation } from '../../shared/types.ts'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'promethee-test-'))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

// Les 128 caractères hauts de la page de codes 850, tels que PowerShell les renvoie.
const CP850 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0'

describe('décodage de la sortie', () => {
  it('décode l’UTF-8 valide tel quel, et le reste avec la table OEM', () => {
    expect(CP850).toHaveLength(128)
    expect(decodeLine(Buffer.from('accès « réseau »', 'utf8'), CP850)).toBe('accès « réseau »')
    expect(decodeLine(Buffer.from([0x70, 0x72, 0x6f, 0x70, 0x72, 0x65, 0x20, 0x85, 0x20, 0x6c, 0x61]), CP850)).toBe('propre à la')
    expect(decodeLine(Buffer.from('ascii', 'ascii'), null)).toBe('ascii')
  })

  it('reconstitue les lignes coupées entre deux morceaux', () => {
    const decoder = createLineDecoder(CP850)
    const bytes = Buffer.from('première ligne\r\nseconde ligne\nfin sans retour', 'utf8')
    let out = ''
    for (let i = 0; i < bytes.length; i += 5) out += decoder.push(bytes.subarray(i, i + 5))
    expect(out).toBe('première ligne\nseconde ligne\n')
    expect(decoder.flush()).toBe('fin sans retour')
    expect(decoder.flush()).toBe('')
  })

  it('allège les erreurs de PowerShell', () => {
    const tidy = createErrorTidier()
    const raw = ["Get-Item : Impossible de trouver le chemin d'accès « C:\\x », car il n'existe pas.", 'Au caractère Ligne:4 : 1', '+ Get-Item C:\\x', '+ ~~~~~~~~~~~~', '    + CategoryInfo          : ObjectNotFound: (C:\\x:String) [Get-Item], ItemNotFoundException', '    + FullyQualifiedErrorId : PathNotFound,Microsoft.PowerShell.Commands.GetItemCommand', 'ligne suivante', ''].join('\n')
    expect(tidy(raw)).toBe("Get-Item : Impossible de trouver le chemin d'accès « C:\\x », car il n'existe pas.\nligne suivante\n")
  })
})

describe('script d’exécution', () => {
  it('charge les modules puis passe en mode contraint avant la commande', () => {
    const script = buildScript({ command: 'Get-NetTCPConnection', modules: ['NetTCPIP', "mauvais'; Remove-Item x"], constrained: true }).split('\n')
    const importAt = script.findIndex((l) => l.includes("Import-Module -Name 'NetTCPIP'"))
    const lockAt = script.findIndex((l) => l.includes('ConstrainedLanguage'))
    const commandAt = script.indexOf('Get-NetTCPConnection')
    expect(importAt).toBeGreaterThan(-1)
    expect(importAt).toBeLessThan(lockAt)
    expect(lockAt).toBeLessThan(commandAt)
    expect(script.join('\n')).not.toContain('mauvais')
    expect(buildScript({ command: 'x', modules: [], constrained: false })).not.toContain('ConstrainedLanguage')
    // « exit » dans le bloc couperait la mise en forme des tableaux : il n'y figure pas.
    expect(script.some((l) => /^\s*exit\b|\{ exit /.test(l))).toBe(false)
  })

  it('place les dossiers de Windows en tête du PATH', () => {
    const env = engineEnv({ SystemRoot: 'C:\\Windows', Path: 'C:\\Outils;C:\\Windows\\System32' })
    expect(env.PATH?.split(';')[0]).toBe('C:\\Windows\\System32')
    expect(env.PATH?.split(';').filter((p) => p.toLowerCase() === 'c:\\windows\\system32')).toHaveLength(1)
    expect(env.PATH).toContain('C:\\Outils')
    expect(env.Path).toBeUndefined()
  })
})

describe('garde de l’API', () => {
  const guard = { port: 4317, dev: false, token: 'a'.repeat(48) }
  const req = (headers: Record<string, string>, method = 'GET'): IncomingMessage => ({ headers, method }) as unknown as IncomingMessage
  const ok = { host: '127.0.0.1:4317', 'x-promethee-token': guard.token }

  it('accepte l’interface elle-même', () => {
    expect(checkRequest(req(ok), '/api/status', guard)).toEqual({ ok: true })
    expect(checkRequest(req({ ...ok, host: 'localhost:4317', origin: 'http://localhost:4317' }), '/api/status', guard)).toEqual({ ok: true })
    expect(checkRequest(req({ host: '127.0.0.1:4317' }), '/', guard)).toEqual({ ok: true })
  })

  it('refuse un autre hôte (DNS rebinding), une autre origine, un autre site', () => {
    expect(checkRequest(req({ ...ok, host: 'evil.test:4317' }), '/api/status', guard)).toMatchObject({ ok: false, code: 'bad_host' })
    expect(checkRequest(req({ ...ok, host: '127.0.0.1:9999' }), '/api/status', guard)).toMatchObject({ ok: false, code: 'bad_host' })
    expect(checkRequest(req({ ...ok, origin: 'http://evil.test' }), '/api/status', guard)).toMatchObject({ ok: false, code: 'bad_origin' })
    expect(checkRequest(req({ ...ok, origin: 'http://127.0.0.1:5173' }), '/api/status', guard)).toMatchObject({ ok: false, code: 'bad_origin' })
    expect(checkRequest(req({ ...ok, 'sec-fetch-site': 'cross-site' }), '/api/status', guard)).toMatchObject({ ok: false, code: 'cross_site' })
  })

  it('exige le jeton partout sauf sur la route qui le délivre', () => {
    expect(checkRequest(req({ host: '127.0.0.1:4317' }), '/api/status', guard)).toMatchObject({ ok: false, code: 'bad_token' })
    expect(checkRequest(req({ host: '127.0.0.1:4317', 'x-promethee-token': 'b'.repeat(48) }), '/api/engine/run', guard)).toMatchObject({ ok: false, code: 'bad_token' })
    expect(checkRequest(req({ host: '127.0.0.1:4317' }), '/api/session', guard)).toEqual({ ok: true })
    expect(checkRequest(req({ host: '127.0.0.1:4317', 'sec-fetch-site': 'same-site' }), '/api/session', guard)).toMatchObject({ ok: false, code: 'cross_site' })
    expect(checkRequest(req({ host: '127.0.0.1:4317' }, 'POST'), '/api/session', guard)).toMatchObject({ ok: false })
  })

  it('n’ouvre l’origine de développement qu’en mode développement', () => {
    const dev = { ...guard, dev: true }
    expect(checkRequest(req({ ...ok, host: '127.0.0.1:5173', origin: 'http://127.0.0.1:5173' }), '/api/status', dev)).toEqual({ ok: true })
  })
})

describe('journal', () => {
  it('ajoute, filtre, pagine et relit le fichier', () => {
    const file = path.join(tmp, 'journal.jsonl')
    const journal = new Journal(file)
    journal.add({ kind: 'command', outcome: 'ok', title: 'Get-Date', data: { command: 'Get-Date' } })
    journal.add({ kind: 'refusal', outcome: 'refused', title: 'Remove-Item x', detail: 'destructrice' })
    const third = journal.add({ kind: 'audit', outcome: 'ok', title: 'TLS · labo.test' })
    expect(journal.query().map((e) => e.title)).toEqual(['TLS · labo.test', 'Remove-Item x', 'Get-Date'])
    expect(journal.query({ kind: 'refusal' })).toHaveLength(1)
    expect(journal.query({ q: 'destruc' })).toHaveLength(1)
    expect(journal.query({ before: third.id }).map((e) => e.kind)).toEqual(['refusal', 'command'])
    fs.appendFileSync(file, 'ligne abîmée\n')
    const reread = new Journal(file)
    expect(reread.size).toBe(3)
    expect(reread.exportText().split('\n')).toHaveLength(3)
  })
})

describe('réglages et périmètre', () => {
  const config = loadConfig({ SystemRoot: 'C:\\Windows' }, { home: tmp, dataDir: tmp })

  it('enregistre et relit les réglages', () => {
    const file = path.join(tmp, 'reglages.json')
    const store = new SettingsStore(file, defaultSettings(config))
    expect(store.get().engine).toMatchObject({ constrainedLanguage: true, confirmRead: true, timeoutSec: 120 })
    store.patch({ engine: { timeoutSec: 30 }, allowlist: { unlocked: ['remove-item'] } })
    const again = new SettingsStore(file, defaultSettings(config))
    expect(again.get().engine.timeoutSec).toBe(30)
    expect(again.get().engine.confirmRead).toBe(true)
    expect(again.get().allowlist.unlocked).toEqual(['remove-item'])
  })

  it('refuse un dossier autorisé inexistant, relatif, réseau, ou un lecteur entier', () => {
    const store = new SettingsStore(null, defaultSettings(config))
    for (const root of [path.join(tmp, 'absent'), 'relatif\\dossier', '\\\\serveur\\partage', 'C:\\']) expect(() => store.patch({ engine: { roots: [root] } }), root).toThrow()
    expect(store.patch({ engine: { roots: [tmp] } }).engine.roots).toEqual([path.win32.resolve(tmp)])
  })

  it('valide les données d’entrée', () => {
    expect(settingsPatch.safeParse({ engine: { timeoutSec: 9999 } }).success).toBe(false)
    expect(settingsPatch.safeParse({ ollama: { baseUrl: 'file:///etc/passwd' } }).success).toBe(false)
    expect(settingsPatch.safeParse({ allowlist: { custom: [{ name: 'cargo; rm -rf', level: 'read' }] } }).success).toBe(false)
    expect(previewInput.safeParse({ command: '' }).success).toBe(false)
    expect(previewInput.safeParse({ command: 'x'.repeat(4001) }).success).toBe(false)
    expect(runInput.safeParse({ ticket: 'a'.repeat(32), confirm: false }).success).toBe(false)
    expect(runInput.safeParse({ ticket: 'a'.repeat(32), confirm: true }).success).toBe(true)
  })

  it('exige l’attestation pour déclarer une cible, et refuse les plages', () => {
    expect(scopeInput.safeParse({ host: 'labo.test', attest: false }).success).toBe(false)
    expect(scopeInput.safeParse({ host: '10.0.0.0/24', attest: true }).success).toBe(false)
    expect(scopeInput.safeParse({ host: 'Labo.Test', attest: true }).data?.host).toBe('labo.test')
    const scope = new ScopeStore(path.join(tmp, 'perimetre.json'))
    const target = scope.add({ host: 'labo.test', note: 'mon labo', includeSubdomains: true, attest: true })
    expect(() => scope.add({ host: 'labo.test', note: '', includeSubdomains: false, attest: true })).toThrow(/déjà/)
    expect(() => scope.add({ host: '127.0.0.1', note: '', includeSubdomains: false, attest: true })).toThrow(/toujours autorisée/)
    expect(new ScopeStore(path.join(tmp, 'perimetre.json')).list()).toHaveLength(1)
    scope.remove(target.id)
    expect(scope.list()).toHaveLength(0)
  })

  it('reprend la règle de la TUI pour l’adresse d’Ollama', () => {
    expect(ollamaUrlFromEnv({})).toBe('http://127.0.0.1:11434')
    expect(ollamaUrlFromEnv({ OLLAMA_HOST: '0.0.0.0' })).toBe('http://127.0.0.1:11434')
    expect(ollamaUrlFromEnv({ OLLAMA_HOST: 'http://192.168.1.5:8080/' })).toBe('http://192.168.1.5:8080')
  })
})

describe('cerveau : consignes et contrôles', () => {
  it('signale les adresses et les ports absents des sorties de commandes', () => {
    const output = '0.0.0.0  135\n0.0.0.0  445\n127.0.0.1  11434'
    expect(unverifiedValues('Les ports 135, 445 et 11434 écoutent sur 127.0.0.1.', output)).toEqual([])
    expect(unverifiedValues('Les ports 19444 et 19445 sont ouverts sur 10.0.0.9.', output)).toEqual(['19444', '19445', '10.0.0.9'])
  })

  it('résume une sortie trop longue en gardant le début et la fin', () => {
    const text = toolResultText({ exitCode: 0, durationMs: 5, cancelled: false, timedOut: false, truncated: false, output: `DEBUT${'x'.repeat(6000)}FIN` })
    expect(text.startsWith('Code de sortie : 0\nDEBUT')).toBe(true)
    expect(text.endsWith('FIN')).toBe(true)
    expect(text).toContain('caractères coupés')
    expect(text.length).toBeLessThan(3600)
    expect(toolResultText({ exitCode: null, durationMs: 5, cancelled: true, timedOut: false, truncated: false, output: '' })).toContain('annulée')
  })

  it('transmet au modèle les refus et les résultats sous forme de réponses d’outil', () => {
    const verdict = { level: 'denied' as const, reasons: [{ code: 'destructive', message: 'Remove-Item est refusée.', severity: 'block' as const }], commands: [], writes: [], network: [] }
    expect(refusalText(verdict)).toContain('Remove-Item est refusée.')
    const conversation: Conversation = {
      id: '0'.repeat(16), title: 't', model: 'm', createdAt: '', updatedAt: '',
      messages: [
        { id: '1', role: 'user', content: 'supprime x', at: '' },
        { id: '2', role: 'assistant', content: '', at: '', proposal: { id: 'p', command: 'Remove-Item x', explanation: 'supprime', verdict, status: 'refused', ticket: null } },
        { id: '3', role: 'assistant', content: 'Je ne peux pas.', at: '' },
      ],
    }
    const turns = toTurns(conversation)
    expect(turns.map((t) => t.role)).toEqual(['user', 'assistant', 'tool', 'assistant'])
    expect(turns[1]?.toolCalls?.[0]?.arguments).toEqual({ commande: 'Remove-Item x', explication: 'supprime' })
    expect(turns[2]?.content).toContain("n'a PAS été exécutée")
  })
})

describe('statistiques du tableau de bord', () => {
  it('compte par jour les commandes exécutées, en échec et refusées', () => {
    const now = new Date('2026-11-12T15:00:00')
    const at = (daysAgo: number): string => new Date(now.getTime() - daysAgo * 86_400_000).toISOString()
    const days = dayStats(
      [
        { id: '1', at: at(0), kind: 'command', outcome: 'ok', title: '' },
        { id: '2', at: at(0), kind: 'command', outcome: 'error', title: '' },
        { id: '3', at: at(0), kind: 'refusal', outcome: 'refused', title: '' },
        { id: '4', at: at(1), kind: 'command', outcome: 'cancelled', title: '' },
        { id: '5', at: at(1), kind: 'audit', outcome: 'ok', title: '' },
        { id: '6', at: at(40), kind: 'command', outcome: 'ok', title: '' },
      ],
      now,
    )
    expect(days).toHaveLength(14)
    expect(days[13]).toMatchObject({ executed: 1, failed: 1, refused: 1 })
    // La commande annulée la veille n'est ni exécutée ni en échec
    expect(days[12]).toMatchObject({ executed: 0, failed: 0, refused: 0 })
    expect(days.reduce((n, d) => n + d.executed + d.failed + d.refused, 0)).toBe(3)
  })
})
