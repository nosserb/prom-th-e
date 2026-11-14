import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { oublierLeGeste } from '@/lib/geste.ts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.location.hash = ''
  // Chaque test repart d'un document où personne n'a encore rien touché (MVT 11 : focus sur le h1 après un geste seulement).
  oublierLeGeste()
})

// jsdom n'implémente ni le défilement ni matchMedia.
Element.prototype.scrollIntoView = () => undefined
window.scrollTo = () => undefined
window.matchMedia = (query: string) => ({ matches: false, media: query, onchange: null, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false })
