import { defineConfig } from '@playwright/test'

const PORT = 4399

/**
 * Parcours de bout en bout dans le Chrome installé sur la machine.
 * Le serveur est lancé sur un port et un dossier de données à part : rien ne touche tes vraies données.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${PORT}`, channel: 'chrome', viewport: { width: 1360, height: 900 }, trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'node server/index.ts',
      url: `http://127.0.0.1:${PORT}/api/session`,
      reuseExistingServer: false,
      timeout: 60_000,
      // Recherche web coupée : les parcours ne dépendent pas du SearXNG de la machine (recherche.spec.ts le simule)
      // Accès téléphone (telephone.spec.ts) : sur 127.0.0.1:4396, l'adresse « du réseau local » des parcours. Rien n'écoute sur le Wi-Fi.
      env: { PROMETHEE_PORT: String(PORT), PROMETHEE_DATA: 'test-results/donnees-e2e', PROMETHEE_TUI: 'test-results/tui-e2e', PROMETHEE_SEARCH: '0', PROMETHEE_TELEPHONE_ADRESSES: '127.0.0.1', PROMETHEE_PORT_TELEPHONE: '4396' },
    },
    // L'atelier (atelier.spec.ts) n'existe qu'en développement : un serveur Vite à part, sur 4398, sans API.
    {
      command: 'node node_modules/vite/bin/vite.js --config tests/e2e/vite.atelier.config.ts',
      url: 'http://127.0.0.1:4398/',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
})
