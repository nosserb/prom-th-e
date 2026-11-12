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
  webServer: {
    command: 'node server/index.ts',
    url: `http://127.0.0.1:${PORT}/api/session`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { PROMETHEE_PORT: String(PORT), PROMETHEE_DATA: 'test-results/donnees-e2e', PROMETHEE_TUI: 'test-results/tui-e2e' },
  },
})
