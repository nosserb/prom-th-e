/**
 * Fermer un calque ne déplace pas la page et laisse le focus à son ouvreur, par Échap comme par un appui sur le voile (M6 :
 * le focus est rendu à l'ouvreur, il ne déplace rien ; constats Q-MVT-1 et Q-MVT-2 du Motion, phase D).
 * - 390 × 844, au doigt : le menu de la console, ouvert depuis la barre collante, la page défilée. Fermé sans choix, la page
 *   reste où elle était. Sans `preventScroll`, le focus rendu au bouton de la barre la remontait de 422 px.
 * - 1440 × 900 à la souris, 390 × 844 au doigt : un appui sur le voile ferme le menu ou « Déclarer une cible », et le focus
 *   reste sur l'ouvreur. Sans `preventDefault` au `mousedown` du voile, le focus revenait puis l'appui le donnait à body.
 * - Une notification fermée au clavier rend le focus au bouton du menu sans déplacer la page.
 * - Le menu « Sections » de la présentation, fermé par Échap, rend le focus à son bouton sans déplacer la page.
 * Chaque ouverture est un appui à l'endroit du bouton, comme une personne : click() le ferait d'abord défiler pour le montrer.
 * Toute requête qui n'est pas un GET est coupée : rien ne s'exécute, rien ne s'écrit. L'erreur de la notification vient de
 * l'export du journal (une lecture), intercepté comme dans pile.spec.ts.
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { pageRendue, suivreLeReseau } from './rendu.ts'

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => (route.request().method() === 'GET' ? route.continue() : route.abort()))
})

/** Un appui au centre d'un élément, au doigt ou à la souris, sans le faire défiler d'abord. */
async function appuyerSur(page: Page, cible: Locator, doigt: boolean): Promise<void> {
  const b = await cible.boundingBox()
  if (!b) throw new Error('élément sans boîte')
  if (doigt) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
  else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
}

/** Un appui sur le voile visible, hors du panneau : le premier point des bords où le voile est l'élément du dessus. */
async function appuyerSurLeVoile(page: Page, voile: '.volet-voile' | '.calque-voile', doigt: boolean): Promise<void> {
  const point = await page.evaluate((sel) => {
    const voiles = [...document.querySelectorAll(sel)].filter((e) => e.checkVisibility({ visibilityProperty: true }))
    const [L, H] = [innerWidth, innerHeight]
    for (const [x, y] of [[L - 6, H / 2], [6, H / 2], [L / 2, 6], [L / 2, H - 6], [6, 6], [L - 6, 6]] as const)
      if (voiles.includes(document.elementFromPoint(x, y) as Element)) return { x, y }
    return null
  }, voile)
  expect(point, 'un point du voile hors du panneau').not.toBeNull()
  if (doigt) await page.touchscreen.tap(point!.x, point!.y)
  else await page.mouse.click(point!.x, point!.y)
}

/** Le calque est parti (sortie jouée, plus rien de visible dans #calques hors des notifications), et deux images ont passé. */
async function calqueParti(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => [...document.querySelectorAll('.volet-calque, .calque-voile')].every((e) => !e.checkVisibility({ visibilityProperty: true }))), { timeout: 5_000 })
    .toBe(true)
  await page.evaluate(() => new Promise((fin) => requestAnimationFrame(() => requestAnimationFrame(fin))))
}

const defilement = (page: Page): Promise<number> => page.evaluate(() => Math.round(scrollY))

test.describe('390 × 844, au doigt', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('fermer le menu sans choisir laisse la page où elle était, et le focus sur son bouton', async ({ page }) => {
    const calme = suivreLeReseau(page)
    await page.goto('/#console-reglages')
    await pageRendue(page, calme)
    await page.evaluate(() => window.scrollTo(0, Math.min(900, document.documentElement.scrollHeight - innerHeight - 300)))
    const y = await defilement(page)
    expect(y, 'la page défile assez pour que la mesure dise quelque chose').toBeGreaterThan(400)
    const menu = page.getByRole('button', { name: 'Ouvrir le menu' })
    const tiroir = page.getByRole('dialog', { name: 'Menu' })

    for (const fermer of ['Échap', 'voile'] as const) {
      await appuyerSur(page, menu, true)
      await expect(tiroir).toBeVisible()
      expect(await defilement(page), `ouvert (${fermer})`).toBe(y)
      if (fermer === 'Échap') await page.keyboard.press('Escape')
      else await appuyerSurLeVoile(page, '.volet-voile', true)
      await calqueParti(page)
      expect(await defilement(page), `fermé par ${fermer} : la page n'a pas bougé`).toBe(y)
      await expect(menu, `fermé par ${fermer} : le focus est sur le bouton du menu`).toBeFocused()
    }
  })

  test('une notification fermée au clavier rend le focus au bouton du menu sans déplacer la page', async ({ page }) => {
    const calme = suivreLeReseau(page)
    await page.route('**/api/journal/export**', (route) => route.fulfill({ status: 400, contentType: 'text/plain', body: 'export refusé par le test' }))
    await page.goto('/#console-journal')
    await pageRendue(page, calme)
    await appuyerSur(page, page.getByRole('button', { name: /^Exporter/ }), true)
    const croix = page.locator('[data-fermer-notification]')
    await expect(croix).toHaveCount(1)
    // Une erreur reste jusqu'à ce qu'on la ferme : elle suit sur les réglages, une page qui défile quelles que soient les données.
    await page.evaluate(() => {
      location.hash = '#console-reglages'
    })
    await expect(page).toHaveTitle('Réglages · Prométhée')
    await pageRendue(page, calme)
    await page.evaluate(() => window.scrollTo(0, Math.min(900, document.documentElement.scrollHeight - innerHeight - 300)))
    const y = await defilement(page)
    expect(y, 'la page défile assez pour que la mesure dise quelque chose').toBeGreaterThan(200)
    // Le focus vient du bouton du menu (dans la barre collante) et entre dans la pile : c'est là qu'il doit revenir.
    const menu = page.getByRole('button', { name: 'Ouvrir le menu' })
    await menu.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    await croix.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    await page.keyboard.press('Enter')
    await expect(croix).toHaveCount(0)
    await page.evaluate(() => new Promise((fin) => requestAnimationFrame(() => requestAnimationFrame(fin))))
    expect(await defilement(page), "la page n'a pas bougé").toBe(y)
    await expect(menu).toBeFocused()
  })

  test('le menu « Sections » de la présentation, fermé par Échap, laisse la page où elle était', async ({ page }) => {
    const calme = suivreLeReseau(page)
    await page.goto('/#accueil')
    await calme()
    await page.evaluate(() => window.scrollTo(0, 2500))
    const y = await defilement(page)
    expect(y).toBeGreaterThan(1000)
    const bouton = page.locator('.presentation-sections-bouton')
    await bouton.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    await expect(page.locator('.presentation-sections-lien').first()).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(bouton).toBeFocused()
    await page.evaluate(() => new Promise((fin) => requestAnimationFrame(() => requestAnimationFrame(fin))))
    expect(await defilement(page), "la page n'a pas bougé").toBe(y)
  })
})

for (const [largeur, hauteur, doigt] of [
  [1440, 900, false],
  [390, 844, true],
] as const) {
  test.describe(`${largeur} × ${hauteur}, ${doigt ? 'au doigt' : 'à la souris'}`, () => {
    test.use({ viewport: { width: largeur, height: hauteur }, hasTouch: doigt })

    test('un appui sur le voile ferme « Déclarer une cible » et laisse le focus sur son bouton', async ({ page }) => {
      const calme = suivreLeReseau(page)
      await page.goto('/#console-audits')
      await pageRendue(page, calme)
      const ouvreur = page.getByRole('button', { name: /Déclarer une cible/ })
      await ouvreur.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      const y = await defilement(page)
      await appuyerSur(page, ouvreur, doigt)
      await expect(page.getByRole('dialog')).toBeVisible()
      // Entrée finie : le voile est « ouvert ».
      await expect(page.locator('.calque-voile')).toHaveAttribute('data-etat', 'ouvert')
      await appuyerSurLeVoile(page, '.calque-voile', doigt)
      await calqueParti(page)
      await expect(page.getByRole('dialog')).toHaveCount(0)
      expect(await defilement(page), "la page n'a pas bougé").toBe(y)
      await expect(ouvreur).toBeFocused()
    })
  })
}
