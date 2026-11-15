/** Attendre qu'une page de la console soit rendue avant de la mesurer. Partagé par pile.spec.ts et defilement.spec.ts. */
import { expect, type Page } from '@playwright/test'

/**
 * Les requêtes en vol, suivies depuis le début du test. Après le premier chargement, waitForLoadState('networkidle') est déjà
 * atteint et rend la main tout de suite : il n'attend ni le module d'une page chargée à la demande, ni ses données.
 */
export function suivreLeReseau(page: Page): () => Promise<void> {
  let enVol = 0
  let dernier = Date.now()
  const plus = (): void => {
    enVol++
    dernier = Date.now()
  }
  const moins = (): void => {
    enVol = Math.max(0, enVol - 1)
    dernier = Date.now()
  }
  page.on('request', plus)
  page.on('requestfinished', moins)
  page.on('requestfailed', moins)
  // 500 ms sans requête en vol.
  return () => expect.poll(() => enVol === 0 && Date.now() - dernier >= 500, { timeout: 15_000, intervals: [100] }).toBe(true)
}

/**
 * La page est rendue : l'attente d'une page chargée à la demande (« Chargement de la page ») a quitté la zone principale, son
 * h1 est là, et le réseau est calme. Mesurer avant, c'est mesurer l'attente (recette du commit candidat : Terminal, en
 * production, mesuré 5 ms après le changement d'ancre).
 */
export async function pageRendue(page: Page, calme: () => Promise<void>): Promise<void> {
  await expect(page.locator('main#contenu .ossature-attente')).toHaveCount(0)
  await expect(page.locator('main#contenu h1').first()).toBeAttached()
  await calme()
}
