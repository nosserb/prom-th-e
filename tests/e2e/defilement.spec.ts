/**
 * Rien de positionné ne s'échappe d'une boîte qui défile (recette de la pile en haut, correctif de code.css).
 * Un élément en position absolue a pour bloc conteneur son plus proche ancêtre positionné. S'il n'en a aucun dans la boîte qui
 * défile autour de lui, elle ne le rogne pas : défilé hors d'elle, il allonge la page entière. C'était le texte lu de Ps (.sr)
 * dans les exemples du terminal : 114 px de trop à 1440 × 900 sous trois erreurs, la page « application » ne tenait plus.
 * - Sur les 8 pages de la console, à 1440 × 900 et 390 × 844 : chaque élément absolu rendu dans une boîte qui rogne a son bloc
 *   conteneur (offsetParent) dans cette boîte. La règle ne dépend pas du contenu : une liste courte ne cache rien.
 * - Le terminal et le Cerveau, pages « application », tiennent dans la fenêtre avec trois erreurs dans la pile.
 * Les erreurs viennent de l'export du journal (une lecture), intercepté. Toute requête qui n'est pas un GET est coupée.
 */
import { expect, test, type Page } from '@playwright/test'
import { pageRendue, suivreLeReseau } from './rendu.ts'

/** L'ancre, le titre du document qu'elle donne, et le nom de la page dans les messages. Deux titres égaux ne se suivent pas : le
 * changement de titre dit que la page a changé. */
const PAGES = [
  ['#console', 'Tableau de bord', 'Tableau de bord'],
  ['#console-audit-tls', 'Audits', 'Module TLS'],
  ['#console-terminal', 'Terminal', 'Terminal'],
  ['#console-audits', 'Audits', 'Audits'],
  ['#console-ia', 'Cerveau', 'Cerveau'],
  ['#console-savoir', 'Savoir', 'Savoir'],
  ['#console-rapports', 'Rapports', 'Rapports'],
  ['#console-journal', 'Journal', 'Journal'],
  ['#console-reglages', 'Réglages', 'Réglages'],
] as const

/**
 * Les éléments en position absolue qui s'échappent de la boîte qui les rogne : leur bloc conteneur n'est ni cette boîte ni dans
 * elle. Un élément non rendu (display: none) n'a pas de boîte et ne compte pas.
 */
const evasions = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const nom = (el: Element): string => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${[...el.classList].map((c) => `.${c}`).join('')}`
    const fautes: string[] = []
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      if (getComputedStyle(el).position !== 'absolute' || el.getClientRects().length === 0) continue
      let boite: Element | null = null
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const st = getComputedStyle(a)
        if (st.overflowX !== 'visible' || st.overflowY !== 'visible') {
          boite = a
          break
        }
      }
      if (!boite) continue
      const bloc = el.offsetParent
      if (bloc && (bloc === boite || boite.contains(bloc))) continue
      fautes.push(`${nom(el)} « ${(el.textContent ?? '').trim().slice(0, 30)} » dans ${nom(boite)}, bloc conteneur ${bloc ? nom(bloc) : 'aucun'}`)
    }
    return fautes
  })

for (const [largeur, hauteur] of [
  [1440, 900],
  [390, 844],
] as const) {
  test.describe(`${largeur} × ${hauteur}`, () => {
    test.use({ viewport: { width: largeur, height: hauteur }, hasTouch: largeur < 900 })

    test('rien de positionné ne s’échappe d’une boîte qui défile, et les pages « application » tiennent sous trois erreurs', async ({ page }) => {
      const calme = suivreLeReseau(page)
      await page.route('**/api/**', (route) => {
        const req = route.request()
        if (req.method() !== 'GET') return route.abort()
        if (new URL(req.url()).pathname === '/api/journal/export') return route.fulfill({ status: 400, contentType: 'text/plain', body: 'export refusé par le test' })
        return route.fallback()
      })

      // Sans notification : la règle, page par page.
      await page.goto('/#console-journal')
      for (const [ancre, titre, nom] of PAGES) {
        await page.evaluate((h) => {
          location.hash = h
        }, ancre)
        await expect(page).toHaveTitle(`${titre} · Prométhée`)
        await pageRendue(page, calme)
        expect(await evasions(page), `${nom} : rien ne s'échappe d'une boîte qui défile`).toEqual([])
      }

      // Trois erreurs en haut : la page « application » retire la pile de sa hauteur, et rien ne l'allonge.
      await page.evaluate(() => {
        location.hash = '#console-journal'
      })
      await expect(page).toHaveTitle('Journal · Prométhée')
      await pageRendue(page, calme)
      const exporter = page.getByRole('button', { name: /^Exporter/ })
      for (let i = 0; i < 3; i++) await exporter.click()
      await expect(page.locator('.notifications [role="alert"] .notification')).toHaveCount(3)
      for (const [ancre, nom] of [
        ['#console-terminal', 'Terminal'],
        ['#console-ia', 'Cerveau'],
      ] as const) {
        await page.evaluate((h) => {
          location.hash = h
        }, ancre)
        await expect(page).toHaveTitle(`${nom} · Prométhée`)
        await pageRendue(page, calme)
        const debord = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)
        expect(debord, `${nom}, trois erreurs : la page tient dans la fenêtre`).toBeLessThanOrEqual(1)
        expect(await evasions(page), `${nom}, trois erreurs : rien ne s'échappe d'une boîte qui défile`).toEqual([])
      }
    })
  })
}
