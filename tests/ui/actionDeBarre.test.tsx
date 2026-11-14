/**
 * La place d'action de la barre haute (P1, RESP 5.1) : une page y pose son bouton en forme étroite, le garde chez elle en large.
 * Le journal est remplacé ici par une page d'essai qui s'en sert.
 */
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from '@/App.tsx'
import { fakeApi } from './fakeApi.ts'

vi.mock('@/console/Journal.tsx', async () => {
  const { ActionDeBarre, useActionDeBarre } = await import('@/console/actionDeBarre.tsx')
  function PageDEssai() {
    const dansLaBarre = useActionDeBarre()
    const bouton = <button type="button">Exemples</button>
    return (
      <section>
        <h1>Journal</h1>
        <ActionDeBarre>{bouton}</ActionDeBarre>
        {dansLaBarre ? null : bouton}
      </section>
    )
  }
  return { default: PageDEssai }
})

const open = (hash: string): void => {
  window.location.hash = hash
  render(<App />)
}

describe('place d’action de la barre haute', () => {
  it('en étroit, le bouton de la page est dans la barre, après le menu et avant le contenu', async () => {
    fakeApi()
    open('#console-journal')
    await screen.findByRole('heading', { level: 1, name: 'Journal' })
    const barre = screen.getByRole('banner')
    const bouton = within(barre).getByRole('button', { name: 'Exemples' })
    expect(screen.getAllByRole('button', { name: 'Exemples' })).toHaveLength(1)
    const user = userEvent.setup()
    await user.tab()
    await user.tab()
    expect(within(barre).getByRole('button', { name: 'Ouvrir le menu' })).toHaveFocus()
    await user.tab()
    expect(bouton).toHaveFocus()
  })

  it('en large, il n’y a pas de barre : la page garde son bouton', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
      matches: query === '(width >= 56.25rem)',
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }))
    fakeApi()
    open('#console-journal')
    await screen.findByRole('heading', { level: 1, name: 'Journal' })
    expect(screen.queryByRole('banner')).not.toBeInTheDocument()
    expect(within(screen.getByRole('main')).getByRole('button', { name: 'Exemples' })).toBeInTheDocument()
  })
})
