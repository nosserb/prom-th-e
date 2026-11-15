/**
 * La pile des notifications en étroit, avec trois erreurs, à 390 et 320 (recette de P1, §2 et §3.1).
 * - Sur chaque page de la console, le contenu commence sous la pile, et aucun arrêt du clavier ne finit dessous, même en haut
 *   de page, où aucune marge de défilement ne peut l'en sortir.
 * - Le tiroir ouvert replie la pile en une ligne de compte : aucun de ses liens n'est couvert, son panneau commence sous la
 *   ligne, et la page ne bouge pas dessous. Fermé, les trois erreurs reviennent.
 * Les erreurs viennent de l'export du journal (une lecture), intercepté : rien ne s'exécute, rien ne s'écrit.
 */
import { expect, test, type Page } from '@playwright/test'
import { pageRendue, suivreLeReseau } from './rendu.ts'

const PAGES = [
  ['#console', 'Tableau de bord'],
  ['#console-journal', 'Journal'],
  ['#console-terminal', 'Terminal'],
  ['#console-ia', 'Cerveau'],
  ['#console-audits', 'Audits'],
] as const

/** Le bas de la pile et le haut du contenu, en haut de page. */
async function enHautDePage(page: Page): Promise<{ pile: number; contenu: number }> {
  return page.evaluate(() => {
    window.scrollTo(0, 0)
    const pile = document.querySelector('.notifications')?.getBoundingClientRect().bottom ?? Number.NaN
    const contenu = document.querySelector('main#contenu')?.firstElementChild?.getBoundingClientRect().top ?? Number.NaN
    return { pile, contenu }
  })
}

/**
 * Posée dans la page : la part de la surface visible d'un élément que la pièce des notifications recouvre. La surface visible
 * est rognée par la fenêtre et par chaque ancêtre qui rogne (défilement interne, clip-path) : un élément défilé hors de sa zone
 * n'est pas sous la pile.
 */
function poserPartSousLaPile(): void {
  type R = { top: number; bottom: number; left: number; right: number }
  const aire = (r: R): number => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top)
  const partSousLaPile = (el: Element): number => {
    const r = el.getBoundingClientRect()
    const v: R = { top: Math.max(r.top, 0), bottom: Math.min(r.bottom, innerHeight), left: Math.max(r.left, 0), right: Math.min(r.right, innerWidth) }
    for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      const st = getComputedStyle(a)
      if (st.overflowX === 'visible' && st.overflowY === 'visible' && st.clipPath === 'none') continue
      const q = a.getBoundingClientRect()
      v.top = Math.max(v.top, q.top)
      v.bottom = Math.min(v.bottom, q.bottom)
      v.left = Math.max(v.left, q.left)
      v.right = Math.min(v.right, q.right)
    }
    const p = document.querySelector('.notifications')?.getBoundingClientRect()
    if (!p || aire(v) === 0) return 0
    return aire({ top: Math.max(v.top, p.top), bottom: Math.min(v.bottom, p.bottom), left: Math.max(v.left, p.left), right: Math.min(v.right, p.right) }) / aire(v)
  }
  Object.assign(globalThis, { partSousLaPile })
}
type PartSousLaPile = (el: Element) => number

/** Tab puis Maj+Tab dans la page : les arrêts que la pile couvre, même en partie (hors pile et barre haute). */
async function arretsSousLaPile(page: Page, pas = 40): Promise<string[]> {
  const sous: string[] = []
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  for (const touche of ['Tab', 'Shift+Tab'])
    for (let k = 0; k < pas; k++) {
      await page.keyboard.press(touche)
      const arret = await page.evaluate((touche) => {
        const part = (globalThis as unknown as { partSousLaPile: PartSousLaPile }).partSousLaPile
        const el = document.activeElement
        // Le focus sur body, à la sortie de la page, n'est pas un arrêt.
        if (!el || el === document.body || el.closest('.notifications, .ossature-barre')) return null
        const p = part(el)
        return p > 0 ? `${touche} : ${el.tagName.toLowerCase()} « ${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)} », ${Math.round(p * 100)} % sous la pile, scrollY ${Math.round(scrollY)}` : null
      }, touche)
      if (arret) sous.push(arret)
    }
  return sous
}

for (const [largeur, hauteur] of [
  [390, 844],
  [320, 568],
] as const) {
  test.describe(`${largeur} × ${hauteur}, trois erreurs`, () => {
    test.use({ viewport: { width: largeur, height: hauteur }, hasTouch: true })

    test('le contenu commence sous la pile, et le tiroir ouvert la replie sans rien couvrir', async ({ page }) => {
      await page.addInitScript(poserPartSousLaPile)
      const calme = suivreLeReseau(page)
      await page.route('**/api/journal/export**', (route) => route.fulfill({ status: 400, contentType: 'text/plain', body: 'export refusé par le test' }))
      await page.goto('/#console-journal')
      const exporter = page.getByRole('button', { name: /^Exporter/ })
      // Un clic réel : le bouton ne doit jamais passer sous la pile qui grandit.
      for (let i = 0; i < 3; i++) await exporter.click()
      const erreurs = page.locator('.notifications [role="alert"] .notification')
      await expect(erreurs).toHaveCount(3)

      for (const [ancre, nom] of PAGES) {
        await page.evaluate((h) => {
          location.hash = h
        }, ancre)
        // Le titre du document suit la page (son h1 est parfois caché en étroit : terminal, cerveau).
        await expect(page).toHaveTitle(`${nom} · Prométhée`)
        await pageRendue(page, calme)
        const { pile, contenu } = await enHautDePage(page)
        expect(contenu, `${nom} : le contenu commence sous la pile`).toBeGreaterThanOrEqual(pile)
        expect(await arretsSousLaPile(page), `${nom} : aucun arrêt du clavier sous la pile`).toEqual([])
      }

      await page.evaluate(() => {
        location.hash = '#console-journal'
      })
      await expect(page).toHaveTitle('Journal · Prométhée')
      await pageRendue(page, calme)
      const avant = await enHautDePage(page)
      await page.getByRole('button', { name: 'Ouvrir le menu' }).click()
      const tiroir = page.getByRole('dialog', { name: 'Menu' })
      await expect(tiroir).toBeVisible()
      await expect(page.locator('.notifications-compte')).toHaveText('3 erreurs en attente')
      const geo = await page.evaluate(() => {
        const part = (globalThis as unknown as { partSousLaPile: PartSousLaPile }).partSousLaPile
        const compte = document.querySelector('.notifications-compte')?.getBoundingClientRect().bottom ?? Number.NaN
        const panneau = document.querySelector('.volet-calque[data-ouvert] .volet')?.getBoundingClientRect().top ?? Number.NaN
        // Un lien défilé hors du tiroir n'est pas couvert : seule compte sa part visible.
        const couverts = [...document.querySelectorAll<HTMLElement>('.volet-calque[data-ouvert] .volet :is(a[href], button)')]
          .filter((l) => l.checkVisibility() && part(l) > 0)
          .map((l) => (l.getAttribute('aria-label') ?? l.textContent ?? '').trim())
        // Repliées, les notifications restent dans le DOM, dans des boîtes d'un point rognées (notification.css) : rien ne se voit.
        const pile = document.querySelector('.notifications [role="alert"]')?.getBoundingClientRect()
        const contenu = document.querySelector('main#contenu')?.firstElementChild?.getBoundingClientRect().top ?? Number.NaN
        return { compte, panneau, couverts, pile: pile ? pile.width * pile.height : 0, contenu }
      })
      expect(geo.pile, 'les erreurs repliées ne se voient pas').toBeLessThanOrEqual(1)
      expect(geo.couverts, 'aucun lien du tiroir sous la ligne de compte').toEqual([])
      expect(geo.panneau).toBeGreaterThanOrEqual(geo.compte)
      expect(geo.contenu, 'la page ne bouge pas sous le tiroir').toBe(avant.contenu)

      await page.keyboard.press('Escape')
      await expect(tiroir).toBeHidden()
      await expect(page.locator('.notifications-compte')).toHaveCount(0)
      await expect(erreurs).toHaveCount(3)
      await expect(erreurs.nth(2)).toBeVisible()
    })
  })
}
