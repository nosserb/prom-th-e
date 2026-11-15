/**
 * Mode full cyber dans l'interface : l'interrupteur des Réglages (Cerveau) demande une confirmation qui dit le cadre et la
 * responsabilité avant d'activer, affiche ensuite le rappel, et le Cerveau porte une pastille tant que le mode est actif.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '@/App.tsx'
import { type Call, SETTINGS, STATUS, fakeApi } from './fakeApi.ts'

const MODELE = 'promethee:latest'
const reglages = { 'GET /api/policy': { items: [] }, 'GET /api/models': { installed: STATUS.models.installed, selected: MODELE } }

/** Le bouton qui confirme ne répond qu'une fois armé, à la fin de l'entrée du dialogue (240 ms). */
const arme = async (button: HTMLElement): Promise<HTMLElement> => {
  await waitFor(() => expect(button).toHaveAttribute('data-arme'))
  return button
}

afterEach(() => vi.unstubAllGlobals())

describe('Réglages : le mode full cyber', () => {
  it('demande confirmation, dit le cadre et la responsabilité, puis enregistre et affiche le rappel', async () => {
    const { calls } = fakeApi({ ...reglages, 'PUT /api/settings': (call: Call) => ({ ...SETTINGS, ...(call.body as { fullCyber?: boolean }) }) })
    window.location.hash = '#console-reglages'
    render(<App />)
    const user = userEvent.setup()
    const partie = await screen.findByRole('region', { name: 'Cerveau' })
    const bascule = within(partie).getByRole('switch', { name: 'Mode full cyber' })
    expect(bascule).not.toBeChecked()

    // Cliquer n'enregistre rien tout de suite : une confirmation s'ouvre d'abord
    await user.click(bascule)
    const dialogue = await screen.findByRole('alertdialog')
    expect(dialogue).toHaveTextContent('Activer le mode full cyber ?')
    expect(dialogue).toHaveTextContent('sans retenue')
    expect(dialogue).toHaveTextContent('white hat')
    expect(dialogue).toHaveTextContent('Le créateur de Prométhée décline toute responsabilité')
    expect(dialogue).toHaveTextContent('ne touche pas aux protections d’exécution')
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)

    await user.click(await arme(within(dialogue).getByRole('button', { name: 'Activer' })))
    await waitFor(() => expect(bascule).toBeChecked())
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.body)).toEqual([{ fullCyber: true }])
    expect(await screen.findByText('Mode full cyber activé')).toBeInTheDocument()
    expect(partie).toHaveTextContent('Tu es seul responsable de la légalité de ce que tu fais.')

    // Le couper repart sans dialogue
    await user.click(bascule)
    await waitFor(() => expect(bascule).not.toBeChecked())
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.body)).toEqual([{ fullCyber: true }, { fullCyber: false }])
  })

  it('annuler la confirmation n’active rien', async () => {
    const { calls } = fakeApi(reglages)
    window.location.hash = '#console-reglages'
    render(<App />)
    const user = userEvent.setup()
    const partie = await screen.findByRole('region', { name: 'Cerveau' })
    await user.click(within(partie).getByRole('switch', { name: 'Mode full cyber' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Annuler' }))
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
    expect(within(partie).getByRole('switch', { name: 'Mode full cyber' })).not.toBeChecked()
  })
})

describe('Réglages : le mode auto', () => {
  it('n’apparaît que sous full cyber, et son activation est confirmée', async () => {
    const { calls } = fakeApi({ ...reglages, 'GET /api/settings': { ...SETTINGS, fullCyber: true }, 'PUT /api/settings': (call: Call) => ({ ...SETTINGS, fullCyber: true, ...(call.body as { autoRun?: boolean }) }) })
    window.location.hash = '#console-reglages'
    render(<App />)
    const user = userEvent.setup()
    const partie = await screen.findByRole('region', { name: 'Cerveau' })
    const bascule = within(partie).getByRole('switch', { name: 'Exécuter les commandes automatiquement (mode auto)' })
    expect(bascule).not.toBeChecked()

    await user.click(bascule)
    const dialogue = await screen.findByRole('alertdialog')
    expect(dialogue).toHaveTextContent('sans te les faire valider une par une')
    expect(dialogue).toHaveTextContent('destructrice, interdite ou visant une cible hors du périmètre déclaré n’est jamais lancée automatiquement')
    await user.click(await arme(within(dialogue).getByRole('button', { name: 'Activer' })))
    await waitFor(() => expect(bascule).toBeChecked())
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.body)).toEqual([{ autoRun: true }])
  })

  it('full cyber coupé : pas d’interrupteur de mode auto', async () => {
    fakeApi({ ...reglages, 'GET /api/settings': { ...SETTINGS, fullCyber: false } })
    window.location.hash = '#console-reglages'
    render(<App />)
    const partie = await screen.findByRole('region', { name: 'Cerveau' })
    expect(within(partie).queryByRole('switch', { name: 'Exécuter les commandes automatiquement (mode auto)' })).toBeNull()
  })
})

describe('Cerveau : la pastille du mode full cyber', () => {
  const cerveau = { 'GET /api/brain/conversations': { conversations: [] }, 'GET /api/tui/sessions': { sessions: [] } }

  it('apparaît quand le mode est actif et mène aux Réglages', async () => {
    fakeApi({ ...cerveau, 'GET /api/status': { ...STATUS, fullCyber: true } })
    window.location.hash = '#console-ia'
    render(<App />)
    const pastille = await screen.findByRole('link', { name: 'full cyber' })
    expect(pastille).toHaveAttribute('href', '#console-reglages')
  })

  it('dit « auto » quand le mode auto est aussi actif', async () => {
    fakeApi({ ...cerveau, 'GET /api/status': { ...STATUS, fullCyber: true, autoRun: true } })
    window.location.hash = '#console-ia'
    render(<App />)
    expect(await screen.findByRole('link', { name: 'full cyber · auto' })).toBeInTheDocument()
  })

  it('absente quand le mode est coupé', async () => {
    fakeApi({ ...cerveau, 'GET /api/status': { ...STATUS, fullCyber: false } })
    window.location.hash = '#console-ia'
    render(<App />)
    await screen.findByText('propose des commandes')
    expect(screen.queryByRole('link', { name: 'full cyber' })).toBeNull()
  })
})
