/**
 * Captures de contrôle des démos de la présentation (TUI reconstituée, validation, palette de commandes).
 * Lance son propre serveur sur un port et des données jetables : node scripts/captures-demo.ts <dossier> [largeur]
 * Chaque capture attend l'état qu'elle montre, jamais un délai : la fin de la session pour γ, l'invite ou le refus pour β, le
 * trajet entier pour δ. Le contexte est en mouvement réduit, où chaque démo montre d'emblée son état final. Sans lui, les mêmes
 * attentes laissent chaque séquence aller à son terme (P8, C-P8 7.1).
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium, type Page } from '@playwright/test'

/**
 * γ a fini sa session : l'onglet choisi, « Réponse » en phase courante, et la séquence ne joue plus (« Pause » inactif, ou
 * absent sous mouvement réduit). Chaque scénario finit sur sa réponse.
 */
async function sessionFinie(page: Page, label: string): Promise<void> {
  await page.waitForFunction(
    (label) => {
      const demo = document.querySelector('#demo')
      const onglet = demo?.querySelector('[role="tab"][aria-selected="true"]')
      const phase = demo?.querySelector('.demo-phase[aria-current="step"]')
      const bascule = demo?.querySelector('.demo-commandes [data-commande-sequence]')
      return onglet?.textContent === label && phase?.textContent === 'Réponse' && (!bascule || bascule.getAttribute('aria-disabled') === 'true')
    },
    label,
    { timeout: 60_000 },
  )
}

const out = path.resolve(process.argv[2] ?? 'captures')
const width = Number(process.argv[3]) || 1440
const port = 4398
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'promethee-captures-'))
fs.mkdirSync(out, { recursive: true })

const server = spawn(process.execPath, ['server/index.ts'], {
  cwd: path.resolve(import.meta.dirname, '..'),
  env: { ...process.env, PROMETHEE_PORT: String(port), PROMETHEE_DATA: path.join(tmp, 'donnees'), PROMETHEE_TUI: path.join(tmp, 'tui') },
  stdio: 'ignore',
})
const base = `http://127.0.0.1:${port}`
for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(`${base}/api/session`)).ok) break
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

let failures = 0
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const problems: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(msg.text())
  })
  page.on('pageerror', (err) => problems.push(`exception : ${err.message}`))
  await page.goto(`${base}/#demo`, { waitUntil: 'networkidle' })
  await page.evaluate(() => document.fonts.ready)
  const demo = page.locator('#demo')
  for (const label of ['Observer la machine', 'Corriger du code', 'Auditer un site', 'Refus de la politique']) {
    await demo.getByRole('tab', { name: label }).click()
    await sessionFinie(page, label)
    await demo.screenshot({ path: path.join(out, `demo-${label.split(' ')[0]?.toLowerCase()}-${width}.png`) })
  }
  const validation = page.locator('#validation')
  await validation.scrollIntoViewIfNeeded()
  // β : l'invite de la commande en lecture et ses trois réponses, puis celle de la commande qui écrit, puis le refus.
  await validation.getByRole('listbox', { name: 'Veux-tu exécuter cette commande ?' }).getByRole('option', { name: /ne plus demander/ }).waitFor()
  await validation.screenshot({ path: path.join(out, `validation-lecture-${width}.png`) })
  await validation.getByRole('button', { name: /Commande qui écrit/ }).click()
  await validation.getByRole('listbox', { name: 'Veux-tu exécuter cette commande ?' }).getByText('▲ sensible').waitFor()
  await validation.screenshot({ path: path.join(out, `validation-ecrit-${width}.png`) })
  await validation.getByRole('button', { name: /Commande qui supprime/ }).click()
  await validation.getByText('✕ Refusée par la politique').waitFor()
  await validation.screenshot({ path: path.join(out, `validation-refus-${width}.png`) })
  const fonctionnement = page.locator('#fonctionnement')
  await fonctionnement.scrollIntoViewIfNeeded()
  // δ : le trajet en lecture fini, toutes ses étapes passées.
  await page.waitForFunction(() => {
    const etapes = [...document.querySelectorAll('#fonctionnement .trajet-etape')]
    return etapes.length > 0 && etapes.every((li) => li.getAttribute('data-etat') === 'passee')
  })
  await fonctionnement.screenshot({ path: path.join(out, `etapes-${width}.png`) })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  console.log(`${width}px  débordement ${overflow > 1 ? `${overflow}px` : 'aucun'}  erreurs ${problems.length}`)
  for (const p of problems.slice(0, 5)) console.log(`   ! ${p.slice(0, 300)}`)
  failures = problems.length + (overflow > 1 ? 1 : 0)
} finally {
  await browser.close()
  server.kill()
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
process.exit(failures > 0 ? 1 : 0)
