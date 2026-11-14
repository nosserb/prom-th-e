/** Parcours principaux de la console, dans un navigateur simulé, avec un faux serveur local. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { ModuleInfo } from '@shared/types.ts'
import App from '@/App.tsx'
import { ConfirmCommand } from '@/console/command.tsx'
import { STATUS, fakeApi, ndjson, offlineApi, preview, verdict } from './fakeApi.ts'

const open = (hash: string): void => {
  window.location.hash = hash
  render(<App />)
}

/** Le bouton qui confirme ne répond qu'une fois armé, à la fin de l'entrée du dialogue (240 ms). */
const armed = async (button: HTMLElement): Promise<HTMLElement> => {
  await waitFor(() => expect(button).toHaveAttribute('data-arme'))
  return button
}

const CONFIG_MODULE: ModuleInfo = {
  id: 'config',
  letter: 'η',
  title: 'Configuration de la machine',
  objective: 'Relever les réglages de sécurité de cette machine.',
  perimeter: 'Commandes PowerShell de lecture. Rien n’est modifié.',
  results: 'Un constat par réglage.',
  input: 'none',
  fields: [],
  commands: ['Get-NetFirewallProfile | Select-Object Name, Enabled | ConvertTo-Json -Compress'],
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
    expect(within(await screen.findByRole('group', { name: 'Cerveau' })).getByText('promethee:latest')).toBeInTheDocument()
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
    expect(within(await screen.findByRole('group', { name: 'Cerveau' })).getByText('Ollama injoignable')).toBeInTheDocument()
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
    await user.click(await armed(within(dialog).getByRole('button', { name: 'Exécuter' })))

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
    await user.click(await armed(execute))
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

describe('armement de la confirmation', () => {
  /** Relève chaque appui sur Entrée qui tombe sur un bouton « Exécuter » ou « Lancer », et dit s'il était déjà armé. */
  const watchConfirm = (): { hits: { armed: boolean; repeat: boolean }[]; stop(): void } => {
    const hits: { armed: boolean; repeat: boolean }[] = []
    const note = (e: KeyboardEvent): void => {
      const target = e.target
      if (e.key === 'Enter' && target instanceof HTMLButtonElement && /^(Exécuter|Lancer)$/.test(target.textContent?.trim() ?? '')) hits.push({ armed: target.hasAttribute('data-arme'), repeat: e.repeat })
    }
    document.addEventListener('keydown', note, true)
    return { hits, stop: () => document.removeEventListener('keydown', note, true) }
  }

  it('Entrée maintenue dans le terminal : le dialogue s’ouvre, la répétition ne l’exécute pas, un nouvel appui l’exécute', async () => {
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
    const input = await screen.findByRole('textbox', { name: 'Commande PowerShell' })
    await waitFor(() => expect(input).toBeEnabled())
    const user = userEvent.setup({ delay: 20 })
    await user.type(input, 'Get-Date')
    const seen = watchConfirm()
    // 40 appuis à 20 ms d'écart : la touche reste enfoncée bien au-delà de l'entrée du dialogue.
    await user.keyboard('{Enter>40/}')
    seen.stop()

    expect(api.calls.some((c) => c.path === '/api/engine/run')).toBe(false)
    expect(screen.getByRole('dialog', { name: 'Exécuter cette commande ?' })).toBeInTheDocument()
    // La répétition a bien atteint le bouton, pendant l'entrée puis une fois armé.
    expect(seen.hits.some((h) => h.repeat && !h.armed)).toBe(true)
    expect(seen.hits.some((h) => h.repeat && h.armed)).toBe(true)

    await user.keyboard('{Enter}')
    expect(await screen.findByText('jeudi 12 novembre 2026')).toBeInTheDocument()
    expect(api.calls.filter((c) => c.path === '/api/engine/run')).toHaveLength(1)
  })

  it('une activation à 100 ms ne lance rien, une activation après 240 ms lance', () => {
    vi.useFakeTimers()
    try {
      const onConfirm = vi.fn()
      render(<ConfirmCommand preview={preview('Get-Date', verdict('read'))} source="terminal" onConfirm={onConfirm} onCancel={() => undefined} />)
      const execute = screen.getByRole('button', { name: 'Exécuter' })
      expect(execute).toHaveFocus()
      // Les 240 ms partent de la première image peinte (B-decisions 13) : la fausse horloge en peint une toutes les 16 ms.
      act(() => {
        vi.advanceTimersToNextFrame()
      })

      act(() => vi.advanceTimersByTime(100))
      expect(fireEvent.keyDown(execute, { key: 'Enter' })).toBe(false)
      // Seules Entrée et Espace sont retenues : la navigation au clavier reste libre pendant l'entrée.
      expect(fireEvent.keyDown(execute, { key: 'Tab', shiftKey: true })).toBe(true)
      fireEvent.click(execute)
      expect(onConfirm).not.toHaveBeenCalled()

      act(() => vi.advanceTimersByTime(139))
      expect(execute).not.toHaveAttribute('data-arme')
      act(() => vi.advanceTimersByTime(1))
      expect(execute).toHaveAttribute('data-arme')
      expect(fireEvent.keyDown(execute, { key: 'Enter', repeat: true })).toBe(false)
      expect(fireEvent.keyDown(execute, { key: 'Enter' })).toBe(true)
      fireEvent.click(execute)
      expect(onConfirm).toHaveBeenCalledOnce()
      expect(onConfirm).toHaveBeenCalledWith(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('Entrée maintenue sur « Lancer » : le dialogue s’ouvre et l’audit ne part pas', async () => {
    const api = fakeApi({
      'GET /api/audits/modules': { modules: [CONFIG_MODULE] },
      'GET /api/audits/history': { runs: [] },
      'GET /api/scope': { targets: [] },
      'POST /api/audits/run': () => ndjson([{ type: 'error', message: 'ne doit pas partir' }]),
    })
    open('#console-audit-config')
    const user = userEvent.setup({ delay: 20 })
    const launch = await screen.findByRole('button', { name: 'Lancer configuration de la machine' })
    launch.focus()
    const seen = watchConfirm()
    await user.keyboard('{Enter>40/}')
    seen.stop()

    expect(api.calls.some((c) => c.path === '/api/audits/run')).toBe(false)
    expect(screen.getByRole('dialog', { name: 'Lancer « Configuration de la machine » ?' })).toBeInTheDocument()
    expect(seen.hits.some((h) => h.repeat && h.armed)).toBe(true)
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
    // Le champ de la cible prend le focus à l'ouverture, pas la croix (UX C2 : ne pas régresser en passant à la primitive).
    expect(within(dialog).getByPlaceholderText('exemple.fr')).toHaveFocus()
    await user.type(within(dialog).getByPlaceholderText('exemple.fr'), 'labo.test')
    const add = within(dialog).getByRole('button', { name: /Ajouter au périmètre/ })
    expect(add).toBeDisabled()
    await user.click(within(dialog).getByRole('checkbox', { name: /J’atteste/ }))
    await user.click(add)
    await waitFor(() => expect(api.calls.find((c) => c.method === 'POST' && c.path === '/api/scope')?.body).toEqual({ host: 'labo.test', note: '', includeSubdomains: false, attest: true }))
  })
})
