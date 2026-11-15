/**
 * Page d’un module réseau, rangée des puces du périmètre et note sous les champs (recette du QA, C-recette-P5-2.md, et
 * C-arbitrage-P6-2.md §2) :
 * - « Ton périmètre : » est l’étiquette visible de la rangée, et c’est elle qui nomme le groupe de puces (plus de nom caché) ;
 * - la note ne dit « qui ne contient que cette machine » que sur un périmètre lu et vide. Ni pendant la lecture de /api/scope,
 *   ni après son échec : une liste vide par défaut n’est pas un périmètre vide.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ModuleInfo, ScopeTarget } from '@shared/types.ts'
import App from '@/App.tsx'
import { fr } from '@/lib/format.ts'
import { fakeApi } from './fakeApi.ts'

const PORTS: ModuleInfo = {
  id: 'ports',
  letter: 'β',
  title: 'Ports autorisés',
  objective: 'Comparer les ports réellement ouverts à ceux que tu attends.',
  perimeter: 'Connexions TCP vers la cible.',
  results: 'Un constat par port inattendu.',
  input: 'target',
  fields: [{ key: 'target', label: 'Cible', help: 'Nom d’hôte ou adresse IP, dans ton périmètre autorisé.', placeholder: '127.0.0.1', required: true }],
  commands: [],
}
const CIBLE: ScopeTarget = { id: 'f'.repeat(16), host: 'labo.test', note: '', includeSubdomains: false, attestedAt: '2026-11-12T10:00:00.000Z' }
const MACHINE = 'qui ne contient que cette machine'
/** L'étiquette telle qu'écrite, espace insécable comprise : le nom calculé d'un rôle n'est pas normalisé. */
const ETIQUETTE = fr('Ton périmètre :')

/** Ouvre la page des ports. `scope` : la réponse de /api/scope, ou `'jamais'` pour une lecture qui ne finit pas. */
function ouvrir(scope: { targets: ScopeTarget[] } | Response | 'jamais'): ReturnType<typeof fakeApi> {
  const api = fakeApi({
    'GET /api/audits/modules': { modules: [PORTS] },
    'GET /api/audits/history': { runs: [] },
    ...(scope === 'jamais' ? {} : { 'GET /api/scope': scope }),
  })
  if (scope === 'jamais') {
    const repond = globalThis.fetch
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL | Request, init?: RequestInit) => {
        const chemin = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'http://127.0.0.1:4317').pathname
        return chemin === '/api/scope' ? new Promise<Response>(() => undefined) : repond(input, init)
      }),
    )
  }
  window.location.hash = '#console-audit-ports'
  render(<App />)
  return api
}

/** La note sous les champs, une fois la page du module rendue. */
const note = async (): Promise<HTMLElement> => screen.findByText(/Ce module envoie du trafic vers la cible/)

describe('module réseau : la rangée des puces et la note du périmètre', () => {
  it('« Ton périmètre : » est visible en tête de la rangée et nomme le groupe des puces', async () => {
    ouvrir({ targets: [CIBLE] })
    const groupe = await screen.findByRole('group', { name: ETIQUETTE })
    expect(groupe).not.toHaveAttribute('aria-label')
    const etiquette = within(groupe).getByText(/^Ton périmètre\s:$/)
    expect(groupe.firstElementChild).toBe(etiquette)
    expect(await within(groupe).findByRole('button', { name: 'labo.test' })).toBeInTheDocument()
    expect(within(groupe).getByRole('button', { name: '127.0.0.1' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Choisir dans le périmètre' })).toBeNull()
  })

  it('périmètre lu et vide : la note dit qu’il ne contient que cette machine', async () => {
    ouvrir({ targets: [] })
    await waitFor(async () => expect((await note()).textContent).toContain(MACHINE))
  })

  it('périmètre lu avec une cible : la note s’arrête après « autorisé »', async () => {
    ouvrir({ targets: [CIBLE] })
    await screen.findByRole('button', { name: 'labo.test' })
    expect((await note()).textContent).toMatch(/périmètre autorisé\.$/)
  })

  it('périmètre pas encore lu : la note s’arrête après « autorisé », la puce 127.0.0.1 est déjà là', async () => {
    ouvrir('jamais')
    expect((await note()).textContent).toMatch(/périmètre autorisé\.$/)
    expect((await note()).textContent).not.toContain(MACHINE)
    expect(screen.getByRole('group', { name: ETIQUETTE })).toBeInTheDocument()
  })

  it('lecture du périmètre en échec : la note s’arrête après « autorisé »', async () => {
    const api = ouvrir(new Response(JSON.stringify({ error: { code: 'internal', message: 'Lecture du périmètre impossible.' } }), { status: 500, headers: { 'Content-Type': 'application/json' } }))
    await waitFor(() => expect(api.calls.some((c) => c.path === '/api/scope')).toBe(true))
    await new Promise((r) => setTimeout(r, 50))
    expect((await note()).textContent).toMatch(/périmètre autorisé\.$/)
    expect((await note()).textContent).not.toContain(MACHINE)
  })
})
