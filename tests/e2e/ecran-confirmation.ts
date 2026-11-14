/**
 * Outils du parcours de B-decisions §15 (confirmation.spec.ts), partagés avec le script qui le rejoue sur l'aperçu
 * (.equipe/archi-p3-confirmation.ts). Aucune commande ne part : chaque prévisualisation est fabriquée dans le navigateur,
 * la confirmation des lectures est forcée, et toute demande d'exécution est coupée et comptée.
 */
import type { BrowserContext, Page } from '@playwright/test'

const DOCS = String.raw`C:\Users\toi\Documents`
const commande = (name: string, level: 'read' | 'sensitive') => ({ name, resolved: null, kind: 'Cmdlet', source: null, level, note: '' })
const verdict = (level: 'read' | 'sensitive', over: Record<string, unknown> = {}) => ({ level, reasons: [], commands: [], writes: [], network: [], ...over })

/** Les scènes de C-P3 §1 : une lecture tapée, une écriture, trois écritures, un contact réseau. */
export const SCENES: { nom: string; commande: string; sensible: boolean; verdict: Record<string, unknown> }[] = [
  { nom: 'lecture', commande: 'Get-Date', sensible: false, verdict: verdict('read', { commands: [commande('Get-Date', 'read')] }) },
  {
    nom: 'sensible',
    commande: String.raw`Set-Content -Path C:\Users\toi\Documents\essai.txt -Value ok`,
    sensible: true,
    verdict: verdict('sensitive', { writes: [`${DOCS}\\essai.txt`], commands: [commande('Set-Content', 'sensitive')] }),
  },
  {
    nom: 'trois-chemins',
    commande: String.raw`Get-NetFirewallProfile | Export-Csv C:\Users\toi\Documents\pare-feu.csv; Get-Date | Out-File C:\Users\toi\Documents\date.txt; Get-ChildItem | Out-File C:\Users\toi\Documents\liste.txt`,
    sensible: true,
    verdict: verdict('sensitive', {
      writes: [`${DOCS}\\pare-feu.csv`, `${DOCS}\\date.txt`, `${DOCS}\\liste.txt`],
      commands: [commande('Get-NetFirewallProfile', 'read'), commande('Export-Csv', 'sensitive'), commande('Get-Date', 'read'), commande('Out-File', 'sensitive'), commande('Get-ChildItem', 'read'), commande('Out-File', 'sensitive')],
    }),
  },
  { nom: 'reseau', commande: 'Test-NetConnection example.org -Port 443', sensible: true, verdict: verdict('sensitive', { network: ['example.org:443'], commands: [commande('Test-NetConnection', 'sensitive')] }) },
]

/** Pose les gardes sur le contexte. Rend le compteur des exécutions demandées (il doit rester à 0). */
export async function garder(context: BrowserContext): Promise<{ executions: () => number }> {
  let executions = 0
  await context.route('**/api/engine/preview', async (route) => {
    const corps = route.request().postDataJSON() as { command: string; cwd: string }
    const scene = SCENES.find((s) => s.commande === corps.command)
    if (!scene) return route.abort()
    await route.fulfill({ json: { ticket: 'f'.repeat(32), command: corps.command, cwd: corps.cwd, verdict: scene.verdict, expiresAt: null } })
  })
  await context.route('**/api/engine/run', (route) => {
    executions++
    return route.abort()
  })
  // Une lecture tapée ouvre le dialogue quel que soit le réglage du serveur : la réponse lue est corrigée, rien n'est écrit.
  await context.route('**/api/settings', async (route) => {
    if (route.request().method() !== 'GET') return route.abort()
    const reponse = await route.fetch()
    const json = (await reponse.json()) as { engine: Record<string, unknown> }
    json.engine = { ...json.engine, confirmRead: true }
    await route.fulfill({ response: reponse, json })
  })
  return { executions: () => executions }
}

export type Quoi = 'commande' | 'niveau' | 'focus' | 'ecrit' | 'case'

/**
 * Vu à l'écran : le centre de la première ligne de texte de l'élément est dans la fenêtre, et ce qui y est peint est l'élément,
 * un descendant, ou pour la case son libellé (méthode de C-P3 §1). Rend aussi le haut de cette ligne.
 */
export const vu = (page: Page, quoi: Quoi): Promise<{ ok: boolean; haut: number; detail: string }> =>
  page.evaluate((quoi) => {
    const d = document.querySelector('[role="alertdialog"]')
    if (!d) return { ok: false, haut: NaN, detail: 'pas de dialogue' }
    const el =
      quoi === 'commande'
        ? d.querySelector<HTMLElement>('pre[data-commande]')
        : quoi === 'niveau'
          ? d.querySelector<HTMLElement>('.niveau')
          : quoi === 'ecrit'
            ? ([...d.querySelectorAll<HTMLElement>('dt')].find((x) => /Écrit dans|Contacte/.test(x.textContent ?? '')) ?? null)
            : quoi === 'case'
              ? d.querySelector<HTMLElement>('input[type="checkbox"]')
              : (document.activeElement as HTMLElement | null)
    if (!el) return { ok: false, haut: NaN, detail: `${quoi} absent` }
    let r = el.getBoundingClientRect()
    const marche = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    while (marche.nextNode()) {
      if (!(marche.currentNode.textContent ?? '').trim()) continue
      const range = document.createRange()
      range.selectNodeContents(marche.currentNode)
      const premiere = [...range.getClientRects()].find((x) => x.width > 1 && x.height > 1)
      if (premiere) r = premiere
      break
    }
    const x = r.left + Math.min(r.width / 2, 12)
    const y = r.top + r.height / 2
    const peint = document.elementFromPoint(x, y)
    const ok = x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight && !!peint && (peint === el || el.contains(peint) || (el instanceof HTMLInputElement && !!el.labels?.[0]?.contains(peint)))
    return { ok, haut: r.top, detail: `${quoi} : ${el.tagName.toLowerCase()} y=${Math.round(r.top)} touche ${peint ? peint.tagName.toLowerCase() : 'rien'}` }
  }, quoi)
