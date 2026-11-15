/**
 * Accès depuis le téléphone : QR code, certificat, appareils et appairage, garde de l'écoute HTTPS, et le vrai serveur
 * joint par une vraie connexion TLS sur 127.0.0.1 (l'adresse « du réseau local » des tests). Rien n'est écrit dans les
 * dossiers de l'utilisateur : les données vont dans un dossier temporaire, ou nulle part.
 */
import { X509Certificate } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import type { AddressInfo } from 'node:net'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp, type App } from '../../server/app.ts'
import { loadConfig } from '../../server/config.ts'
import { Journal } from '../../server/journal.ts'
import { COOKIE, PhoneAccess, cookieValue, deviceName, lanAddresses, normalizeCode, setCookie } from '../../server/telephone/acces.ts'
import { loadCertificate, makeCertificate, oid } from '../../server/telephone/certificat.ts'
import { alignmentPositions, dataCodewords, formatBits, qrRows, rawDataModules, rsRemainder, versionBits } from '../../server/telephone/qr.ts'
import type { JournalEntry, PhoneState, PlatformStatus } from '../../shared/types.ts'
import { FakeProvider, FakeRunner, FixtureAnalyzer, PROBE } from './helpers.ts'

// ------------------------------------------------------------------ QR code

/** Blocs de la correction M, d'après la table 9 de l'ISO/IEC 18004 : [nombre de blocs, codes de correction par bloc]. */
const ISO_M: Record<number, [number, number]> = { 1: [1, 10], 2: [1, 16], 3: [1, 26], 4: [2, 18], 5: [2, 24], 6: [4, 16], 7: [4, 18], 8: [4, 22], 9: [5, 22], 10: [5, 26] }

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
]

/**
 * Relit un QR code comme un lecteur le ferait sur une image parfaite : format (deux copies, code BCH), démasquage, lecture en
 * zigzag, désentrelacement, contrôle Reed-Solomon de chaque bloc, puis le mode octet. Les zones réservées sont redessinées ici
 * d'après la norme, sans passer par l'encodeur.
 */
function readQr(rows: string[]): string {
  const size = rows.length
  const version = (size - 17) / 4
  const dark = (x: number, y: number): boolean => rows[y]?.[x] === '1'
  let first = 0
  let second = 0
  for (let i = 0; i <= 5; i++) if (dark(8, i)) first |= 1 << i
  if (dark(8, 7)) first |= 1 << 6
  if (dark(8, 8)) first |= 1 << 7
  if (dark(7, 8)) first |= 1 << 8
  for (let i = 9; i < 15; i++) if (dark(14 - i, 8)) first |= 1 << i
  for (let i = 0; i < 8; i++) if (dark(size - 1 - i, 8)) second |= 1 << i
  for (let i = 8; i < 15; i++) if (dark(8, size - 15 + i)) second |= 1 << i
  if (first !== second) throw new Error('les deux copies du format diffèrent')
  const raw = first ^ 0x5412
  let rem = raw
  for (let i = 14; i >= 10; i--) if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10)
  if (rem !== 0) throw new Error('code BCH du format faux')
  if (raw >>> 13 !== 0) throw new Error('niveau de correction autre que M')
  const mask = MASKS[(raw >>> 10) & 7]
  if (!mask) throw new Error('masque inconnu')
  if (!dark(8, size - 8)) throw new Error('module sombre absent')

  const align = alignmentPositions(version)
  const reserved = (x: number, y: number): boolean => {
    if ((x < 9 && y < 9) || (x >= size - 8 && y < 9) || (x < 9 && y >= size - 8) || x === 6 || y === 6) return true
    if (version >= 7 && ((x < 6 && y >= size - 11 && y < size - 8) || (y < 6 && x >= size - 11 && x < size - 8))) return true
    const n = align.length
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) continue
        if (Math.abs(x - (align[i] ?? 0)) <= 2 && Math.abs(y - (align[j] ?? 0)) <= 2) return true
      }
    return false
  }
  const bits: number[] = []
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert++)
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert
        if (!reserved(x, y)) bits.push(dark(x, y) !== mask(x, y) ? 1 : 0)
      }
  }
  const total = Math.floor(rawDataModules(version) / 8)
  expect(bits.length).toBe(rawDataModules(version))
  const words = Array.from({ length: total }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | b, 0))
  const [blocks, ecc] = ISO_M[version] ?? [0, 0]
  const short = blocks - (total % blocks)
  const shortData = Math.floor(total / blocks) - ecc
  const data: number[][] = Array.from({ length: blocks }, () => [])
  const corr: number[][] = Array.from({ length: blocks }, () => [])
  let k = 0
  for (let i = 0; i < shortData + 1; i++)
    for (let b = 0; b < blocks; b++) if (i < shortData || b >= short) data[b]?.push(words[k++] ?? -1)
  for (let i = 0; i < ecc; i++) for (let b = 0; b < blocks; b++) corr[b]?.push(words[k++] ?? -1)
  expect(k).toBe(total)
  data.forEach((block, b) => expect(rsRemainder(block, ecc), `bloc ${b}`).toEqual(corr[b]))

  const stream = data.flat().flatMap((w) => Array.from({ length: 8 }, (_, i) => (w >>> (7 - i)) & 1))
  let at = 0
  const take = (n: number): number => {
    let v = 0
    for (let i = 0; i < n; i++) v = (v << 1) | (stream[at++] ?? 0)
    return v
  }
  if (take(4) !== 0b0100) throw new Error('mode autre que octet')
  const length = take(version <= 9 ? 8 : 16)
  return new TextDecoder().decode(Uint8Array.from({ length }, () => take(8)))
}

describe('QR code', () => {
  it('suit les tables de la norme : capacité, motifs d’alignement, format et version', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(dataCodewords)).toEqual([16, 28, 44, 64, 86, 108, 124, 154, 182, 216])
    expect([1, 2, 5, 6, 7, 8, 10].map(alignmentPositions)).toEqual([[], [6, 18], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 28, 50]])
    // Niveau M, masques 0 à 7 (table C.1)
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((m) => formatBits(0, m).toString(2).padStart(15, '0'))).toEqual([
      '101010000010010',
      '101000100100101',
      '101111001111100',
      '101101101001011',
      '100010111111001',
      '100000011001110',
      '100111110010111',
      '100101010100000',
    ])
    expect(formatBits(1, 0).toString(2).padStart(15, '0')).toBe('111011111000100')
    expect(versionBits(7).toString(2).padStart(18, '0')).toBe('000111110010010100')
  })

  it('calcule la correction Reed-Solomon de l’exemple « HELLO WORLD » en 1-M', () => {
    expect(rsRemainder([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23])
  })

  it('se relit à l’identique, de 1 à 213 octets, accents et emoji compris', () => {
    const textes = ['a', 'https://192.168.1.19:4318/#appairer=ABCDEFGH', 'https://172.16.254.254:65535/#appairer=ZZZZZZZZ', 'Prométhée 🔥 ü', 'x'.repeat(213)]
    for (let n = 2; n <= 210; n += 13) textes.push(Array.from({ length: n }, (_, i) => String.fromCharCode(33 + ((i * 7 + n) % 90))).join(''))
    for (const t of textes) {
      const rows = qrRows(t)
      expect(new Set(rows.map((r) => r.length))).toEqual(new Set([rows.length]))
      expect(readQr(rows), t.slice(0, 40)).toBe(t)
    }
    expect(() => qrRows('x'.repeat(214))).toThrow()
  })

  it('l’adresse d’appairage la plus longue tient en version 4 (33 modules de côté)', () => {
    expect(qrRows('https://192.168.1.19:4318/#appairer=ABCDEFGH')).toHaveLength(33)
    expect(qrRows('https://192.168.100.200:65535/#appairer=ABCDEFGH')).toHaveLength(33)
  })

  it('dessine les trois motifs de repérage et les lignes de synchronisation', () => {
    const rows = qrRows('https://192.168.1.19:4318/#appairer=ABCDEFGH')
    const finder = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111']
    const n = rows.length
    for (const [x, y] of [
      [0, 0],
      [n - 7, 0],
      [0, n - 7],
    ] as const)
      expect(finder.map((_, i) => rows[y + i]?.slice(x, x + 7))).toEqual(finder)
    expect(rows[6]?.slice(8, n - 8)).toMatch(/^(10)*1$/)
  })
})

// ------------------------------------------------------------------ Certificat

describe('certificat', () => {
  it('est un certificat X.509 valable un an, signé par lui-même, pour les adresses données', () => {
    const now = new Date('2026-11-15T12:00:00Z')
    const c = makeCertificate(['192.168.1.19', '127.0.0.1', 'pas-une-ip'], now)
    const x = new X509Certificate(c.cert)
    expect(c.ips).toEqual(['192.168.1.19', '127.0.0.1'])
    expect(x.subjectAltName).toBe('IP Address:192.168.1.19, IP Address:127.0.0.1')
    expect(x.checkIP('192.168.1.19')).toBe('192.168.1.19')
    expect(x.checkIP('10.0.0.1')).toBeUndefined()
    expect(x.ca).toBe(false)
    expect(x.verify(x.publicKey)).toBe(true)
    expect(x.publicKey.asymmetricKeyDetails?.namedCurve).toBe('prime256v1')
    expect(Date.parse(x.validTo) - now.getTime()).toBe(365 * 86_400_000)
    expect(x.keyUsage).toEqual(['1.3.6.1.5.5.7.3.1'])
    expect(c.fingerprint).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/)
    expect(() => makeCertificate(['::1'])).toThrow()
  })

  it('encode les identifiants d’objet en DER', () => {
    expect(oid('1.2.840.10045.4.3.2').toString('hex')).toBe('06082a8648ce3d040302')
    expect(oid('2.5.29.17').toString('hex')).toBe('0603551d11')
  })

  it('passe une vraie poignée de main TLS, adresse vérifiée', async () => {
    const c = makeCertificate(['127.0.0.1'])
    const server = https.createServer({ key: c.key, cert: c.cert }, (_req, res) => res.end('ok'))
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as AddressInfo).port
    try {
      const body = await new Promise<string>((resolve, reject) => {
        https
          .get({ host: '127.0.0.1', port, path: '/', ca: c.cert }, (res) => {
            let text = ''
            res.on('data', (d: Buffer) => (text += d.toString()))
            res.on('end', () => resolve(text))
          })
          .on('error', reject)
      })
      expect(body).toBe('ok')
      // Un certificat fait pour une autre adresse est refusé par le client
      const other = makeCertificate(['192.168.1.19'])
      await expect(
        new Promise((resolve, reject) => {
          https.get({ host: '127.0.0.1', port, path: '/', ca: other.cert }, resolve).on('error', reject)
        }),
      ).rejects.toThrow()
    } finally {
      server.close()
    }
  })

  it('se relit, et refuse une clé qui ne va pas avec ou une échéance à moins de 30 jours', () => {
    const now = new Date('2026-11-15T12:00:00Z')
    const c = makeCertificate(['192.168.1.19'], now)
    expect(loadCertificate(c.key, c.cert, now)).toMatchObject({ fingerprint: c.fingerprint, ips: ['192.168.1.19'] })
    expect(loadCertificate(makeCertificate(['192.168.1.19'], now).key, c.cert, now)).toBeNull()
    expect(loadCertificate(c.key, c.cert, new Date('2027-10-20T12:00:00Z'))).toBeNull()
    expect(loadCertificate(c.key, 'abîmé', now)).toBeNull()
  })
})

// ------------------------------------------------------------------ Appareils et appairage

describe('appareils', () => {
  it('ne garde que les adresses privées des vraies cartes réseau', () => {
    const iface = (address: string, family: 'IPv4' | 'IPv6' = 'IPv4', internal = false): os.NetworkInterfaceInfo =>
      ({ address, family, internal, netmask: '255.255.255.0', mac: '00:00:00:00:00:00', cidr: null }) as os.NetworkInterfaceInfo
    expect(
      lanAddresses({
        'Wi-Fi': [iface('fe80::1', 'IPv6'), iface('192.168.1.19')],
        'vEthernet (WSL (Hyper-V firewall))': [iface('172.21.96.1')],
        'Loopback Pseudo-Interface 1': [iface('127.0.0.1', 'IPv4', true)],
        Ethernet: [iface('10.0.0.4'), iface('8.8.8.8')],
        'Ethernet 2': [iface('172.32.0.1'), iface('172.31.0.9')],
      }),
    ).toEqual(['192.168.1.19', '10.0.0.4', '172.31.0.9'])
    // Tailscale : son adresse 100.64.0.0/10, sur sa carte seulement, en premier (c'est elle que porte le QR code)
    expect(
      lanAddresses({
        'Wi-Fi': [iface('192.168.1.19'), iface('100.100.1.1')],
        Tailscale: [iface('fd7a:115c:a1e0::1', 'IPv6'), iface('100.101.102.103'), iface('100.200.0.1')],
      }),
    ).toEqual(['100.101.102.103', '192.168.1.19'])
  })

  it('nomme l’appareil d’après son navigateur, sans rien garder d’autre', () => {
    expect(deviceName('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36')).toBe('Chrome sur Android')
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1')).toBe('Safari sur iPhone')
    expect(deviceName('Mozilla/5.0 (Linux; Android 15; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36')).toBe('Samsung Internet sur Android')
    expect(deviceName('Mozilla/5.0 (Android 15; Mobile; rv:144.0) Gecko/144.0 Firefox/144.0')).toBe('Firefox sur Android')
    expect(deviceName('')).toBe('Navigateur sur appareil inconnu')
  })

  it('lit et pose le cookie d’appareil', () => {
    expect(cookieValue(`a=b; ${COOKIE}=abc.def ; c=d`)).toBe('abc.def')
    expect(cookieValue('a=b')).toBeNull()
    expect(cookieValue(undefined)).toBeNull()
    expect(setCookie('v')).toBe(`${COOKIE}=v; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Strict`)
    expect(COOKIE.startsWith('__Host-')).toBe(true)
    expect(normalizeCode(' abcd-efgh ')).toBe('ABCDEFGH')
  })

  const access = (now: { t: number }, dir: string | null = null): PhoneAccess =>
    new PhoneAccess({ dir, port: 0, addresses: () => ['127.0.0.1'], journal: new Journal(null), serve: (_req, res) => res.end(), now: () => now.t })

  it('un code sert une fois, expire au bout de 10 minutes, et grille après 5 essais faux', async () => {
    const now = { t: Date.parse('2026-11-15T12:00:00Z') }
    const a = access(now)
    expect(() => a.newCode()).toThrow(/fermé/)
    const opened = await a.open()
    try {
      const code = opened.pairing?.code ?? ''
      expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/)
      expect(opened.pairing?.url).toBe(`${opened.urls[0]}/#appairer=${code}`)
      const { device, cookie } = a.pair(`${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`, 'Android Chrome/1')
      expect(device.name).toBe('Chrome sur Android')
      expect(a.device(`${COOKIE}=${cookie}`)?.id).toBe(device.id)
      expect(a.device(`${COOKIE}=${cookie.slice(0, -1)}A`)).toBeNull()
      expect(() => a.pair(code, '')).toThrow(/Aucun code/)

      const second = a.newCode().pairing?.code ?? ''
      expect(a.pair(second, 'Android Chrome/1').device.name).toBe('Chrome sur Android (2)')

      const third = a.newCode().pairing?.code ?? ''
      for (let i = 1; i <= 4; i++) expect(() => a.pair('AAAAAAAA', '')).toThrow(/Code incorrect/)
      expect(() => a.pair('AAAAAAAA', '')).toThrow(/grillé/)
      expect(() => a.pair(third, '')).toThrow(/Aucun code/)

      const fourth = a.newCode().pairing?.code ?? ''
      now.t += 10 * 60_000 + 1
      expect(a.state().pairing).toBeNull()
      expect(() => a.pair(fourth, '')).toThrow(/expiré/)
    } finally {
      await a.close()
    }
  })

  it('freine les essais en rafale : 20 par minute au plus', async () => {
    const now = { t: Date.parse('2026-11-15T12:00:00Z') }
    const a = access(now)
    await a.open()
    try {
      for (let i = 0; i < 20; i++) {
        a.newCode()
        expect(() => a.pair('AAAAAAAA', '')).toThrow(/Code incorrect/)
      }
      a.newCode()
      expect(() => a.pair('AAAAAAAA', '')).toThrow(/Trop d’essais/)
      now.t += 61_000
      expect(() => a.pair('AAAAAAAA', '')).toThrow(/Code incorrect/)
    } finally {
      await a.close()
    }
  })

  it('oublie un appareil absent depuis 30 jours, et garde tout sur le disque d’un démarrage à l’autre', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promethee-tel-'))
    try {
      const now = { t: Date.parse('2026-11-15T12:00:00Z') }
      const a = access(now, dir)
      const code = (await a.open()).pairing?.code ?? ''
      const { cookie } = a.pair(code, 'iPhone Safari/604.1')
      const fingerprint = a.state().fingerprint
      await a.dispose()
      expect(fs.readFileSync(path.join(dir, 'appareils.json'), 'utf8')).not.toContain(cookie.split('.')[1])

      now.t += 29 * 86_400_000
      const b = access(now, dir)
      await b.resume()
      expect(b.state()).toMatchObject({ active: true, fingerprint, devices: [{ name: 'Safari sur iPhone' }] })
      expect(b.device(`${COOKIE}=${cookie}`)?.name).toBe('Safari sur iPhone')
      await b.dispose()

      now.t += 31 * 86_400_000
      const c = access(now, dir)
      expect(c.device(`${COOKIE}=${cookie}`)).toBeNull()
      expect(c.state().devices).toEqual([])
      await c.close()
      const d = access(now, dir)
      await d.resume()
      expect(d.state()).toMatchObject({ active: false, urls: [] })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('relit les adresses du PC : une adresse qui arrive (Tailscale, autre Wi-Fi) ouvre l’écoute sans rien toucher', async () => {
    const ips: string[] = []
    const journal = new Journal(null)
    const a = new PhoneAccess({ dir: null, port: 0, addresses: () => [...ips], journal, serve: (_req, res) => res.end(), watchMs: 20 })
    try {
      expect((await a.open()).error).toMatch(/pas d’adresse/)
      ips.push('127.0.0.1')
      for (let i = 0; i < 50 && a.state().urls.length === 0; i++) await new Promise((r) => setTimeout(r, 20))
      expect(a.state()).toMatchObject({ active: true, error: null, urls: [expect.stringMatching(/^https:\/\/127\.0\.0\.1:\d+$/)] })
      expect(journal.query({ kind: 'security' })[0]?.title).toBe('Accès téléphone : adresses du PC changées')
    } finally {
      await a.close()
    }
  })

  it('dit pourquoi l’écoute est impossible : port pris, aucune adresse', async () => {
    const busy = net.createServer()
    await new Promise<void>((resolve) => busy.listen(0, '127.0.0.1', resolve))
    const port = (busy.address() as AddressInfo).port
    try {
      const a = new PhoneAccess({ dir: null, port, addresses: () => ['127.0.0.1'], journal: new Journal(null), serve: (_req, res) => res.end() })
      expect(await a.open()).toMatchObject({ active: true, urls: [], pairing: null, error: expect.stringMatching(/déjà pris/) })
      const b = new PhoneAccess({ dir: null, port: 0, addresses: () => [], journal: new Journal(null), serve: (_req, res) => res.end() })
      expect((await b.open()).error).toMatch(/pas d’adresse/)
    } finally {
      busy.close()
    }
  })
})

// ------------------------------------------------------------------ Le vrai serveur, joint par le téléphone

const TOKEN = 'd'.repeat(48)
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36'
const windows = process.platform === 'win32'

interface Reply {
  status: number
  headers: http.IncomingHttpHeaders
  body: string
}

describe.skipIf(!windows)('API par le téléphone', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'promethee-tel-api-'))
  let app: App
  let base = ''
  let phonePort = 0
  let cookie = ''

  beforeAll(async () => {
    const config = loadConfig({ SystemRoot: 'C:\\Windows' }, { home, dataDir: path.join(home, 'donnees'), distDir: path.join(home, 'pas-de-dist'), tuiDir: path.join(home, 'tui'), phonePort: 0, phoneAddresses: ['127.0.0.1'] })
    app = await createApp({ config, persist: false, analyzer: new FixtureAnalyzer(), runner: new FakeRunner(), probe: PROBE, provider: new FakeProvider(), token: TOKEN })
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  })
  afterAll(async () => {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  })

  const pc = async <T>(method: string, url: string, body?: unknown): Promise<{ status: number; data: T }> => {
    const res = await fetch(base + url, { method, headers: { 'X-Promethee-Token': TOKEN, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    return { status: res.status, data: (await res.json()) as T }
  }
  /** Une requête du téléphone : HTTPS, certificat fabriqué par le PC (non vérifié ici, comme après l'avertissement). */
  const phone = (method: string, url: string, options: { body?: unknown; headers?: Record<string, string>; token?: boolean; withCookie?: boolean; plain?: boolean } = {}): Promise<Reply> =>
    new Promise((resolve, reject) => {
      const body = options.body === undefined ? undefined : JSON.stringify(options.body)
      const headers: Record<string, string> = {
        Host: `127.0.0.1:${phonePort}`,
        'User-Agent': ANDROID,
        ...(options.withCookie !== false && cookie ? { Cookie: `${COOKIE}=${cookie}` } : {}),
        ...(options.token ? { 'X-Promethee-Token': TOKEN } : {}),
        ...(body ? { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(body)) } : {}),
        ...options.headers,
      }
      const done = (res: http.IncomingMessage): void => {
        let text = ''
        res.on('data', (d: Buffer) => (text += d.toString()))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text }))
      }
      // Une connexion neuve à chaque requête : retirer l'appareil coupe les siennes, une connexion réutilisée échouerait.
      const req = options.plain
        ? http.request({ host: '127.0.0.1', port: phonePort, path: url, method, headers, agent: false }, done)
        : https.request({ host: '127.0.0.1', port: phonePort, path: url, method, headers, rejectUnauthorized: false, agent: false }, done)
      req.on('error', reject)
      req.end(body)
    })
  const code = (r: Reply): string => (JSON.parse(r.body) as { error: { code: string } }).error.code

  it('reste fermé tant qu’on ne l’ouvre pas sur le PC', async () => {
    const { data } = await pc<PhoneState>('GET', '/api/telephone')
    expect(data).toMatchObject({ active: false, urls: [], pairing: null, devices: [] })
    expect((await pc<PlatformStatus>('GET', '/api/status')).data.server.phone).toEqual({ active: false, urls: [], devices: 0 })
  })

  it('s’ouvre depuis le PC, avec un code, son QR code et l’empreinte du certificat', async () => {
    const { data } = await pc<PhoneState>('PUT', '/api/telephone', { active: true })
    phonePort = data.port
    expect(data.urls).toEqual([`https://127.0.0.1:${phonePort}`])
    expect(data.pairing?.url).toBe(`https://127.0.0.1:${phonePort}/#appairer=${data.pairing?.code}`)
    expect(readQr(data.pairing?.qr ?? [])).toBe(data.pairing?.url)
    expect(data.fingerprint).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/)
    expect((await pc<PlatformStatus>('GET', '/api/status')).data.server.phone).toEqual({ active: true, urls: data.urls, devices: 0 })
  })

  it('sert l’interface à tous, mais l’API à aucun téléphone non appairé, sans compter ça comme une attaque', async () => {
    expect((await phone('GET', '/')).status).toBe(200)
    const before = (await pc<PlatformStatus>('GET', '/api/status')).data.alerts.filter((a) => a.source === 'guard').length
    const session = await phone('GET', '/api/session')
    expect(session.status).toBe(401)
    expect(code(session)).toBe('not_paired')
    expect(session.body).toContain('Réglages, Téléphone')
    expect((await phone('GET', '/api/status', { token: true })).status).toBe(401)
    expect((await pc<PlatformStatus>('GET', '/api/status')).data.alerts.filter((a) => a.source === 'guard').length).toBe(before)
  })

  it('redirige une adresse tapée sans https, et refuse un autre hôte, une autre origine, un autre site', async () => {
    const plain = await phone('GET', '/page?x=1', { plain: true })
    expect(plain.status).toBe(307)
    expect(plain.headers.location).toBe(`https://127.0.0.1:${phonePort}/page?x=1`)
    expect((await phone('GET', '/', { plain: true, headers: { Host: 'evil.test' } })).status).toBe(421)
    expect((await phone('GET', '/', { headers: { Host: 'evil.test' } })).status).toBe(421)
    expect((await phone('GET', '/api/session', { headers: { Host: `127.0.0.1:${phonePort + 1}` } })).status).toBe(421)
    expect((await phone('POST', '/api/telephone/appairer', { body: { code: 'AAAAAAAA' }, headers: { Origin: 'https://evil.test' } })).status).toBe(403)
    expect((await phone('POST', '/api/telephone/appairer', { body: { code: 'AAAAAAAA' }, headers: { Origin: `http://127.0.0.1:${phonePort}` } })).status).toBe(403)
    expect((await phone('POST', '/api/telephone/appairer', { body: { code: 'AAAAAAAA' }, headers: { 'Sec-Fetch-Site': 'same-site' } })).status).toBe(403)
    expect((await phone('GET', '/api/telephone/appairer')).status).toBe(405)
  })

  it('appaire avec le bon code : cookie HttpOnly, Secure, SameSite=Strict, puis le jeton de session', async () => {
    const wrong = await phone('POST', '/api/telephone/appairer', { body: { code: 'AAAAAAAA' } })
    expect(wrong.status).toBe(403)
    expect(JSON.parse(wrong.body)).toMatchObject({ error: { code: 'pairing_refused', message: expect.stringMatching(/Encore \d essais/) } })

    const pairing = (await pc<PhoneState>('GET', '/api/telephone')).data.pairing
    const ok = await phone('POST', '/api/telephone/appairer', { body: { code: pairing?.code } })
    expect(ok.status).toBe(200)
    expect(JSON.parse(ok.body)).toEqual({ name: 'Chrome sur Android' })
    const set = String(ok.headers['set-cookie'] ?? '')
    expect(set).toMatch(new RegExp(`^${COOKIE}=[a-f0-9]{16}\\.[A-Za-z0-9_-]{43}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Strict`))
    cookie = /=([^;]+)/.exec(set)?.[1] ?? ''

    const again = await phone('POST', '/api/telephone/appairer', { body: { code: pairing?.code } })
    expect(code(again)).toBe('pairing_expired')

    const session = await phone('GET', '/api/session')
    expect(session.status).toBe(200)
    expect(JSON.parse(session.body)).toMatchObject({ token: TOKEN, remote: true, device: 'Chrome sur Android' })
    expect(String(session.headers['set-cookie'])).toContain(`${COOKIE}=${cookie}`)

    expect((await phone('GET', '/api/status')).status).toBe(401)
    const status = await phone('GET', '/api/status', { token: true })
    expect(status.status).toBe(200)
    expect((await phone('GET', '/api/status', { token: true, withCookie: false })).status).toBe(401)

    const journal = (await pc<{ entries: JournalEntry[] }>('GET', '/api/journal?kind=security')).data.entries
    expect(journal.find((e) => e.title === 'Téléphone appairé : Chrome sur Android')?.data).toMatchObject({ via: 'telephone' })
  })

  it('depuis le téléphone, la politique ne s’élargit pas et l’accès ne se gère pas', async () => {
    for (const patch of [{ allowlist: { unlocked: ['winget'] } }, { engine: { roots: ['C:\\'] } }, { engine: { confirmRead: false } }, { engine: { constrainedLanguage: false } }, { ollama: { baseUrl: 'http://10.0.0.9:11434' } }, { search: { url: 'http://127.0.0.1:9999' } }, { fullCyber: true }]) {
      const r = await phone('PUT', '/api/settings', { body: patch, token: true })
      expect(r.status, JSON.stringify(patch)).toBe(403)
      expect(code(r)).toBe('pc_only')
    }
    const allowed = await phone('PUT', '/api/settings', { body: { engine: { timeoutSec: 60 }, search: { enabled: true } }, token: true })
    expect(allowed.status).toBe(200)
    const entry = (await pc<{ entries: JournalEntry[] }>('GET', '/api/journal?kind=settings')).data.entries[0]
    expect(entry?.data).toMatchObject({ via: 'telephone', appareil: 'Chrome sur Android' })

    for (const [method, url] of [
      ['GET', '/api/telephone'],
      ['PUT', '/api/telephone'],
      ['POST', '/api/telephone/code'],
      ['DELETE', '/api/telephone/appareils/x'],
    ] as const) {
      const r = await phone(method, url, { token: true, ...(method === 'PUT' ? { body: { active: false } } : {}) })
      expect(code(r), `${method} ${url}`).toBe('pc_only')
    }
    // Sur le PC, la route d'appairage n'existe pas
    expect((await pc('POST', '/api/telephone/appairer', { code: 'AAAAAAAA' })).status).toBe(404)
  })

  it('retirer l’appareil coupe ses connexions et son cookie ne vaut plus rien', async () => {
    const state = (await pc<PhoneState>('GET', '/api/telephone')).data
    expect(state.devices).toHaveLength(1)
    const id = state.devices[0]?.id ?? ''
    const { data } = await pc<PhoneState>('DELETE', `/api/telephone/appareils/${id}`)
    expect(data.devices).toEqual([])
    const r = await phone('GET', '/api/session')
    expect(code(r)).toBe('not_paired')
    expect((await pc<{ entries: JournalEntry[] }>('GET', '/api/journal?kind=security')).data.entries.some((e) => e.title === 'Téléphone retiré : Chrome sur Android')).toBe(true)
  })

  it('fermé depuis le PC, le port ne répond plus', async () => {
    const { data } = await pc<PhoneState>('PUT', '/api/telephone', { active: false })
    expect(data).toMatchObject({ active: false, urls: [], pairing: null })
    await expect(phone('GET', '/')).rejects.toThrow()
    expect((await pc<{ entries: JournalEntry[] }>('GET', '/api/journal?kind=security')).data.entries[0]?.title).toBe('Accès téléphone fermé')
  })
})
