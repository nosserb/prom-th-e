/** Tests des modules d'audit : analyseurs purs, puis vrais modules contre un serveur web local de test. */
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CONFIG_CHECKS, configModule, entropy, filesModule, inspectFile, parseRows, scanSecrets } from '../../server/audits/modules/local.ts'
import { analyzeCertificate, classifyPorts, parsePorts, portsModule } from '../../server/audits/modules/network.ts'
import { PROBES, analyzeHeaders, analyzeHtml, exposureModule, headersModule, webModule } from '../../server/audits/modules/web.ts'
import type { TlsInfo } from '../../server/audits/net.ts'
import { ouLeTestAPorte } from '../../server/audits/registry.ts'
import { parseHost, parseUrl, resteACorriger, type AuditContext } from '../../server/audits/types.ts'
import type { Engine } from '../../server/engine/engine.ts'
import { isLoopback } from '../../server/engine/paths.ts'

const severities = (out: { findings: { severity: string; title: string }[] }): string[] => out.findings.map((f) => `${f.severity}:${f.title}`)

describe('entrées des modules', () => {
  it('accepte un hôte, une URL ou un hôte avec port', () => {
    expect(parseHost('Exemple.FR')).toEqual({ host: 'exemple.fr', port: null })
    expect(parseHost('https://exemple.fr:8443/chemin')).toEqual({ host: 'exemple.fr', port: 8443 })
    expect(parseHost('exemple.fr:8443')).toEqual({ host: 'exemple.fr', port: 8443 })
    expect(parseHost('127.0.0.1')).toEqual({ host: '127.0.0.1', port: null })
  })

  it('refuse les plages, les masques et les adresses vides', () => {
    for (const bad of ['', '10.0.0.0/24', '10.0.0.1-50', '*.exemple.fr', 'exemple.fr:99999']) expect(() => parseHost(bad), bad).toThrow()
    for (const bad of ['', 'ftp://exemple.fr', 'https://utilisateur:secret@exemple.fr']) expect(() => parseUrl(bad), bad).toThrow()
    expect(parseUrl('exemple.fr').href).toBe('https://exemple.fr/')
  })
})

describe('en-têtes HTTP', () => {
  const good = {
    'strict-transport-security': 'max-age=31536000; includeSubDomains',
    'content-security-policy': "default-src 'self'; frame-ancestors 'none'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  }

  it('ne relève rien sur un site bien configuré', () => {
    const out = analyzeHeaders(good, ['session=abc; Path=/; Secure; HttpOnly; SameSite=Lax'], true)
    expect(out.findings).toEqual([])
    expect(out.summary).toBe(`Rien à corriger sur ${out.checks.length} vérifications.`)
  })

  it('relève chaque en-tête manquant avec sa gravité', () => {
    const out = analyzeHeaders({ server: 'nginx/1.24.0' }, ['session=abc; Path=/'], true)
    expect(severities(out)).toEqual([
      'medium:HSTS absent',
      'medium:Content-Security-Policy absente',
      'medium:Page encadrable par un autre site',
      'low:X-Content-Type-Options absent',
      'low:Referrer-Policy absente',
      'low:Version divulguée par l’en-tête server',
      'medium:Cookie « session » mal protégé',
    ])
  })

  it('repère une CSP permissive, un HSTS court et un CORS ouvert avec identifiants', () => {
    const out = analyzeHeaders({ ...good, 'strict-transport-security': 'max-age=600', 'content-security-policy': "default-src 'self' 'unsafe-inline'", 'x-frame-options': 'DENY', 'access-control-allow-origin': '*', 'access-control-allow-credentials': 'true' }, [], true)
    expect(severities(out)).toEqual(['low:HSTS trop court', 'low:CSP permissive', 'high:CORS ouvert avec identifiants'])
    // unsafe-inline limité aux styles : la protection des scripts reste entière.
    expect(analyzeHeaders({ ...good, 'content-security-policy': "default-src 'self'; style-src-attr 'unsafe-inline'; frame-ancestors 'none'" }, [], true).findings).toEqual([])
  })

  it('ne réclame pas HSTS sur une page HTTP', () => {
    expect(analyzeHeaders(good, [], false).checks.find((c) => c.label === 'Strict-Transport-Security')?.status).toBe('skip')
  })
})

describe('page web', () => {
  it('repère le contenu mixte, les formulaires en clair et le listage de répertoire', () => {
    expect(analyzeHtml('<script src="http://cdn.test/a.js"></script><img src="https://ok.test/a.png">', true).map((f) => f.title)).toEqual(['Contenu mixte'])
    expect(analyzeHtml('<form action="http://site.test/login"><input type="password"></form>', false).map((f) => f.severity)).toEqual(['high', 'high'])
    expect(analyzeHtml('<title>Index of /sauvegardes</title>', true).map((f) => f.title)).toEqual(['Listage de répertoire activé'])
    expect(analyzeHtml('<p>Bonjour</p>', true)).toEqual([])
  })
})

describe('ports', () => {
  it('lit une liste de ports et refuse au-delà de 64', () => {
    expect(parsePorts('22, 80;443 8000-8002', 'Ports')).toEqual([22, 80, 443, 8000, 8001, 8002])
    expect(parsePorts('', 'Ports')).toEqual([])
    for (const bad of ['0', '70000', 'abc', '90-80', '1-200']) expect(() => parsePorts(bad, 'Ports'), bad).toThrow()
  })

  it('signale les ports ouverts absents de la liste attendue', () => {
    const out = classifyPorts([{ port: 22, state: 'open' }, { port: 80, state: 'open' }, { port: 443, state: 'closed' }, { port: 3389, state: 'open' }], [80, 443])
    expect(severities(out)).toEqual(['medium:Port 22 ouvert sans être attendu', 'high:Port 3389 ouvert sans être attendu', 'info:Port 443 attendu mais injoignable'])
    expect(out.summary).toBe('3 ports ouverts sur 4 testés, 2 inattendus.')
  })

  it('sans liste attendue, ne signale que les services risqués', () => {
    const out = classifyPorts([{ port: 443, state: 'open' }, { port: 445, state: 'open' }, { port: 9, state: 'filtered' }], [])
    expect(severities(out)).toEqual(['medium:SMB exposé (port 445)'])
  })

  it('sur cette machine, un service à risque est dit « ouvert », jamais « exposé » ni « joignable depuis l’extérieur » (relecture D)', () => {
    const out = classifyPorts([{ port: 445, state: 'open' }, { port: 11434, state: 'open' }, { port: 443, state: 'open' }], [], true)
    expect(severities(out)).toEqual(['medium:SMB ouvert (port 445)', 'medium:Ollama ouvert (port 11434)'])
    for (const f of out.findings) {
      expect(`${f.title} ${f.detail}`).not.toMatch(/exposé|extérieur/)
      expect(f.detail).toContain('ne dit pas s’il l’est')
      expect(f.recommendation).toContain('Get-NetTCPConnection')
    }
  })
})

describe('mots des résumés et du rapport', () => {
  it('un seul nom pour un constat, « rien à corriger » à zéro (D2)', () => {
    expect([0, 1, 3].map(resteACorriger)).toEqual(['rien à corriger', '1 constat à corriger', '3 constats à corriger'])
  })

  it('le rapport exporté ne dit « cible déclarée » que pour une cible qui l’a été', () => {
    const avec = (input: 'target' | 'url' | 'path' | 'none') => ({ info: { input } }) as Parameters<typeof ouLeTestAPorte>[1]
    expect(ouLeTestAPorte('exemple.fr', avec('target'))).toBe('sur une cible déclarée dans le périmètre autorisé')
    expect(ouLeTestAPorte('https://exemple.fr', avec('url'))).toBe('sur une cible déclarée dans le périmètre autorisé')
    for (const local of ['127.0.0.1', 'localhost:8443', 'http://127.0.0.1:4317']) expect(ouLeTestAPorte(local, avec(local.startsWith('http') ? 'url' : 'target')), local).toBe('sur cette machine')
    expect(ouLeTestAPorte('Cette machine', avec('none'))).toBe('sur cette machine')
    expect(ouLeTestAPorte(String.raw`C:\Users\toi\Documents`, avec('path'))).toBe('sur des fichiers des dossiers autorisés de cette machine')
  })
})

describe('certificat TLS', () => {
  const now = new Date('2026-11-12T12:00:00Z')
  const cert = (over: Partial<TlsInfo> = {}): TlsInfo => ({
    protocol: 'TLSv1.3', cipher: 'TLS_AES_256_GCM_SHA384', authorized: true, authorizationError: null, subject: 'exemple.fr', issuer: "Let's Encrypt",
    validFrom: 'Oct  1 00:00:00 2026 GMT', validTo: 'Mar  1 00:00:00 2027 GMT', altNames: ['exemple.fr', '*.exemple.fr'], keyBits: 2048, selfSigned: false, ...over,
  })

  it('accepte un certificat valide, y compris pour un sous-domaine couvert par un joker', () => {
    expect(analyzeCertificate(cert(), 'exemple.fr', now).findings).toEqual([])
    expect(analyzeCertificate(cert(), 'www.exemple.fr', now).findings).toEqual([])
    expect(analyzeCertificate(cert({ keyBits: 256 }), 'exemple.fr', now).findings).toEqual([])
  })

  it('relève expiration, nom non couvert, auto-signature et clé courte', () => {
    expect(severities(analyzeCertificate(cert({ validTo: 'Nov  1 00:00:00 2026 GMT' }), 'exemple.fr', now))).toEqual(['critical:Certificat expiré'])
    expect(severities(analyzeCertificate(cert({ validTo: 'Nov 20 00:00:00 2026 GMT' }), 'exemple.fr', now))).toEqual(['high:Certificat sur le point d’expirer'])
    expect(severities(analyzeCertificate(cert(), 'a.b.exemple.fr', now))).toEqual(['high:Le certificat ne couvre pas ce nom'])
    expect(severities(analyzeCertificate(cert({ selfSigned: true, authorized: false }), 'exemple.fr', now))).toEqual(['high:Certificat auto-signé'])
    expect(severities(analyzeCertificate(cert({ keyBits: 1024 }), 'exemple.fr', now))).toEqual(['high:Clé du certificat trop courte'])
    expect(severities(analyzeCertificate(cert({ cipher: 'DES-CBC3-SHA' }), 'exemple.fr', now))).toEqual(['medium:Suite de chiffrement faible'])
  })
})

describe('configuration de la machine', () => {
  const now = new Date('2026-11-12T12:00:00Z')
  const judge = (label: string, output: string) => {
    const check = CONFIG_CHECKS.find((c) => c.label === label)
    if (!check) throw new Error(label)
    return check.judge(parseRows(output), output, now)
  }

  it('lit le JSON de ConvertTo-Json, objet seul ou tableau', () => {
    expect(parseRows('{"Name":"Domain","Enabled":1}')).toEqual([{ Name: 'Domain', Enabled: 1 }])
    expect(parseRows('AVERTISSEMENT : bruit\n[{"a":1},{"a":2}]')).toHaveLength(2)
    expect(parseRows('pas de json')).toEqual([])
  })

  it('une sortie vide, [] ou sans JSON n’est jamais « conforme » et ne crée aucun constat : « non vérifié », avec ce qui manque (relecture D, groupe A)', () => {
    const manque: Record<string, string> = {
      'Pare-feu Windows': 'aucun profil lu dans la sortie',
      'Antivirus Defender': 'état de la protection en temps réel non lu dans la sortie',
      'Contrôle de compte (UAC)': 'EnableLUA non lu dans la sortie',
      'Bureau à distance (RDP)': 'fDenyTSConnections non lu dans la sortie',
      'Partage SMB': 'état de SMBv1 non lu dans la sortie',
      'Comptes locaux': 'aucun compte lu dans la sortie',
      'Services en écoute': 'aucun port en écoute lu dans la sortie',
      'Dernière mise à jour': 'date du dernier correctif illisible',
      'Politique d’exécution PowerShell': 'politique non lue dans la sortie',
    }
    // Chaque vérification de η a sa ligne : une vérification ajoutée sans elle fait échouer ce test.
    expect(Object.keys(manque).sort()).toEqual(CONFIG_CHECKS.map((c) => c.label).sort())
    for (const [label, valeur] of Object.entries(manque)) {
      for (const sortie of ['', '[]', 'pas de json']) {
        const juge = judge(label, sortie)
        expect(juge.check, `${label} ← « ${sortie} »`).toEqual({ status: 'skip', value: valeur })
        expect(juge.findings, `${label} ← « ${sortie} »`).toEqual([])
      }
    }
    // Un objet sans le champ qui décide : rien lu non plus. Defender n’affirme pas « temps réel désactivé ».
    expect(judge('Antivirus Defender', '{"AntivirusSignatureAge":3}')).toEqual({ check: { status: 'skip', value: 'état de la protection en temps réel non lu dans la sortie' }, findings: [] })
    expect(judge('Comptes locaux', '[{"Name":"moi"}]').check.status).toBe('skip')
    // Un champ secondaire absent est dit non lu, sans constat.
    const sansAge = judge('Antivirus Defender', '{"RealTimeProtectionEnabled":true,"IsTamperProtected":true}')
    expect(sansAge).toEqual({ check: { status: 'pass', value: 'temps réel actif · âge des signatures non lu' }, findings: [] })
  })

  it('dans le résumé, une vérification sautée est « non vérifiée », sans en donner une cause qu’on n’a pas lue', async () => {
    const engine = { runRead: async () => ({ exitCode: 0, output: '' }) } as unknown as Engine
    const out = await configModule.run({}, { progress: () => undefined, engine, roots: [], home: '', now: new Date('2026-11-12T12:00:00Z'), inScope: () => false })
    expect(out.findings).toEqual([])
    expect(out.checks.every((c) => c.status === 'skip')).toBe(true)
    expect(out.summary).toMatch(new RegExp(`^Rien à corriger .*, ${CONFIG_CHECKS.length} non vérifiés\\.$`))
    expect(out.summary).not.toMatch(/administrateur/)
  })

  it('juge le pare-feu, Defender, l’UAC, RDP, SMB et les comptes', () => {
    expect(judge('Pare-feu Windows', '[{"Name":"Domain","Enabled":1},{"Name":"Public","Enabled":0}]').findings.map((f) => f.severity)).toEqual(['high'])
    expect(judge('Pare-feu Windows', '[{"Name":"Domain","Enabled":true}]').check).toEqual({ status: 'pass', value: '1 profil actif' })
    expect(judge('Antivirus Defender', '{"RealTimeProtectionEnabled":false,"AntivirusSignatureAge":12,"IsTamperProtected":true}').findings.map((f) => f.severity)).toEqual(['high', 'medium'])
    expect(judge('Contrôle de compte (UAC)', '{"EnableLUA":0}').findings.map((f) => f.title)).toEqual(['UAC désactivé'])
    expect(judge('Bureau à distance (RDP)', '{"fDenyTSConnections":0}').check.status).toBe('warn')
    expect(judge('Partage SMB', '{"EnableSMB1Protocol":true,"RequireSecuritySignature":false}').findings.map((f) => f.title)).toEqual(['SMBv1 activé'])
    expect(judge('Comptes locaux', '[{"Name":"Invité","Enabled":true,"PasswordRequired":false},{"Name":"moi","Enabled":true,"PasswordRequired":true}]').findings.map((f) => f.severity)).toEqual(['high', 'medium'])
    expect(judge('Services en écoute', '[{"LocalAddress":"0.0.0.0","LocalPort":445},{"LocalAddress":"127.0.0.1","LocalPort":3389}]').check.value).toContain('445 (SMB)')
    expect(judge('Dernière mise à jour', '{"HotFixID":"KB1","InstalledOn":{"value":"\\/Date(1750000000000)\\/"}}').findings.map((f) => f.severity)).toEqual(['medium'])
    expect(judge('Politique d’exécution PowerShell', 'Bypass\r\n').findings).toHaveLength(1)
    expect(judge('Politique d’exécution PowerShell', 'Restricted\r\n').findings).toHaveLength(0)
  })
})

describe('analyse de fichiers', () => {
  it('trouve les secrets sans recopier leur valeur', () => {
    const hits = scanSecrets(['# config', 'DB_PASSWORD=Tr0ub4dor&3xyz', 'api_key: "changeme"', '-----BEGIN RSA PRIVATE KEY-----', 'aws = AKIAABCDEFGHIJKLMNOP'].join('\n'))
    expect(hits.map((h) => `${h.line}:${h.severity}:${h.label}`)).toEqual(['2:medium:Mot de passe ou clé en clair', '4:critical:Clé privée', '5:high:Clé d’accès AWS'])
    expect(hits[0]?.excerpt).toBe('Tr0u…')
    expect(JSON.stringify(hits)).not.toContain('Tr0ub4dor&3xyz')
  })

  it('repère les exécutables déguisés et les doubles extensions', () => {
    const mz = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03])
    expect(inspectFile('facture.pdf.exe', mz, null).findings.map((f) => f.severity)).toEqual(['high'])
    expect(inspectFile('photo.jpg', mz, null).findings.map((f) => f.title)).toEqual(['Exécutable déguisé : photo.jpg'])
    expect(inspectFile('outil.exe', mz, null).findings).toEqual([])
    expect(inspectFile('notes.txt', Buffer.from('bonjour'), 'bonjour').kindLabel).toBe('texte')
  })

  it('mesure l’entropie', () => {
    expect(entropy(Buffer.alloc(1000, 65))).toBe(0)
    expect(entropy(Buffer.from(Array.from({ length: 256 }, (_, i) => i)))).toBe(8)
  })
})

// ------------------------------------------------------------------ Vrais modules, serveur local de test

describe('modules contre un serveur web local', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'promethee-audit-'))
  let server: http.Server
  let base = ''
  let port = 0

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/.git/HEAD') return void res.end('ref: refs/heads/main\n')
      if (req.url === '/.env') return void res.end('<html><body>page d’erreur maison</body></html>')
      if (req.url === '/robots.txt') return void res.end('User-agent: *\nDisallow: /admin/\n')
      if (req.url === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html', Server: 'nginx/1.24.0', 'Set-Cookie': 'session=abc; Path=/' })
        return void res.end('<html><form action="http://ailleurs.test/login"><input type="password"></form></html>')
      }
      res.writeHead(404)
      res.end('introuvable')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    port = (server.address() as AddressInfo).port
    base = `http://127.0.0.1:${port}`
  })
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  const ctx = (): AuditContext => ({ progress: () => undefined, engine: {} as Engine, roots: [tmp], home: tmp, now: new Date(), inScope: isLoopback })

  it('en-têtes : relève ce qui manque sur la page servie', async () => {
    const out = await headersModule.run({ url: base }, ctx())
    expect(out.findings.map((f) => f.title)).toEqual(expect.arrayContaining(['Content-Security-Policy absente', 'Version divulguée par l’en-tête server', 'Cookie « session » mal protégé']))
    expect(out.checks[0]).toMatchObject({ label: 'Réponse', value: `200 sur ${base}/` })
  })

  it('application web : formulaire en clair et robots.txt', async () => {
    const out = await webModule.run({ url: base }, ctx())
    expect(out.findings.map((f) => f.title)).toEqual(expect.arrayContaining(['Formulaire envoyé en HTTP', 'Mot de passe saisi sur une page HTTP', 'robots.txt signale des chemins sensibles']))
  })

  it('fichiers exposés : seul le vrai dépôt Git est signalé, pas la page d’erreur en 200', async () => {
    const out = await exposureModule.run({ url: base }, ctx())
    expect(out.findings.map((f) => `${f.severity}:${f.title}`)).toEqual(['critical:Dépôt Git accessible'])
    expect(out.checks).toHaveLength(PROBES.length)
    expect(out.checks.find((c) => c.label === '/.env')?.value).toBe('réponse 200 sans le contenu attendu')
  })

  it('ports : le port du serveur de test est ouvert, un port fermé est fermé', async () => {
    const out = await portsModule.run({ target: '127.0.0.1', ports: `${port}, 9`, expected: String(port) }, ctx())
    expect(out.checks.find((c) => c.label.startsWith(`Port ${port}`))?.value).toBe('ouvert')
    expect(out.findings.filter((f) => f.severity !== 'info')).toEqual([])
  })

  it('fichiers : analyse un dossier et refuse un chemin hors périmètre', async () => {
    fs.writeFileSync(path.join(tmp, '.env'), 'SECRET_KEY=abcdef123456\n')
    fs.writeFileSync(path.join(tmp, 'photo.jpg'), Buffer.from([0x4d, 0x5a, 0x90, 0x00]))
    const out = await filesModule.run({ path: tmp }, ctx())
    expect(out.findings.map((f) => f.title).sort()).toEqual(['Exécutable déguisé : photo.jpg', 'Mot de passe ou clé en clair dans .env'])
    expect(JSON.stringify(out)).not.toContain('abcdef123456')
    await expect(filesModule.run({ path: 'C:\\Windows\\win.ini' }, ctx())).rejects.toThrow(/dossiers autorisés/)
  })
})
