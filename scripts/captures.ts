/**
 * Captures d'écran de contrôle : node scripts/captures.ts <dossier> [largeur] [pages…]
 * Utilise le Chrome installé sur la machine. Signale les erreurs de console de chaque page.
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from '@playwright/test'

const out = path.resolve(process.argv[2] ?? 'captures')
const width = Number(process.argv[3]) || 1440
const base = process.env.PROMETHEE_URL ?? 'http://127.0.0.1:4317'
const all = ['accueil', 'console', 'console-terminal', 'console-ia', 'console-savoir', 'console-audits', 'console-audit-config', 'console-rapports', 'console-journal', 'console-reglages']
const pages = process.argv.slice(4).length > 0 ? process.argv.slice(4) : all

fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' })
let failures = 0
for (const name of pages) {
  const page = await context.newPage()
  const problems: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(msg.text())
  })
  page.on('pageerror', (err) => problems.push(`exception : ${err.message}`))
  await page.goto(`${base}/#${name}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(900)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  await page.screenshot({ path: path.join(out, `${name}-${width}.png`), fullPage: true })
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  console.log(`${name.padEnd(24)} ${width}px  hauteur ${height}  débordement ${overflow > 1 ? `${overflow}px` : 'aucun'}  erreurs ${problems.length}`)
  for (const p of problems.slice(0, 5)) console.log(`   ! ${p.slice(0, 300)}`)
  failures += problems.length + (overflow > 1 ? 1 : 0)
  await page.close()
}
await browser.close()
process.exit(failures > 0 ? 1 : 0)
