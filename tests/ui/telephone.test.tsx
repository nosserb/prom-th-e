/**
 * Accès depuis le téléphone, côté interface : l'appairage (par l'ancre du QR code, ou le code tapé), la bascule en appairage
 * quand le serveur ne reconnaît plus le téléphone, la partie Téléphone des Réglages sur le PC et sur le téléphone, les champs du
 * PC désactivés sur le téléphone, le repère du journal et l'état de l'écoute.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import type { JournalEntry, PhoneState, PlatformStatus } from '@shared/types.ts'
import App from '@/App.tsx'
import { fr } from '@/lib/format.ts'
import { cheminDuQr, codeLisible } from '@/console/telephone.tsx'
import { lireLAncreDAppairage, oublierLaSession } from '@/services/api.ts'
import { SETTINGS, STATUS, fakeApi } from './fakeApi.ts'

const JETON = 't'.repeat(48)
const SESSION_DU_TELEPHONE = { token: JETON, version: '2.0.0', dev: false, remote: true, device: 'Chrome sur Android' }
const json = (data: unknown, status: number): Response => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const nonAppaire = (): Response => json({ error: { code: 'not_paired', message: 'Ce téléphone n’est pas appairé avec la console.' } }, 401)

const open = (hash: string): void => {
  window.location.hash = hash
  render(<App />)
}

/** Le bouton qui confirme ne répond qu'une fois armé, à la fin de l'entrée du dialogue (240 ms). */
const arme = async (button: HTMLElement): Promise<HTMLElement> => {
  await waitFor(() => expect(button).toHaveAttribute('data-arme'))
  return button
}

/** 21 lignes de 21 modules, un motif quelconque : l'interface dessine ce que le serveur donne. */
const QR = Array.from({ length: 21 }, (_, y) => Array.from({ length: 21 }, (_, x) => ((x * 7 + y * 3) % 5 < 2 ? '1' : '0')).join(''))
const DANS_DIX_MINUTES = new Date(Date.now() + 600_000).toISOString()
const FERME: PhoneState = { active: false, urls: [], port: 4318, fingerprint: null, error: null, pairing: null, devices: [] }
const OUVERT: PhoneState = {
  active: true,
  urls: ['https://192.168.1.19:4318'],
  port: 4318,
  fingerprint: 'AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89',
  error: null,
  pairing: { code: 'ABCD2345', expiresAt: DANS_DIX_MINUTES, url: 'https://192.168.1.19:4318/#appairer=ABCD2345', qr: QR },
  devices: [{ id: 'd1', name: 'Chrome sur Android', pairedAt: '2026-11-15T14:00:00.000Z', lastSeenAt: new Date().toISOString() }],
}
const ROUTES_DES_REGLAGES = { 'GET /api/policy': { items: [] }, 'GET /api/models': { installed: STATUS.models.installed, selected: 'promethee:latest' } }

beforeEach(() => {
  oublierLaSession()
})

describe('appairage d’un téléphone', () => {
  it('le QR code ouvre la page avec le code dans l’ancre : retiré de l’adresse, envoyé une fois sans jeton, puis la console se charge', async () => {
    let appaire = false
    const api = fakeApi({
      'GET /api/session': () => (appaire ? SESSION_DU_TELEPHONE : nonAppaire()),
      'POST /api/telephone/appairer': () => {
        appaire = true
        return { name: 'Chrome sur Android' }
      },
    })
    window.history.replaceState(null, '', '/#appairer=ABCD-2345')
    lireLAncreDAppairage()
    // L'ancre est remplacée avant le premier rendu : le téléphone arrive sur le Cerveau, sans le code dans l'adresse.
    expect(window.location.hash).toBe('#console-ia')
    open('#console-journal')
    expect(await screen.findByRole('heading', { name: 'Journal', level: 1 })).toBeInTheDocument()
    const envois = api.calls.filter((c) => c.path === '/api/telephone/appairer')
    expect(envois).toHaveLength(1)
    expect(envois[0]?.method).toBe('POST')
    expect(envois[0]?.body).toEqual({ code: 'ABCD2345' })
    expect(envois[0]?.headers['x-promethee-token']).toBeUndefined()
  })

  it('un code de l’ancre refusé : la page d’appairage montre le message du serveur, et le code n’est pas renvoyé', async () => {
    const api = fakeApi({
      'GET /api/session': () => nonAppaire(),
      'POST /api/telephone/appairer': () => json({ error: { code: 'pairing_expired', message: 'Ce code a expiré. Demande un nouveau code sur le PC.' } }, 400),
    })
    window.history.replaceState(null, '', '/#appairer=ABCD2345')
    lireLAncreDAppairage()
    open('#console-journal')
    expect(await screen.findByRole('heading', { name: 'Appairer ce téléphone' })).toBeInTheDocument()
    expect(screen.getByText('Ce code a expiré. Demande un nouveau code sur le PC.')).toBeInTheDocument()
    expect(api.calls.filter((c) => c.path === '/api/telephone/appairer')).toHaveLength(1)
  })

  it('sans code dans l’adresse, la console demande le code, sans navigation, et le bon code la charge', async () => {
    let appaire = false
    const api = fakeApi({
      'GET /api/session': () => (appaire ? SESSION_DU_TELEPHONE : nonAppaire()),
      'POST /api/telephone/appairer': () => {
        appaire = true
        return { name: 'Safari sur iPhone' }
      },
    })
    open('#console-journal')
    expect(await screen.findByRole('heading', { name: 'Appairer ce téléphone' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ouvrir le menu' })).toBeNull()
    expect(screen.getByText(/Réglages, Téléphone/)).toBeInTheDocument()
    const champ = screen.getByLabelText('Code d’appairage')
    expect(champ).toHaveAttribute('autocomplete', 'off')
    expect(champ).toHaveAttribute('autocapitalize', 'characters')
    const bouton = screen.getByRole('button', { name: 'Appairer' })
    expect(bouton).toBeDisabled()
    await userEvent.type(champ, 'abcd-2345')
    expect(champ).toHaveValue('ABCD-2345')
    await userEvent.click(bouton)
    expect(await screen.findByRole('heading', { name: 'Journal', level: 1 })).toBeInTheDocument()
    expect(api.calls.find((c) => c.path === '/api/telephone/appairer')?.body).toEqual({ code: 'ABCD2345' })
    expect(screen.getByRole('button', { name: 'Ouvrir le menu' })).toBeInTheDocument()
  })

  it('un code refusé : le message du serveur sous le champ, et la page reste sur l’appairage', async () => {
    fakeApi({
      'GET /api/session': () => nonAppaire(),
      'POST /api/telephone/appairer': () => json({ error: { code: 'pairing_refused', message: 'Code incorrect. Il te reste 4 essais.' } }, 403),
    })
    open('#console-journal')
    const champ = await screen.findByLabelText('Code d’appairage')
    await userEvent.type(champ, 'WXYZ6789')
    await userEvent.click(screen.getByRole('button', { name: 'Appairer' }))
    expect(await screen.findByText('Code incorrect. Il te reste 4 essais.')).toBeInTheDocument()
    expect(champ).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('heading', { name: 'Appairer ce téléphone' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Appairer' })).toBeEnabled()
  })

  it('un téléphone retiré en cours de route : le premier appel refusé ramène à l’appairage, avec la raison', async () => {
    let retire = false
    fakeApi({
      'GET /api/session': () => (retire ? nonAppaire() : SESSION_DU_TELEPHONE),
      'GET /api/journal': () => {
        retire = true
        return nonAppaire()
      },
    })
    open('#console-journal')
    expect(await screen.findByRole('heading', { name: 'Appairer ce téléphone' })).toBeInTheDocument()
    expect(screen.getByText('Ce téléphone n’est plus appairé avec la console. Demande un nouveau code sur le PC.')).toBeInTheDocument()
  })
})

describe('Réglages, partie Téléphone, sur le PC', () => {
  it('ouvrir passe par une confirmation, puis le QR code, l’adresse, le code et l’empreinte s’affichent', async () => {
    const api = fakeApi({ ...ROUTES_DES_REGLAGES, 'GET /api/telephone': FERME, 'PUT /api/telephone': OUVERT })
    open('#console-reglages-telephone')
    const partie = await screen.findByRole('region', { name: 'Téléphone' })
    const bascule = await within(partie).findByRole('switch', { name: 'Accès depuis le téléphone' })
    expect(bascule).not.toBeChecked()
    await userEvent.click(bascule)
    const dialogue = await screen.findByRole('alertdialog', { name: fr('Ouvrir la console au téléphone ?') })
    expect(dialogue).toHaveTextContent('réseau local')
    expect(dialogue).toHaveTextContent('HTTPS')
    expect(dialogue).toHaveTextContent('fabriqué par ce PC')
    // Rien ne part avant la confirmation.
    expect(api.calls.some((c) => c.method === 'PUT' && c.path === '/api/telephone')).toBe(false)
    await userEvent.click(await arme(within(dialogue).getByRole('button', { name: 'Ouvrir' })))
    await waitFor(() => expect(api.calls.find((c) => c.method === 'PUT' && c.path === '/api/telephone')?.body).toEqual({ active: true }))
    expect(await within(partie).findByRole('switch', { name: 'Accès depuis le téléphone' })).toBeChecked()

    const qr = within(partie).getByRole('img', { name: /QR code d’appairage/ })
    // 21 modules et 4 de marge de chaque côté.
    expect(qr).toHaveAttribute('viewBox', '0 0 29 29')
    expect(qr).toHaveAttribute('data-modules', '21')
    expect(qr).toHaveAttribute('shape-rendering', 'crispEdges')
    const traits = [...(qr.querySelector('path')?.getAttribute('d') ?? '').matchAll(/h(\d+)v1/g)].reduce((n, m) => n + Number(m[1]), 0)
    expect(traits).toBe(QR.join('').split('').filter((c) => c === '1').length)

    expect(within(partie).getByText('https://192.168.1.19:4318')).toBeInTheDocument()
    expect(within(partie).getByText('ABCD-2345')).toBeInTheDocument()
    expect(within(partie).getByText(OUVERT.fingerprint ?? '')).toBeInTheDocument()
    expect(partie).toHaveTextContent('commence par AB:CD:EF:01')
  })

  it('« Nouveau code » demande un code neuf, qui remplace l’ancien', async () => {
    const neuf: PhoneState = { ...OUVERT, pairing: { ...OUVERT.pairing!, code: 'WXYZ6789', url: 'https://192.168.1.19:4318/#appairer=WXYZ6789' } }
    const api = fakeApi({ ...ROUTES_DES_REGLAGES, 'GET /api/telephone': OUVERT, 'POST /api/telephone/code': neuf })
    open('#console-reglages-telephone')
    const partie = await screen.findByRole('region', { name: 'Téléphone' })
    expect(await within(partie).findByText('ABCD-2345')).toBeInTheDocument()
    await userEvent.click(within(partie).getByRole('button', { name: 'Nouveau code' }))
    expect(await within(partie).findByText('WXYZ-6789')).toBeInTheDocument()
    expect(api.calls.filter((c) => c.method === 'POST' && c.path === '/api/telephone/code')).toHaveLength(1)
  })

  it('retirer un appareil passe par une confirmation, puis la liste suit la réponse du serveur', async () => {
    const api = fakeApi({ ...ROUTES_DES_REGLAGES, 'GET /api/telephone': OUVERT, 'DELETE /api/telephone/appareils/d1': { ...OUVERT, devices: [] } })
    open('#console-reglages-telephone')
    const partie = await screen.findByRole('region', { name: 'Téléphone' })
    expect(await within(partie).findByRole('heading', { name: 'Appareils appairés' })).toBeInTheDocument()
    expect(within(partie).getByText('Chrome sur Android')).toBeInTheDocument()
    await userEvent.click(within(partie).getByRole('button', { name: /^Retirer Chrome sur Android, appairé le/ }))
    const dialogue = await screen.findByRole('alertdialog', { name: fr('Retirer ce téléphone ?') })
    await userEvent.click(await arme(within(dialogue).getByRole('button', { name: 'Retirer' })))
    await waitFor(() => expect(api.calls.some((c) => c.method === 'DELETE' && c.path === '/api/telephone/appareils/d1')).toBe(true))
    await waitFor(() => expect(within(partie).queryByRole('heading', { name: 'Appareils appairés' })).toBeNull())
  })

  it('une écoute qui n’a pas pu s’ouvrir : le message du serveur, sans QR code', async () => {
    fakeApi({ ...ROUTES_DES_REGLAGES, 'GET /api/telephone': { ...OUVERT, urls: [], error: 'Le port 4318 est déjà pris.' } })
    open('#console-reglages-telephone')
    const partie = await screen.findByRole('region', { name: 'Téléphone' })
    expect(await within(partie).findByText(/Le port 4318 est déjà pris/)).toBeInTheDocument()
    expect(within(partie).queryByRole('img', { name: /QR code/ })).toBeNull()
  })

  it('la partie Serveur dit l’accès ouvert, son adresse et le nombre d’appareils', async () => {
    fakeApi({ ...ROUTES_DES_REGLAGES, 'GET /api/telephone': OUVERT, 'GET /api/status': { ...STATUS, server: { ...STATUS.server, phone: { active: true, urls: ['https://192.168.1.19:4318'], devices: 1 } } } })
    open('#console-reglages-serveur')
    const partie = await screen.findByRole('region', { name: 'Serveur local' })
    await waitFor(() => expect(partie).toHaveTextContent('Ouvert sur 192.168.1.19:4318, 1 appareil appairé'))
  })
})

describe('sur le téléphone', () => {
  it('la partie Téléphone nomme l’appareil, sans interrupteur ni appel aux routes du PC', async () => {
    const api = fakeApi({ ...ROUTES_DES_REGLAGES, 'GET /api/session': SESSION_DU_TELEPHONE })
    open('#console-reglages-telephone')
    const partie = await screen.findByRole('region', { name: 'Téléphone' })
    expect(await within(partie).findByText('Chrome sur Android')).toBeInTheDocument()
    expect(partie).toHaveTextContent('se gère sur le PC')
    expect(within(partie).queryByRole('switch')).toBeNull()
    expect(api.calls.some((c) => c.path === '/api/telephone')).toBe(false)
  })

  it('ce qui élargirait la politique est désactivé, avec « Se règle sur le PC », et le reste répond', async () => {
    const settings = { ...SETTINGS, allowlist: { custom: [], unlocked: [] } }
    const items = [
      { name: 'Remove-Item', level: 'destructive', category: 'fichiers', note: '', custom: false, unlocked: false },
      { name: 'cargo', level: 'sensitive', category: 'liste personnelle', note: '', custom: true },
    ]
    fakeApi({ ...ROUTES_DES_REGLAGES, 'GET /api/policy': { items }, 'GET /api/settings': settings, 'GET /api/session': SESSION_DU_TELEPHONE })
    open('#console-reglages')
    expect(await screen.findByRole('switch', { name: 'Mode de langage contraint' })).toBeDisabled()
    expect(screen.getByRole('switch', { name: 'Confirmer aussi les commandes de lecture' })).toBeDisabled()
    expect(screen.getByLabelText('Adresse d’Ollama')).toBeDisabled()
    expect(screen.getByLabelText('Adresse de SearXNG')).toBeDisabled()
    expect(screen.getByLabelText('Ajouter un dossier')).toBeDisabled()
    expect(screen.getByRole('button', { name: `Retirer ${SETTINGS.engine.roots[0]}` })).toBeDisabled()
    expect(screen.getByLabelText('Ajouter une commande à ta liste')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Lecture' })).toBeDisabled()
    // Le groupe « fichiers » est replié par défaut : le déplier reste possible, c'est de l'affichage.
    await userEvent.click(await screen.findByRole('button', { name: /Fichiers/ }))
    expect(await screen.findByRole('button', { name: 'Débloquer Remove-Item' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Retirer cargo' })).toBeDisabled()
    expect(screen.getAllByText(/Se règle sur le PC/).length).toBeGreaterThanOrEqual(4)
    // Ce qui n'élargit rien reste réglable depuis le téléphone : la recherche web, le modèle, les délais.
    expect(screen.getByRole('switch', { name: 'Chercher sur internet quand une question le demande' })).toBeEnabled()
    expect(screen.getByLabelText('Délai maximal d’une commande')).toBeEnabled()
  })

  it('sur le PC, les mêmes contrôles répondent et aucune note ne paraît', async () => {
    fakeApi({ ...ROUTES_DES_REGLAGES, 'GET /api/telephone': FERME })
    open('#console-reglages')
    expect(await screen.findByRole('switch', { name: 'Mode de langage contraint' })).toBeEnabled()
    expect(screen.getByLabelText('Adresse d’Ollama')).toBeEnabled()
    expect(screen.getByLabelText('Ajouter un dossier')).toBeEnabled()
    expect(screen.queryByText(/Se règle sur le PC/)).toBeNull()
  })
})

describe('journal et état de l’écoute', () => {
  it('une action faite depuis le téléphone porte le repère « Téléphone », et le fait « Depuis » nomme l’appareil', async () => {
    const entree: JournalEntry = { id: 'e1', at: '2026-11-15T14:05:00.000Z', kind: 'command', outcome: 'ok', title: 'Get-Date', data: { command: 'Get-Date', via: 'telephone', appareil: 'Chrome sur Android' } }
    fakeApi({ 'GET /api/journal': { entries: [entree], total: 1 } })
    open('#console-journal')
    const ligne = (await screen.findByRole('button', { name: /Get-Date/ })).closest('tr')
    expect(ligne).not.toBeNull()
    expect(within(ligne as HTMLElement).getByText('Téléphone')).toBeInTheDocument()
    await userEvent.click(within(ligne as HTMLElement).getByRole('button', { name: /Get-Date/ }))
    expect(await screen.findByText('Téléphone, Chrome sur Android')).toBeInTheDocument()
  })

  it('le tableau de bord dit la console ouverte aussi au téléphone, sans en faire une alerte', async () => {
    const status: PlatformStatus = { ...STATUS, server: { ...STATUS.server, phone: { active: true, urls: ['https://192.168.1.19:4318'], devices: 2 } } }
    fakeApi({ 'GET /api/status': status })
    open('#console')
    const connexions = await screen.findByRole('group', { name: 'Connexions' })
    expect(connexions).toHaveTextContent('Ouverte aussi au téléphone')
    expect(connexions).toHaveTextContent('192.168.1.19:4318 · 2 appareils')
    expect(screen.queryByText(/Console ouverte au réseau/)).toBeNull()
  })
})

describe('outils de la partie Téléphone', () => {
  it('codeLisible coupe le code en deux groupes de quatre', () => {
    expect(codeLisible('ABCD2345')).toBe('ABCD-2345')
    expect(codeLisible('ABC')).toBe('ABC')
  })

  it('cheminDuQr regroupe les modules foncés en traits, décalés de la marge', () => {
    expect(cheminDuQr(['0110', '1001'], 4)).toBe('M5 4h2v1h-2zM4 5h1v1h-1zM7 5h1v1h-1z')
    expect(cheminDuQr(['000'], 4)).toBe('')
  })
})
