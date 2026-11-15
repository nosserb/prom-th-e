/**
 * Parcours de bout en bout : vrai navigateur, vrai serveur local, vrai PowerShell.
 * Le cerveau n'est testé que si Ollama répond avec un modèle capable d'outils.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'

const PORT = 4399

/** Erreurs de console relevées pendant un test : il ne doit y en avoir aucune. */
function watch(page: Page): string[] {
  const problems: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(msg.text())
  })
  page.on('pageerror', (err) => problems.push(`exception : ${err.message}`))
  return problems
}

/** Le bouton qui confirme ne répond qu'une fois armé, à la fin de l'entrée du dialogue (240 ms). */
async function confirm(dialog: Locator, name: string): Promise<void> {
  const button = dialog.getByRole('button', { name, exact: true })
  await expect(button).toHaveAttribute('data-arme', '')
  await button.click()
}

async function runInTerminal(page: Page, command: string): Promise<void> {
  const input = page.getByRole('textbox', { name: 'Commande PowerShell' })
  await expect(input).toBeEnabled()
  await input.fill(command)
  await input.press('Enter')
}

test('présentation : état réel de la console, sans erreur', async ({ page }) => {
  const problems = watch(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Une IA de cybersécurité')
  await expect(page.getByText('Console locale en marche')).toBeVisible()
  await expect(page.getByLabel('État de la console locale')).toContainText(`127.0.0.1:${PORT}`)
  await page.getByLabel('État de la console locale').getByRole('link', { name: /Ouvrir la console/ }).click()
  await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible()
  await expect(page.getByText(/commandes autorisées/)).toBeVisible()
  expect(problems).toEqual([])
})

test('terminal : une commande de lecture s’exécute après confirmation', async ({ page }) => {
  const problems = watch(page)
  await page.goto('/#console-terminal')
  await runInTerminal(page, 'Get-Date -Format yyyy')
  const dialog = page.getByRole('alertdialog', { name: 'Exécuter cette commande ?' })
  await expect(dialog).toContainText('Lecture')
  await expect(dialog).toContainText('Elle lit sans rien modifier.')
  await confirm(dialog, 'Exécuter')
  await expect(page.getByLabel('Sortie de la commande')).toContainText(String(new Date().getFullYear()))
  await expect(page.getByText('Réussie, code 0')).toBeVisible()
  expect(problems).toEqual([])
})

test('terminal : Entrée maintenue ouvre le dialogue sans le traverser, un nouvel appui exécute', async ({ page }) => {
  const problems = watch(page)
  await page.goto('/#console-terminal')
  const input = page.getByRole('textbox', { name: 'Commande PowerShell' })
  await expect(input).toBeEnabled()
  await input.fill('Get-Date -Format yyyy')
  const dialog = page.getByRole('alertdialog', { name: 'Exécuter cette commande ?' })
  const execute = dialog.getByRole('button', { name: 'Exécuter', exact: true })
  // Touche enfoncée puis répétée comme le fait le clavier, pendant l'entrée du dialogue et au-delà.
  await page.keyboard.down('Enter')
  await expect(execute).toBeFocused()
  for (let i = 0; i < 20; i++) {
    await page.keyboard.down('Enter')
    await page.waitForTimeout(30)
  }
  await page.keyboard.up('Enter')
  await expect(execute).toHaveAttribute('data-arme', '')
  await expect(dialog).toBeVisible()
  await expect(page.getByLabel('Sortie de la commande')).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Sortie de la commande')).toContainText(String(new Date().getFullYear()))
  expect(problems).toEqual([])
})

test('terminal : une commande destructrice est refusée avec sa raison', async ({ page }) => {
  await page.goto('/#console-terminal')
  await runInTerminal(page, 'Remove-Item C:\\Windows\\System32\\drivers\\etc\\hosts')
  await expect(page.getByText(/commande destructrice/)).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await runInTerminal(page, 'powershell -Command "Get-Date"')
  await expect(page.getByText(/interpréteur ou outil système qui échappe à l’analyse/)).toBeVisible()
})

test('terminal : une écriture exige la confirmation renforcée, puis écrit vraiment', async ({ page }) => {
  // Le test écrit dans un dossier temporaire à lui, supprimé à la fin : rien ne reste dans ton dossier personnel.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'promethee-e2e-'))
  const name = 'essai.txt'
  await page.goto('/#console-terminal')
  await runInTerminal(page, `cd "${folder}"`)
  // La note dans l'écran : l'en-tête porte aussi « Dossier courant : », caché à l'œil, pour le lecteur d'écran. \s accepte
  // l'insécable devant les deux-points (D1).
  await expect(page.getByRole('log', { name: 'Écran du terminal' }).getByText(/^Dossier courant\s:\s/)).toBeVisible()
  await runInTerminal(page, `Set-Content -Path ${name} -Value 'ok'; Get-Content ${name}`)
  const dialog = page.getByRole('alertdialog', { name: 'Exécuter cette commande ?' })
  await expect(dialog).toContainText('Sensible')
  await expect(dialog.getByRole('button', { name: 'Exécuter' })).toBeDisabled()
  await expect(dialog).toContainText(name)
  await dialog.getByRole('checkbox').check()
  await confirm(dialog, 'Exécuter')
  await expect(page.getByLabel('Sortie de la commande')).toContainText('ok')
  expect(fs.readFileSync(path.join(folder, name), 'utf8').trim()).toBe('ok')
  // Supprimer par le terminal est refusé par défaut : c'est le comportement attendu.
  await runInTerminal(page, `Remove-Item ${name}`)
  await expect(page.getByText(/commande destructrice/)).toBeVisible()
  expect(fs.existsSync(path.join(folder, name))).toBe(true)
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

test('journal : les commandes exécutées et refusées y sont', async ({ page }) => {
  await page.goto('/#console-journal')
  await expect(page.getByRole('heading', { name: 'Journal' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Get-Date -Format yyyy' }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Refus', exact: true }).click()
  await expect(page.getByText('Remove-Item C:\\Windows\\System32\\drivers\\etc\\hosts')).toBeVisible()
})

test('audit : ports de cette machine, puis refus d’une cible hors périmètre', async ({ page }) => {
  const problems = watch(page)
  await page.goto('/#console-audit-ports')
  await expect(page.getByRole('heading', { name: 'Ports autorisés', level: 1 })).toBeVisible()
  await page.getByLabel('Cible').fill('127.0.0.1')
  await page.getByLabel(/Ports à tester/).fill(`${PORT}, 9`)
  await page.getByLabel(/Ports attendus ouverts/).fill(String(PORT))
  await page.getByRole('button', { name: /Lancer le module Ports autorisés/ }).click()
  await confirm(page.getByRole('alertdialog'), 'Lancer')
  await expect(page.getByText('1 port ouvert sur 2 testés, 0 inattendu.')).toBeVisible()
  await expect(page.getByRole('row', { name: new RegExp(`Port ${PORT}`) })).toContainText('ouvert')

  await page.getByLabel('Cible').fill('example.org')
  await page.getByRole('button', { name: /Lancer le module Ports autorisés/ }).click()
  await confirm(page.getByRole('alertdialog'), 'Lancer')
  await expect(page.getByText(/n’est pas dans ton périmètre autorisé/)).toBeVisible()
  // Le refus est une réponse 403 du serveur : c'est le comportement voulu, pas une erreur de l'interface.
  expect(problems.filter((p) => !p.includes('403'))).toEqual([])
})

test('réglages : sans confirmation des lectures, une lecture part directement', async ({ page }) => {
  // Les écritures des réglages, comptées : rien ne part tant que la désactivation n'est pas confirmée.
  const ecritures: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' && new URL(r.url()).pathname === '/api/settings') ecritures.push(r.postData() ?? '')
  })
  await page.goto('/#console-reglages')
  // Une bascule (role="switch") : la désactiver ouvre une confirmation (UX 4.8). click() puis l'état, pas uncheck() : la case,
  // contrôlée, reste cochée tant que la confirmation est ouverte (C-P6 §8.1).
  const toggle = page.getByRole('switch', { name: /Confirmer aussi les commandes de lecture/ })
  await expect(toggle).toBeChecked()
  await toggle.click()
  const dialogue = page.getByRole('alertdialog', { name: 'Ne plus confirmer les lectures ?' })
  await expect(dialogue).toBeVisible()
  expect(ecritures, 'rien n’est écrit tant que la confirmation est ouverte').toEqual([])
  // Annulée : le réglage ne change pas, rien n'est écrit.
  await dialogue.getByRole('button', { name: 'Annuler', exact: true }).click()
  await expect(dialogue).toBeHidden()
  await expect(toggle).toBeChecked()
  expect(ecritures, 'annulée, la désactivation n’écrit rien').toEqual([])
  // Confirmée : une seule écriture, le réglage change.
  await toggle.click()
  await confirm(page.getByRole('alertdialog', { name: 'Ne plus confirmer les lectures ?' }), 'Désactiver')
  await expect(page.getByText('Lectures du terminal sans confirmation')).toBeVisible()
  await expect(toggle).not.toBeChecked()
  expect(ecritures).toHaveLength(1)
  await page.goto('/#console-terminal')
  await runInTerminal(page, 'whoami')
  await expect(page.getByText('Réussie, code 0')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  // Rétablir une protection reste immédiat (UX 4.8) : aucune confirmation.
  await page.goto('/#console-reglages')
  const remise = page.getByRole('switch', { name: /Confirmer aussi les commandes de lecture/ })
  await remise.click()
  await expect(page.getByText('Confirmation des lectures activée')).toBeVisible()
  await expect(remise).toBeChecked()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
})

test('cerveau : le modèle propose, tu approuves, il conclut', async ({ page, request }) => {
  const session = (await (await request.get('/api/session')).json()) as { token: string }
  const status = (await (await request.get('/api/status', { headers: { 'X-Promethee-Token': session.token } })).json()) as {
    ollama: { available: boolean }
    models: { selected: string | null; installed: { name: string; capabilities: string[] }[] }
  }
  const model = status.models.installed.find((m) => m.name === status.models.selected)
  test.skip(!status.ollama.available || !model?.capabilities.includes('tools'), 'Ollama ne répond pas, ou le modèle choisi ne gère pas les outils.')
  test.setTimeout(240_000)

  await page.goto('/#console-ia')
  await page.getByLabel('Message pour Prométhée').fill('Utilise ton outil pour afficher le nom de cet ordinateur avec la commande hostname.')
  await page.getByRole('button', { name: 'Envoyer' }).click()
  await expect(page.getByText('Commande proposée')).toBeVisible({ timeout: 180_000 })
  await page.getByRole('button', { name: 'Relire et exécuter' }).click()
  await confirm(page.getByRole('alertdialog'), 'Exécuter')
  await expect(page.getByLabel('Sortie de la commande')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('button', { name: 'Envoyer' })).toBeVisible({ timeout: 180_000 })
  await expect(page.getByText(/tokens · .+ tokens\/s/).last()).toContainText('tokens/s')
})

for (const width of [390, 820]) {
  test(`mise en page à ${width} px : rien ne déborde, le menu s’ouvre`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    for (const hash of ['accueil', 'console', 'console-terminal', 'console-ia', 'console-audits', 'console-audit-tls', 'console-rapports', 'console-journal', 'console-reglages']) {
      await page.goto(`/#${hash}`)
      await page.waitForLoadState('networkidle')
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow, `débordement horizontal sur #${hash}`).toBeLessThanOrEqual(1)
    }
    await page.goto('/#console')
    await page.getByRole('button', { name: 'Ouvrir le menu' }).click()
    await page.getByRole('navigation', { name: 'Navigation de la console' }).getByRole('link', { name: 'Terminal' }).click()
    await expect(page.getByRole('heading', { name: 'Terminal' })).toBeVisible()
  })
}
