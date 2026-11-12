/** Parcours principaux de la console, dans un navigateur simulé, avec un faux serveur local. */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from '@/App.tsx'
import { STATUS, fakeApi, ndjson, offlineApi, preview, verdict } from './fakeApi.ts'

const open = (hash: string): void => {
  window.location.hash = hash
  render(<App />)
}

describe('connexion au serveur local', () => {
  it('sans serveur, la console dit qu’elle est déconnectée et ne simule rien', async () => {
    offlineApi()
    open('#console')
    expect(await screen.findByRole('heading', { name: 'Le moteur local n’est pas connecté' })).toBeInTheDocument()
    expect(screen.getByText('npm start')).toBeInTheDocument()
    expect(screen.queryByText('Tableau de bord', { selector: 'h1' })).not.toBeInTheDocument()
  })
})

describe('tableau de bord', () => {
  it('affiche l’état mesuré et des états vides tant qu’il n’y a pas de données', async () => {
    fakeApi()
    open('#console')
    expect(await screen.findByRole('heading', { name: 'Tableau de bord' })).toBeInTheDocument()
    expect(await screen.findByText('promethee:latest', { selector: '.systeme-titre' })).toBeInTheDocument()
    expect(screen.getByText('5.1.26100.9818')).toBeInTheDocument()
    expect(screen.getByText('152 commandes autorisées')).toBeInTheDocument()
    expect(screen.getByText('Aucune commande pour l’instant')).toBeInTheDocument()
    expect(screen.getByText('Pas encore de réponse')).toBeInTheDocument()
    expect(screen.getByText('Aucune alerte')).toBeInTheDocument()
    expect(screen.getByText('Serveur Prométhée 2.0.0 démarré')).toBeInTheDocument()
  })

  it('signale Ollama injoignable et le moteur indisponible', async () => {
    fakeApi({
      'GET /api/status': {
        ...STATUS,
        ollama: { ...STATUS.ollama, available: false, version: null, latencyMs: null, error: 'Ollama ne répond pas sur http://127.0.0.1:11434.' },
        models: { installed: [], loaded: [], selected: null },
        engine: { ...STATUS.engine, available: false, version: null, error: 'PowerShell est introuvable.' },
      },
    })
    open('#console')
    expect(await screen.findByText('Ollama injoignable', { selector: '.systeme-titre' })).toBeInTheDocument()
    expect(screen.getByText('PowerShell indisponible')).toBeInTheDocument()
    expect(screen.getByText('PowerShell est introuvable.')).toBeInTheDocument()
  })
})

describe('terminal', () => {
  const start = async () => {
    const user = userEvent.setup()
    const input = await screen.findByRole('textbox', { name: 'Commande PowerShell' })
    await waitFor(() => expect(input).toBeEnabled())
    return { user, input }
  }

  it('lecture : analyse, confirmation humaine, puis exécution et sortie', async () => {
    const api = fakeApi({
      'POST /api/engine/preview': preview('Get-Date', verdict('read')),
      'POST /api/engine/run': () =>
        ndjson([
          { type: 'start', execId: 'b'.repeat(16), startedAt: '2026-11-12T10:00:00.000Z' },
          { type: 'out', stream: 'stdout', text: 'jeudi 12 novembre 2026\n' },
          { type: 'end', exitCode: 0, durationMs: 420, cancelled: false, timedOut: false, truncated: false },
        ]),
    })
    open('#console-terminal')
    const { user, input } = await start()
    await user.type(input, 'Get-Date{Enter}')

    const dialog = await screen.findByRole('dialog', { name: 'Exécuter cette commande ?' })
    expect(api.calls.some((c) => c.path === '/api/engine/run')).toBe(false)
    expect(within(dialog).getByText('Lecture seule : la commande ne modifie rien.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Exécuter' }))

    expect(await screen.findByText('jeudi 12 novembre 2026')).toBeInTheDocument()
    expect(screen.getByText('code 0')).toBeInTheDocument()
    expect(api.calls.find((c) => c.path === '/api/engine/run')?.body).toEqual({ ticket: 'a'.repeat(32), confirm: true, acknowledge: false, confirmation: 'human' })
  })

  it('refus : les raisons s’affichent, aucune exécution n’est demandée', async () => {
    const api = fakeApi({
      'POST /api/engine/preview': preview('Remove-Item x', verdict('denied', { reasons: [{ code: 'destructive', message: 'Remove-Item est une commande destructrice, refusée par défaut.', severity: 'block' }] })),
    })
    open('#console-terminal')
    const { user, input } = await start()
    await user.type(input, 'Remove-Item x{Enter}')
    expect(await screen.findByText('Remove-Item est une commande destructrice, refusée par défaut.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.calls.some((c) => c.path === '/api/engine/run')).toBe(false)
  })

  it('sensible : impossible d’exécuter sans cocher la confirmation', async () => {
    const api = fakeApi({
      'POST /api/engine/preview': preview('Set-Content a.txt x', verdict('sensitive', { writes: ['C:\\Users\\essai\\a.txt'] })),
      'POST /api/engine/run': () => ndjson([{ type: 'start', execId: 'b'.repeat(16), startedAt: '' }, { type: 'end', exitCode: 0, durationMs: 80, cancelled: false, timedOut: false, truncated: false }]),
    })
    open('#console-terminal')
    const { user, input } = await start()
    await user.type(input, 'Set-Content a.txt x{Enter}')
    const dialog = await screen.findByRole('dialog', { name: 'Commande sensible à confirmer' })
    const execute = within(dialog).getByRole('button', { name: 'Exécuter' })
    expect(execute).toBeDisabled()
    expect(within(dialog).getByText('C:\\Users\\essai\\a.txt')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('checkbox'))
    expect(execute).toBeEnabled()
    await user.click(execute)
    await waitFor(() => expect(api.calls.find((c) => c.path === '/api/engine/run')?.body).toMatchObject({ acknowledge: true, confirmation: 'human' }))
  })

  it('annuler la confirmation n’exécute rien', async () => {
    const api = fakeApi({ 'POST /api/engine/preview': preview('Get-Date', verdict('read')) })
    open('#console-terminal')
    const { user, input } = await start()
    await user.type(input, 'Get-Date{Enter}')
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Annuler' }))
    expect(await screen.findByText('Non exécutée : tu as annulé la confirmation.')).toBeInTheDocument()
    expect(api.calls.some((c) => c.path === '/api/engine/run')).toBe(false)
  })

  it('« cd » et « clear » sont traités par le terminal, sans PowerShell', async () => {
    const api = fakeApi({ 'POST /api/engine/cwd': (call) => ({ cwd: `C:\\Users\\essai\\${(call.body as { to: string }).to}` }) })
    open('#console-terminal')
    const { user, input } = await start()
    await user.type(input, 'cd Bureau{Enter}')
    expect(await screen.findByText('Dossier courant : C:\\Users\\essai\\Bureau')).toBeInTheDocument()
    await user.type(input, 'clear{Enter}')
    await waitFor(() => expect(screen.queryByText('Dossier courant : C:\\Users\\essai\\Bureau')).not.toBeInTheDocument())
    expect(api.calls.some((c) => c.path === '/api/engine/preview')).toBe(false)
  })

  it('moteur indisponible : la saisie est bloquée et la raison est donnée', async () => {
    fakeApi({ 'GET /api/status': { ...STATUS, engine: { ...STATUS.engine, available: false, error: 'PowerShell est introuvable.' } } })
    open('#console-terminal')
    expect(await screen.findByText(/Le moteur d’exécution n’est pas disponible/)).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Commande PowerShell' })).toBeDisabled()
  })
})

describe('audits', () => {
  it('déclarer une cible exige l’attestation', async () => {
    const api = fakeApi({
      'GET /api/scope': { targets: [] },
      'GET /api/audits/modules': { modules: [] },
      'POST /api/scope': (call) => ({ id: 'x1', host: (call.body as { host: string }).host, note: '', includeSubdomains: false, attestedAt: '2026-11-12T10:00:00.000Z' }),
    })
    open('#console-audits')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Déclarer une cible/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Déclarer une cible' })
    await user.type(within(dialog).getByPlaceholderText('exemple.fr'), 'labo.test')
    const add = within(dialog).getByRole('button', { name: /Ajouter au périmètre/ })
    expect(add).toBeDisabled()
    await user.click(within(dialog).getByRole('checkbox', { name: /J’atteste/ }))
    await user.click(add)
    await waitFor(() => expect(api.calls.find((c) => c.method === 'POST' && c.path === '/api/scope')?.body).toEqual({ host: 'labo.test', note: '', includeSubdomains: false, attest: true }))
  })
})
