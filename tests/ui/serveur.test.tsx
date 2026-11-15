/**
 * Réglages, partie Serveur (relevé de l’UX) : « accessible » ou « inaccessible depuis le réseau » suit l’adresse d’écoute, avec
 * le même test que le tableau de bord (`enLocal`, lib/reseau.ts). Avant, la phrase disait « inaccessible » quelle que soit
 * l’adresse.
 */
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import App from '@/App.tsx'
import { fakeApi, STATUS } from './fakeApi.ts'

/** Le texte de la ligne « Écoute » de la partie Serveur, une fois l’adresse lue. */
async function ecoute(listen: string): Promise<string> {
  fakeApi({ 'GET /api/status': { ...STATUS, server: { ...STATUS.server, listen } } })
  window.location.hash = '#console-reglages'
  render(<App />)
  const partie = await screen.findByRole('region', { name: 'Serveur local' })
  const adresse = await within(partie).findByText(listen)
  return adresse.parentElement?.textContent ?? ''
}

describe('Réglages, partie Serveur : l’adresse d’écoute dit si le serveur est joignable depuis le réseau', () => {
  it('0.0.0.0 : « accessible depuis le réseau »', async () => {
    const texte = await ecoute('0.0.0.0:4317')
    expect(texte).toContain('accessible depuis le réseau')
    expect(texte).not.toContain('inaccessible')
  })

  it('la boucle locale : « inaccessible depuis le réseau »', async () => {
    expect(await ecoute('127.0.0.1:4317')).toContain('inaccessible depuis le réseau')
  })
})
