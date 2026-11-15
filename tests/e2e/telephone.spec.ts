/**
 * Accès depuis le téléphone, de bout en bout : le PC ouvre l'accès, un téléphone (Chrome émulé en Android, 390 × 844, au
 * doigt) ouvre l'adresse du QR code et se trouve appairé, exécute une commande confirmée sur son écran, un second téléphone
 * s'appaire au code tapé, le PC le retire, puis ferme l'accès.
 *
 * L'écoute du téléphone tourne sur 127.0.0.1:4396 (playwright.config.ts) : rien n'écoute sur le Wi-Fi pendant les parcours.
 * Le certificat est celui que fabrique le serveur : le contexte du téléphone l'accepte comme après l'avertissement.
 */
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test'
import type { PhoneState } from '../../shared/types.ts'

const PHONE = 'https://127.0.0.1:4396'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36'

function watch(page: Page): string[] {
  const problems: string[] = []
  page.on('console', (msg) => {
    // Le refus d'un code faux (403) et la session d'un téléphone pas encore appairé (401) sont attendus
    if (msg.type() === 'error' && !/status of 40[13]/.test(msg.text())) problems.push(msg.text())
  })
  page.on('pageerror', (err) => problems.push(`exception : ${err.message}`))
  page.on('response', (res) => {
    if (res.status() >= 400 && res.status() !== 401 && res.status() !== 403) problems.push(`${res.status()} ${res.request().method()} ${res.url()}`)
  })
  return problems
}

async function confirm(dialog: Locator, name: string): Promise<void> {
  const button = dialog.getByRole('button', { name, exact: true })
  await expect(button).toHaveAttribute('data-arme', '')
  await button.click()
}

const telephone = (browser: Browser): Promise<BrowserContext> =>
  browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: ANDROID })

/** L'état de l'accès, lu par l'API du PC avec le jeton de la page. */
const etat = (page: Page): Promise<PhoneState> =>
  page.evaluate(async () => {
    const session = (await (await fetch('/api/session')).json()) as { token: string }
    return (await (await fetch('/api/telephone', { headers: { 'X-Promethee-Token': session.token } })).json()) as PhoneState
  })

const deborde = (page: Page): Promise<boolean> => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)

test('téléphone : ouvert sur le PC, appairé par le QR code, une commande confirmée sur le téléphone, retiré, fermé', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const problems = watch(page)
  await page.goto('/#console-reglages-telephone')
  const bascule = page.getByRole('switch', { name: 'Accès depuis le téléphone' })
  await expect(bascule).toBeVisible()
  // Données des parcours gardées d'une fois sur l'autre : on repart d'un accès fermé
  if (await bascule.isChecked()) {
    await bascule.click()
    await expect(bascule).not.toBeChecked()
  }

  await test.step('le PC ouvre l’accès, après confirmation', async () => {
    await bascule.click()
    await confirm(page.getByRole('alertdialog', { name: 'Ouvrir la console au téléphone ?' }), 'Ouvrir')
    await expect(bascule).toBeChecked()
    await expect(page.getByRole('img', { name: /QR code d’appairage/ })).toBeVisible()
    await expect(page.getByText(PHONE, { exact: true })).toBeVisible()
  })
  const ouvert = await etat(page)
  const code = ouvert.pairing?.code ?? ''
  expect(ouvert.pairing?.url).toBe(`${PHONE}/#appairer=${code}`)
  await expect(page.getByText(`${code.slice(0, 4)}-${code.slice(4)}`)).toBeVisible()
  const qr = page.getByRole('img', { name: /QR code d’appairage/ })
  expect((await qr.boundingBox())?.width).toBeGreaterThanOrEqual(200)

  const premier = await telephone(browser)
  const tel = await premier.newPage()
  const problemesTel = watch(tel)
  await test.step('le téléphone ouvre l’adresse du QR code : appairé, il arrive sur le Cerveau', async () => {
    await tel.goto(ouvert.pairing?.url ?? '')
    await expect(tel).toHaveURL(`${PHONE}/#console-ia`)
    await expect(tel.getByLabel('Message pour Prométhée')).toBeVisible()
    const cookie = (await premier.cookies()).find((c) => c.name === '__Host-promethee-appareil')
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' })
    await tel.reload()
    await expect(tel.getByLabel('Message pour Prométhée')).toBeVisible()
    expect(await deborde(tel)).toBe(false)
  })

  await test.step('une commande de lecture, confirmée sur le téléphone, s’exécute sur le PC', async () => {
    await tel.goto(`${PHONE}/#console-terminal`)
    const input = tel.getByRole('textbox', { name: 'Commande PowerShell' })
    await expect(input).toBeEnabled()
    await input.fill('Get-Date -Format MMdd')
    await input.press('Enter')
    await confirm(tel.getByRole('alertdialog', { name: 'Exécuter cette commande ?' }), 'Exécuter')
    await expect(tel.getByText('Réussie, code 0')).toBeVisible()
  })

  await test.step('sur le téléphone, l’accès ne se gère pas et la politique ne s’élargit pas', async () => {
    await tel.goto(`${PHONE}/#console-reglages-telephone`)
    await expect(tel.getByText('Chrome sur Android', { exact: true })).toBeVisible()
    await expect(tel.getByRole('switch', { name: 'Accès depuis le téléphone' })).toHaveCount(0)
    await expect(tel.getByText('Se règle sur le PC.').first()).toBeVisible()
  })

  const second = await telephone(browser)
  const tel2 = await second.newPage()
  await test.step('un second téléphone, sans code : la page d’appairage, un code faux, puis le bon', async () => {
    await tel2.goto(`${PHONE}/#console`)
    await expect(tel2.getByRole('heading', { name: 'Appairer ce téléphone' })).toBeVisible()
    expect(await deborde(tel2)).toBe(false)
    await tel2.getByLabel('Code d’appairage').fill('AAAA-AAAA')
    await tel2.getByRole('button', { name: 'Appairer', exact: true }).click()
    await expect(tel2.getByText(/Aucun code d’appairage en cours|Code incorrect/)).toBeVisible()

    await page.getByRole('button', { name: 'Nouveau code' }).click()
    await expect.poll(async () => (await etat(page)).pairing?.code).not.toBe(code)
    const neuf = (await etat(page)).pairing?.code ?? ''
    await tel2.getByLabel('Code d’appairage').fill(neuf.toLowerCase())
    await tel2.getByRole('button', { name: 'Appairer', exact: true }).click()
    await expect(tel2.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible()
  })

  await test.step('le PC voit les deux appareils et retire le second, qui retombe sur l’appairage', async () => {
    await expect(page.getByText('Chrome sur Android (2)')).toBeVisible({ timeout: 10_000 })
    await page.getByRole('button', { name: /^Retirer Chrome sur Android \(2\)/ }).click()
    await confirm(page.getByRole('alertdialog', { name: 'Retirer ce téléphone ?' }), 'Retirer')
    await expect(page.getByText('Chrome sur Android (2)')).toHaveCount(0)
    await tel2.reload()
    await expect(tel2.getByRole('heading', { name: 'Appairer ce téléphone' })).toBeVisible()
  })

  await test.step('le journal du PC marque ce qui vient du téléphone', async () => {
    await page.goto('/#console-journal')
    const ligne = page.getByRole('row').filter({ hasText: 'Get-Date -Format MMdd' }).first()
    await expect(ligne).toContainText('Téléphone')
  })

  // La page du téléphone relit l'état toutes les 5 s : après la fermeture de l'accès, cette relecture échoue (connexion
  // refusée), et c'est attendu. Ses erreurs sont donc relevées, et elle est fermée, avant que le PC ferme l'accès.
  expect(problemesTel).toEqual([])
  await tel.close()

  await test.step('le PC ferme l’accès : le port ne répond plus', async () => {
    await page.goto('/#console-reglages-telephone')
    await page.getByRole('switch', { name: 'Accès depuis le téléphone' }).click()
    await expect(page.getByRole('switch', { name: 'Accès depuis le téléphone' })).not.toBeChecked()
    await expect(premier.request.get(`${PHONE}/`)).rejects.toThrow()
  })

  await premier.close()
  await second.close()
  expect(problems).toEqual([])
})

test('téléphone de 320 × 568 pas encore appairé : la page d’appairage tient dans l’écran', async ({ page, browser }) => {
  // L'accès doit être ouvert pour que le port réponde : on l'ouvre par l'API du PC, puis on le referme
  await page.goto('/#console')
  const appel = (active: boolean): Promise<number> =>
    page.evaluate(async (active) => {
      const session = (await (await fetch('/api/session')).json()) as { token: string }
      return (await fetch('/api/telephone', { method: 'PUT', headers: { 'X-Promethee-Token': session.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ active }) })).status
    }, active)
  expect(await appel(true)).toBe(200)
  const petit = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, userAgent: ANDROID })
  try {
    const tel = await petit.newPage()
    const problems = watch(tel)
    await tel.goto(`${PHONE}/#console`)
    await expect(tel.getByRole('heading', { name: 'Appairer ce téléphone' })).toBeVisible()
    expect(await deborde(tel)).toBe(false)
    const bouton = tel.getByRole('button', { name: 'Appairer', exact: true })
    await bouton.scrollIntoViewIfNeeded()
    const boite = await bouton.boundingBox()
    expect(boite && boite.x >= 0 && boite.x + boite.width <= 320).toBe(true)
    expect(problems).toEqual([])
  } finally {
    await petit.close()
    expect(await appel(false)).toBe(200)
  }
})
