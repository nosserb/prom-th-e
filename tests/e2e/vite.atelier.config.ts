/**
 * Serveur de développement du parcours de l'atelier : l'atelier n'existe qu'en développement (App.tsx, `import.meta.env.DEV`).
 * Port et cache de dépendances à part, et aucun relais `/api` : il ne touche ni l'aperçu de développement (5173), ni son
 * cache, ni aucun serveur de l'API. L'atelier n'appelle pas l'API.
 */
import { defineConfig } from 'vite'
import base from '../../vite.config.ts'

export default defineConfig({
  ...base,
  cacheDir: 'node_modules/.vite-atelier',
  server: { host: '127.0.0.1', port: 4398, strictPort: true },
})
