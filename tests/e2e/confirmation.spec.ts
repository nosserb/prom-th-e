/**
 * B-decisions §15 : à l'ouverture de la confirmation, la commande (sa première ligne), la ligne du niveau et l'élément qui a le
 * focus sont à l'écran, à 320 × 568 et à 320 × 256. Pour une commande sensible, « Écrit dans » ou « Contacte » est vu au-dessus
 * de la case, et la case a le focus (§15 bis). Aucune commande ne part : prévisualisations fabriquées, exécution coupée.
 */
import { expect, test } from '@playwright/test'
import { SCENES, garder, vu } from './ecran-confirmation.ts'

for (const [width, height] of [
  [320, 568],
  [320, 256],
] as const) {
  test.describe(`confirmation à ${width} × ${height}`, () => {
    test.use({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: true })

    test('la commande, son niveau et le focus sont à l’écran dès l’ouverture', async ({ page, context }) => {
      const garde = await garder(context)
      await page.goto('/#console-terminal')
      const champ = page.getByRole('textbox', { name: 'Commande PowerShell' })
      await expect(champ).toBeEnabled()
      for (const scene of SCENES) {
        await champ.fill(scene.commande)
        await champ.press('Enter')
        const fenetre = page.getByRole('alertdialog', { name: 'Exécuter cette commande ?' })
        await expect(fenetre).toBeVisible()
        await expect(fenetre.getByRole('button', { name: 'Exécuter', exact: true })).toHaveAttribute('data-arme', '')
        for (const quoi of ['commande', 'niveau', 'focus'] as const) {
          const r = await vu(page, quoi)
          expect(r.ok, `${scene.nom}, ${r.detail}`).toBe(true)
        }
        if (scene.sensible) {
          const ecrit = await vu(page, 'ecrit')
          const accord = await vu(page, 'case')
          expect(ecrit.ok, `${scene.nom}, ${ecrit.detail}`).toBe(true)
          expect(accord.ok, `${scene.nom}, ${accord.detail}`).toBe(true)
          expect(ecrit.haut, `${scene.nom} : « Écrit dans » ou « Contacte » au-dessus de la case`).toBeLessThan(accord.haut)
          await expect(fenetre.getByRole('checkbox')).toBeFocused()
        }
        await page.keyboard.press('Escape')
        await expect(page.getByRole('alertdialog')).toHaveCount(0)
        await expect(champ).toBeFocused()
      }
      expect(garde.executions()).toBe(0)
    })
  })
}
