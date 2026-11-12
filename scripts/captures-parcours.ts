/**
 * Captures de pages en situation (conversation ouverte, commande exécutée, audit affiché) :
 *   node scripts/captures-parcours.ts <dossier> [largeur]
 * Le serveur doit tourner et contenir déjà une conversation et un audit.
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from '@playwright/test'

const out = path.resolve(process.argv[2] ?? 'captures')
const width = Number(process.argv[3]) || 1440
const base = process.env.PROMETHEE_URL ?? 'http://127.0.0.1:4317'
fs.mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome' })
const page = await (await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, reducedMotion: 'reduce' })).newPage()
const problems: string[] = []
page.on('console', (msg) => {
  if (msg.type() === 'error') problems.push(msg.text())
})
page.on('pageerror', (err) => problems.push(`exception : ${err.message}`))
const shot = async (name: string, fullPage = true): Promise<void> => {
  await page.waitForTimeout(500)
  await page.screenshot({ path: path.join(out, `${name}-${width}.png`), fullPage })
  console.log(`capture ${name}`)
}

await page.goto(`${base}/#console-ia`, { waitUntil: 'networkidle' })
await page.locator('.conv').first().click()
await page.waitForSelector('.msg-ia')
await shot('ia-conversation')

await page.goto(`${base}/#console-terminal`, { waitUntil: 'networkidle' })
const input = page.getByRole('textbox', { name: 'Commande PowerShell' })
await input.fill('Get-NetFirewallProfile | Select-Object Name, Enabled')
await input.press('Enter')
await page.getByRole('dialog').waitFor()
await shot('terminal-confirmation', false)
await page.getByRole('dialog').getByRole('button', { name: 'Exécuter' }).click()
await page.getByText(/^code \d/).waitFor({ timeout: 30_000 })
await input.fill('Remove-Item -Recurse C:\\Users')
await input.press('Enter')
await page.getByText(/commande destructrice/).waitFor()
await shot('terminal-sortie', false)

await page.goto(`${base}/#console-audit-config`, { waitUntil: 'networkidle' })
await page.waitForSelector('.resultat')
await shot('audit-config')

console.log(`erreurs de console : ${problems.length}`)
for (const p of problems.slice(0, 6)) console.log(`   ! ${p.slice(0, 240)}`)
await browser.close()
