/**
 * Garantie de la loi (C-arbitrage-P5-P1 §2, §2 bis et §2 ter) : dans « Déclarer une cible », on ne voit pas la case
 * « J’atteste » sans l’avertissement de la loi entier au-dessus d’elle, à toutes les positions où l’on peut cocher.
 * - Le conteneur qui défile est balayé au pixel, du haut au bout. À chaque position où un pixel du libellé de la case est
 *   visible (le libellé entier coche), la boîte de la loi est entière dans la partie visible de ce conteneur et de la vue.
 * - Même contrôle avec le focus amené sur la case au clavier : par Tab depuis le champ de la cible, par Maj+Tab depuis
 *   « Annuler ».
 * 320 × 256 (zoom à 400 %, fenêtre basse) : à la mesure du §2 bis, la marge n’est que de 3 px, et un mot de plus dans la loi
 * ou dans l’attestation casse la garantie. 844 × 390 au doigt : le contrôle, en fenêtre basse aussi. 320 × 256 avec trois
 * erreurs en attente : le calque ouvert replie la pile en une ligne de compte. En fenêtre basse, cette ligne entre en tête du
 * panneau et défile avec lui, la réserve au-dessus du panneau tombe à 0 (§2 ter). Avant, le panneau perdait la hauteur de la
 * ligne (58 px) et la loi était coupée dès qu’une erreur attendait.
 * Rien ne s’écrit : la case n’est jamais cochée, « Ajouter au périmètre » n’est jamais cliqué, le dialogue est fermé par Échap.
 * Toute écriture vers /api est coupée et comptée : il en faut 0. Les erreurs viennent de l’export du journal (une lecture),
 * intercepté comme dans pile.spec.ts.
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { pageRendue, suivreLeReseau } from './rendu.ts'

/**
 * Posée dans la page : le conteneur qui fait défiler un élément (le premier ancêtre à défilement vertical : le corps du
 * dialogue, ou le panneau entier sous 30 rem de haut), et la partie visible de ce conteneur, rognée par la vue.
 */
function poserConteneurQuiDefile(): void {
  const conteneurQuiDefile = (el: Element): { conteneur: HTMLElement; haut: number; bas: number } => {
    let c = el.parentElement
    while (c && !/(auto|scroll)/.test(getComputedStyle(c).overflowY)) c = c.parentElement
    const conteneur = c ?? document.documentElement
    const r = conteneur.getBoundingClientRect()
    return { conteneur, haut: Math.max(r.top + conteneur.clientTop, 0), bas: Math.min(r.top + conteneur.clientTop + conteneur.clientHeight, innerHeight) }
  }
  Object.assign(globalThis, { conteneurQuiDefile })
}
type ConteneurQuiDefile = (el: Element) => { conteneur: HTMLElement; haut: number; bas: number }

/** Coupe et compte toute écriture vers /api. Les lectures passent. */
async function couperLesEcritures(page: Page): Promise<() => string[]> {
  const ecritures: string[] = []
  await page.context().route('**/api/**', (route) => {
    const req = route.request()
    if (req.method() === 'GET' || req.method() === 'HEAD') return route.fallback()
    ecritures.push(`${req.method()} ${new URL(req.url()).pathname}`)
    return route.abort()
  })
  return () => ecritures
}

interface Balayage {
  positions: number
  avecCase: number
  coupees: string[]
  visible: number
  depuisLaLoi: number
}

/** Balaie le conteneur au pixel. Rend les positions où le libellé de la case est visible et la loi coupée, et la place mesurée. */
const balayer = (loi: Locator): Promise<Balayage> =>
  loi.evaluate((el) => {
    const zone = (globalThis as unknown as { conteneurQuiDefile: ConteneurQuiDefile }).conteneurQuiDefile
    const { conteneur } = zone(el)
    const libelle = document.querySelector<HTMLInputElement>(`input[aria-describedby~="${el.id}"]`)?.closest('label')
    const avant = conteneur.scrollTop
    conteneur.scrollTop = 0
    const depart = zone(el)
    // Condition 2 du §2 : de la loi au bout du contenu, tout doit tenir dans la partie visible.
    const depuisLaLoi = Math.round(conteneur.scrollHeight - (el.getBoundingClientRect().top - conteneur.getBoundingClientRect().top - conteneur.clientTop))
    const visible = Math.round(depart.bas - depart.haut)
    const max = conteneur.scrollHeight - conteneur.clientHeight
    const coupees: string[] = []
    let positions = 0
    let avecCase = 0
    for (let y = 0; libelle && y <= max + 1; y++) {
      conteneur.scrollTop = Math.min(y, max)
      positions++
      const { haut, bas } = zone(el)
      const k = libelle.getBoundingClientRect()
      if (!(k.bottom > haut && k.top < bas)) continue
      avecCase++
      const b = el.getBoundingClientRect()
      if (b.top < haut - 0.5 || b.bottom > bas + 0.5) coupees.push(`défilement ${conteneur.scrollTop} px, loi y${Math.round(b.top)}→${Math.round(b.bottom)}, visible y${Math.round(haut)}→${Math.round(bas)}`)
    }
    conteneur.scrollTop = avant
    return { positions, avecCase, coupees, visible, depuisLaLoi }
  })

/** La loi est-elle entière dans la partie visible de son conteneur, à la position actuelle ? */
const entiere = (loi: Locator): Promise<{ ok: boolean; detail: string }> =>
  loi.evaluate((el) => {
    const { haut, bas } = (globalThis as unknown as { conteneurQuiDefile: ConteneurQuiDefile }).conteneurQuiDefile(el)
    const b = el.getBoundingClientRect()
    return { ok: b.top >= haut - 0.5 && b.bottom <= bas + 0.5, detail: `loi y${Math.round(b.top)}→${Math.round(b.bottom)}, visible y${Math.round(haut)}→${Math.round(bas)}` }
  })

/**
 * Ouvre « Déclarer une cible » depuis la page des audits, déjà rendue, et fait les trois contrôles. Ferme par Échap.
 * `compte` : la ligne de compte attendue des notifications repliées, dialogue ouvert.
 */
async function controlerLaLoi(page: Page, calme: () => Promise<void>, compte?: string): Promise<void> {
  await page.getByRole('button', { name: 'Déclarer une cible' }).first().click()
  const dialogue = page.getByRole('dialog', { name: 'Déclarer une cible' })
  await expect(dialogue).toBeVisible()
  // L’entrée du dialogue finie. Une animation annulée ou sans fin ne doit ni faire tomber le test ni le bloquer.
  await dialogue.evaluate(async (d) => {
    await Promise.allSettled(d.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished))
  })
  await calme()
  if (compte) await expect(page.locator('.notifications-compte')).toHaveText(compte)
  const loi = dialogue.locator('.message[data-variante="securite"]')
  await expect(loi).toContainText('article 323-1 du Code pénal')
  const attestation = dialogue.getByRole('checkbox', { name: /J’atteste/ })
  const id = (await loi.getAttribute('id')) ?? ''
  expect(id, 'la loi a un id').not.toBe('')
  expect(await attestation.evaluate((e, id) => (e.getAttribute('aria-describedby') ?? '').split(' ').includes(id), id), 'la case est décrite par la loi').toBe(true)

  // 1. Le balayage. Un balayage où la case n’est jamais vue ne prouverait rien.
  const b = await balayer(loi)
  const place = `partie visible ${b.visible} px, de la loi au bout ${b.depuisLaLoi} px, marge ${b.visible - b.depuisLaLoi} px`
  expect(b.avecCase, `${b.positions} position(s) balayée(s), aucune ne montre la case`).toBeGreaterThan(0)
  expect.soft(b.coupees.length, `loi coupée à ${b.coupees.length} position(s) sur ${b.avecCase} où la case est visible (${place}). Première : ${b.coupees[0] ?? '-'}. Dernière : ${b.coupees.at(-1) ?? '-'}`).toBe(0)

  // 2. Par Tab depuis le champ de la cible, le conteneur en haut.
  await loi.evaluate((el) => {
    ;(globalThis as unknown as { conteneurQuiDefile: ConteneurQuiDefile }).conteneurQuiDefile(el).conteneur.scrollTop = 0
  })
  await dialogue.getByRole('textbox', { name: 'Nom d’hôte ou adresse IP' }).focus()
  for (let i = 0; i < 8 && !(await attestation.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab')
  await expect(attestation).toBeFocused()
  const parTab = await entiere(loi)
  expect.soft(parTab.ok, `focus par Tab : ${parTab.detail} (${place})`).toBe(true)

  // 3. Par Maj+Tab depuis « Annuler », le conteneur au bout. « Ajouter au périmètre » est éteint tant que la case est vide.
  await dialogue.getByRole('button', { name: 'Annuler' }).focus()
  for (let i = 0; i < 4 && !(await attestation.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Shift+Tab')
  await expect(attestation).toBeFocused()
  await expect(attestation).not.toBeChecked()
  const parMajTab = await entiere(loi)
  expect.soft(parMajTab.ok, `focus par Maj+Tab : ${parMajTab.detail} (${place})`).toBe(true)

  await page.keyboard.press('Escape')
  await expect(dialogue).toHaveCount(0)
}

for (const { width, height, deviceScaleFactor, hasTouch } of [
  { width: 320, height: 256, deviceScaleFactor: 4, hasTouch: false },
  { width: 844, height: 390, deviceScaleFactor: 1, hasTouch: true },
]) {
  test.describe(`loi de « Déclarer une cible » à ${width} × ${height}`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor, hasTouch, reducedMotion: 'reduce' })

    test('la case visible implique la loi entière, à chaque position du défilement et au focus', async ({ page }) => {
      await page.addInitScript(poserConteneurQuiDefile)
      const ecritures = await couperLesEcritures(page)
      const calme = suivreLeReseau(page)
      await page.goto('/#console-audits')
      await pageRendue(page, calme)
      await controlerLaLoi(page, calme)
      expect(ecritures()).toEqual([])
    })
  })
}

test.describe('loi de « Déclarer une cible » à 320 × 256, trois erreurs en attente', () => {
  test.use({ viewport: { width: 320, height: 256 }, deviceScaleFactor: 4, hasTouch: false, reducedMotion: 'reduce' })

  test('la case visible implique la loi entière, sous la ligne de compte des notifications', async ({ page }) => {
    await page.addInitScript(poserConteneurQuiDefile)
    const ecritures = await couperLesEcritures(page)
    const calme = suivreLeReseau(page)
    await page.route('**/api/journal/export**', (route) => route.fulfill({ status: 400, contentType: 'text/plain', body: 'export refusé par le test' }))
    await page.goto('/#console-journal')
    await pageRendue(page, calme)
    const exporter = page.getByRole('button', { name: /^Exporter/ })
    for (let i = 0; i < 3; i++) await exporter.click()
    await expect(page.locator('.notifications [role="alert"] .notification')).toHaveCount(3)
    await page.evaluate(() => {
      location.hash = '#console-audits'
    })
    await expect(page).toHaveTitle('Audits · Prométhée')
    await pageRendue(page, calme)
    await controlerLaLoi(page, calme, '3 erreurs en attente')
    expect(ecritures()).toEqual([])
  })
})
