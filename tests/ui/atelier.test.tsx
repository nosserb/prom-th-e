import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import App from '@/App.tsx'
import { offlineApi } from './fakeApi.ts'

describe('atelier des jetons', () => {
  it('s’ouvre sur #atelier en développement', async () => {
    offlineApi()
    window.location.hash = '#atelier'
    render(<App />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Atelier des jetons' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Styles de texte' })).toBeInTheDocument()
    for (const partie of ['Points à trancher par le CD', 'Boutons', 'Calques', 'Motifs']) {
      expect(screen.getByRole('heading', { level: 2, name: partie })).toBeInTheDocument()
    }
  })
})
