/**
 * Certificat du téléphone : ECDSA P-256, signé par lui-même, valable un an, pour les adresses du PC sur le réseau local.
 * Écrit en DER à la main (quelques dizaines de lignes) plutôt qu'avec une dépendance ou OpenSSL : Node sait signer et relire
 * un certificat, pas en fabriquer un.
 *
 * Aucune autorité ne le signe : le navigateur du téléphone avertit à la première visite. Le chiffrement protège de l'écoute
 * sur le Wi-Fi. Contre un attaquant actif sur le même réseau au moment de l'appairage, c'est l'empreinte, comparée à l'œil,
 * qui protège (docs/SECURITE.md).
 */
import { X509Certificate, createPrivateKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { isIPv4 } from 'node:net'

const NAME = 'Prométhée, accès téléphone'
const DAY = 86_400_000
export const CERT_DAYS = 365

const length = (n: number): number[] => (n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff])
const tlv = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts)
  return Buffer.concat([Buffer.from([tag, ...length(body.length)]), body])
}
const seq = (...parts: Buffer[]): Buffer => tlv(0x30, ...parts)
const set = (...parts: Buffer[]): Buffer => tlv(0x31, ...parts)
const octets = (b: Buffer): Buffer => tlv(0x04, b)
const bits = (b: Buffer, unused = 0): Buffer => tlv(0x03, Buffer.from([unused]), b)
const explicit = (n: number, inner: Buffer): Buffer => tlv(0xa0 + n, inner)
const bool = (v: boolean): Buffer => tlv(0x01, Buffer.from([v ? 0xff : 0]))
const utf8 = (s: string): Buffer => tlv(0x0c, Buffer.from(s, 'utf8'))

/** Entier positif : un zéro devant si le bit de poids fort est à 1. */
const integer = (b: Buffer): Buffer => tlv(0x02, (b[0] ?? 0) & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b)

export function oid(dotted: string): Buffer {
  const [a = 0, b = 0, ...rest] = dotted.split('.').map(Number)
  const out = [40 * a + b]
  for (const n of rest) {
    const chunk = [n & 0x7f]
    for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128)) chunk.unshift((v & 0x7f) | 0x80)
    out.push(...chunk)
  }
  return tlv(0x06, Buffer.from(out))
}

/** UTCTime (AAMMJJhhmmssZ), valable jusqu'en 2049. */
const time = (d: Date): Buffer => tlv(0x17, Buffer.from(d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z', 'ascii'))

const extension = (id: string, critical: boolean, value: Buffer): Buffer => seq(oid(id), ...(critical ? [bool(true)] : []), octets(value))

export interface Certificate {
  key: string
  cert: string
  /** SHA-256 du certificat, « AB:CD:… ». */
  fingerprint: string
  ips: string[]
  notAfter: string
}

const ECDSA_SHA256 = seq(oid('1.2.840.10045.4.3.2'))

export function makeCertificate(ips: readonly string[], now = new Date()): Certificate {
  const addresses = ips.filter((ip) => isIPv4(ip))
  if (addresses.length === 0) throw new Error('Aucune adresse IPv4 pour le certificat.')
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const name = seq(set(seq(oid('2.5.4.3'), utf8(NAME))))
  const serial = randomBytes(16)
  serial[0] = (serial[0] ?? 0) & 0x7f || 0x01
  const notBefore = new Date(now.getTime() - DAY)
  const notAfter = new Date(now.getTime() + CERT_DAYS * DAY)
  const san = seq(...addresses.map((ip) => tlv(0x87, Buffer.from(ip.split('.').map(Number)))))
  const tbs = seq(
    explicit(0, integer(Buffer.from([2]))),
    integer(serial),
    ECDSA_SHA256,
    name,
    seq(time(notBefore), time(notAfter)),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    explicit(
      3,
      seq(
        extension('2.5.29.19', true, seq()),
        extension('2.5.29.15', true, bits(Buffer.from([0x80]), 7)),
        extension('2.5.29.37', false, seq(oid('1.3.6.1.5.5.7.3.1'))),
        extension('2.5.29.17', false, san),
      ),
    ),
  )
  const der = seq(tbs, ECDSA_SHA256, bits(sign('sha256', tbs, privateKey)))
  const cert = `-----BEGIN CERTIFICATE-----\n${der.toString('base64').replace(/(.{64})/g, '$1\n').replace(/\n$/, '')}\n-----END CERTIFICATE-----\n`
  const x509 = new X509Certificate(cert)
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), cert, fingerprint: x509.fingerprint256, ips: addresses, notAfter: notAfter.toISOString() }
}

/** Relit un certificat enregistré. null s'il est abîmé, si la clé ne va pas avec, ou s'il expire dans moins de 30 jours. */
export function loadCertificate(key: string, cert: string, now = new Date()): Certificate | null {
  try {
    const x509 = new X509Certificate(cert)
    if (!x509.checkPrivateKey(createPrivateKey(key))) return null
    if (Date.parse(x509.validTo) - now.getTime() < 30 * DAY) return null
    const ips = (x509.subjectAltName ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.startsWith('IP Address:'))
      .map((s) => s.slice('IP Address:'.length))
    return { key, cert, fingerprint: x509.fingerprint256, ips, notAfter: new Date(x509.validTo).toISOString() }
  } catch {
    return null
  }
}
