/**
 * γ, la démo de la TUI : la session suit sa sortie jusqu'au bout (recette de P8 §2). En mouvement réduit, chaque scénario
 * montre sa session entière d'un coup. Le dernier contenu, la réponse, doit être dans le cadre sans faire défiler la région
 * à la main.
 * Ce qui cassait : le pied du cadre (attente, liste des tâches, invite) grandit dans le même rendu que la session, et la
 * hauteur visible de la région baisse. L'ancien test « tu étais en bas » échouait, et la session restait en haut. « Auditer un
 * site », le seul scénario à liste de tâches, est joué après « Observer la machine », pour que le pied grandisse au changement.
 * À 320 × 568 et 1440 × 900 : le scénario de départ, puis les quatre onglets.
 * Rien ne part : la démo ne parle pas au serveur, et toute requête autre que GET ou HEAD est coupée et comptée.
 */
import { expect, test, type Page } from '@playwright/test'

const SCENARIOS = ['Auditer un site', 'Refus de la politique', 'Corriger du code', 'Observer la machine'] as const

/** Ce qui reste de la session sous le bas du cadre, et si son dernier élément est dans le cadre. */
const finDeSession = (page: Page) =>
  page.evaluate(() => {
    const flux = document.querySelector<HTMLElement>('#demo .tui-flux')
    if (!flux) return null
    const dernier = flux.lastElementChild
    const bas = flux.getBoundingClientRect().bottom
    return {
      sous: Math.round(flux.scrollHeight - flux.clientHeight - flux.scrollTop),
      dernierDedans: !dernier || dernier.getBoundingClientRect().bottom <= bas + 1,
      dernier: (dernier?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
    }
  })

for (const [width, height] of [
  [320, 568],
  [1440, 900],
] as const) {
  test.describe(`γ à ${width} × ${height}, mouvement réduit`, () => {
    test.use({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: width < 900 })

    test('la réponse de chaque scénario est dans le cadre', async ({ page, context }) => {
      let ecritures = 0
      await context.route('**/api/**', (route) => {
        if (['GET', 'HEAD'].includes(route.request().method())) return route.continue()
        ecritures++
        return route.abort()
      })
      await page.goto('/')
      const demo = page.locator('#demo')
      await demo.scrollIntoViewIfNeeded()
      await expect(demo.getByRole('region', { name: 'Session de la TUI' })).toBeVisible()

      const verifier = async (nom: string): Promise<void> => {
        await expect.poll(async () => (await finDeSession(page))?.sous ?? -1, { message: `« ${nom} » : px de session sous le bas du cadre` }).toBeLessThanOrEqual(1)
        const fin = await finDeSession(page)
        expect(fin?.dernierDedans, `« ${nom} » : le dernier élément (« ${fin?.dernier} ») est dans le cadre`).toBe(true)
      }

      await verifier('Observer la machine, au chargement')
      for (const nom of SCENARIOS) {
        const onglet = demo.getByRole('tab', { name: nom })
        await onglet.click()
        await expect(onglet).toHaveAttribute('aria-selected', 'true')
        await verifier(nom)
      }
      expect(ecritures, 'requêtes autres que GET vers /api').toBe(0)
    })
  })
}
