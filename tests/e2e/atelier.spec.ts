/**
 * Parcours de l'atelier des jetons (corrections avant le gel, C-arbitrage-atelier.md partie 2) : ce que jsdom ne sait pas mesurer.
 * Point 8 : `Segmented` se replie selon la place disponible, sans osciller. Point 6 : aucune notification ne recouvre les boutons
 * d'une confirmation. Point 7 : à 320 × 256 (zoom 400 %), les deux boutons restent atteignables.
 * Serveur de développement à part (4398, sans API) : les dialogues de l'atelier ne lancent rien.
 */
import { expect, test, type Locator, type Page } from '@playwright/test'

test.use({ baseURL: 'http://127.0.0.1:4398' })

/** Exceptions levées par la page : il ne doit y en avoir aucune. */
function watch(page: Page): string[] {
  const problems: string[] = []
  page.on('pageerror', (err) => problems.push(`exception : ${err.message}`))
  return problems
}

async function ouvrirAtelier(page: Page): Promise<void> {
  await page.goto('/#atelier')
  await expect(page.getByRole('heading', { level: 1, name: 'Atelier des jetons' })).toBeVisible()
}

/**
 * Changements de forme d'un `Segmented` (segments ou liste) relevés pendant `ms` millisecondes. La forme se lit dans le DOM
 * (une liste est là ou non), pas dans un attribut de l'implémentation : le relevé vaut aussi pour l'ancien composant.
 */
async function bascules(segmente: Locator, ms: number): Promise<number> {
  return segmente.evaluate(
    (el, duree) =>
      new Promise<number>((fin) => {
        let n = 0
        let liste = el.querySelector('select') !== null
        const obs = new MutationObserver(() => {
          const ici = el.querySelector('select') !== null
          if (ici !== liste) n += 1
          liste = ici
        })
        obs.observe(el, { childList: true, subtree: true })
        setTimeout(() => {
          obs.disconnect()
          fin(n)
        }, duree)
      }),
    ms,
  )
}

test('segments : la place disponible décide du repli, sans osciller (point 8)', async ({ page }) => {
  const problems = watch(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await ouvrirAtelier(page)

  // Cadre large, cinq choix courts : les segments restent, et rien ne bouge pendant une seconde et demie.
  // Le relevé d'abord : un composant qui oscille n'est jamais stable, Playwright attendrait sans fin de pouvoir le faire défiler.
  const large = page.locator('[data-essai="segments-large"] .segmente')
  expect(await bascules(large, 1500)).toBe(0)
  const groupe = page.getByRole('group', { name: 'Filtrer par gravité' })
  await expect(groupe.getByRole('button')).toHaveCount(5)
  // Le groupe prend la largeur de ses segments, la boîte mesurée celle du cadre.
  const [boite, ligne] = await Promise.all([large.boundingBox(), groupe.boundingBox()])
  expect(ligne && boite && ligne.width < boite.width).toBe(true)

  // Cadre de 24 rem : la liste, et elle reste.
  const etroit = page.locator('[data-essai="segments-etroit"] .segmente')
  expect(await bascules(etroit, 1500)).toBe(0)
  await expect(etroit.getByRole('combobox', { name: 'Filtrer par type' })).toBeVisible()

  // Balayage du cadre large autour du seuil de 28 rem, en montant puis en descendant. À chaque largeur : un changement de
  // forme au plus, puis plus rien. La liste si et seulement si la place est sous 28 rem.
  const releves = await large.evaluate(async (segmente) => {
    const cadre = segmente.parentElement
    if (!cadre) throw new Error('cadre introuvable')
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
    const seuil = 28 * rem
    const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const enListe = (): boolean => segmente.querySelector('select') !== null
    let n = 0
    let liste = enListe()
    const obs = new MutationObserver(() => {
      if (enListe() !== liste) n += 1
      liste = enListe()
    })
    obs.observe(segmente, { childList: true, subtree: true })
    const montee = [20 * rem, 24 * rem, 26 * rem, 27 * rem, seuil - 1, seuil, seuil + 1, 29 * rem, 32 * rem, 40 * rem]
    const largeurs = [...montee, ...montee.toReversed()]
    const sortie: { place: number; seuil: number; liste: boolean; bascules: number; ensuite: number }[] = []
    // Le cadre a la largeur demandée en boîte de contenu : c'est la place offerte au composant.
    cadre.style.boxSizing = 'content-box'
    for (const place of largeurs) {
      n = 0
      cadre.style.inlineSize = `${place}px`
      await attendre(300)
      const vues = n
      await attendre(300)
      sortie.push({ place, seuil, liste: enListe(), bascules: vues, ensuite: n - vues })
    }
    obs.disconnect()
    cadre.style.removeProperty('inline-size')
    cadre.style.removeProperty('box-sizing')
    return sortie
  })
  for (const r of releves) {
    expect(r.bascules, `place ${r.place}px`).toBeLessThanOrEqual(1)
    expect(r.ensuite, `place ${r.place}px`).toBe(0)
    expect(r.liste, `place ${r.place}px`).toBe(r.place < r.seuil)
  }
  expect(problems).toEqual([])
})

/** Le centre d'un bouton répond au bouton lui-même, et aucune notification de la pile ne le chevauche (l'atelier en montre aussi dans la page). */
async function libre(bouton: Locator): Promise<{ touche: boolean; chevauche: string[] }> {
  return bouton.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const ici = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    const chevauche = [...document.querySelectorAll('.notifications:not([data-replie]) .notification, .notifications-compte')]
      .filter((n) => {
        const b = n.getBoundingClientRect()
        return b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top
      })
      .map((n) => n.textContent ?? '')
    return { touche: ici !== null && el.contains(ici), chevauche }
  })
}

for (const [width, height] of [
  [390, 844],
  [320, 568],
  [1440, 900],
] as const) {
  test(`notifications : rien ne recouvre « Exécuter » ni « Annuler » à ${width} × ${height} (point 6)`, async ({ page }) => {
    const problems = watch(page)
    await page.setViewportSize({ width, height })
    await ouvrirAtelier(page)
    // Une pile pleine : l'erreur, qui reste, et deux autres.
    for (const nom of ['Notification d’erreur', 'Notification de succès', 'Notification d’information']) await page.getByRole('button', { name: nom }).click()
    await expect(page.locator('[data-notifications] .notification')).toHaveCount(3)

    for (const scene of ['Confirmation ancrée en bas', 'Confirmation sensible']) {
      await page.getByRole('button', { name: scene }).click()
      const dialog = page.getByRole('dialog', { name: 'Exécuter cette commande ?' })
      await expect(dialog).toBeVisible()
      await expect(page.locator('.calque-voile')).toHaveAttribute('data-etat', 'ouvert')
      if (scene === 'Confirmation sensible') await dialog.getByRole('checkbox').check()
      for (const nom of ['Exécuter', 'Annuler']) {
        const bouton = dialog.getByRole('button', { name: nom, exact: true })
        await expect(bouton).toBeEnabled()
        await bouton.scrollIntoViewIfNeeded()
        await expect(bouton).toBeInViewport({ ratio: 1 })
        expect(await libre(bouton), `${scene}, ${nom}`).toEqual({ touche: true, chevauche: [] })
      }
      if (width >= 600) {
        // Au-dessus de 37,5 rem, la pile passe au-dessus du calque ancré en bas : en haut de la fenêtre, elle finit avant lui.
        const [pile, panneau] = await Promise.all([page.locator('.notifications').boundingBox(), dialog.boundingBox()])
        expect(pile && panneau && pile.y + pile.height <= panneau.y, scene).toBe(true)
      }
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
    }
    expect(problems).toEqual([])
  })
}

/**
 * Ce qui recouvre un élément : on sonde une grille de 5 × 3 points à 5 px de son bord (le coin cranté du feu fait 4 px), et
 * chaque point doit répondre à l'élément lui-même ou à l'un de ses enfants. `elementFromPoint` tient compte des plans, du
 * rognage et de la visibilité.
 */
async function recouvert(cible: Locator): Promise<string[]> {
  return cible.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const autres: string[] = []
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 3; j++) {
        const x = r.left + 5 + ((r.width - 10) * i) / 4
        const y = r.top + 5 + ((r.height - 10) * j) / 2
        const ici = document.elementFromPoint(x, y)
        if (!ici || !(ici === el || el.contains(ici))) autres.push(`${Math.round(x)},${Math.round(y)} : ${ici ? (ici.getAttribute('class') ?? ici.tagName) : 'rien'}`)
      }
    }
    return autres
  })
}

// N1 (QA, B-decisions 14) : la confirmation ouverte, « Exécuter » a le focus. Quel que soit le nombre d'erreurs, rien ne
// recouvre le titre, la commande, la ligne du niveau et sa phrase, ni les deux boutons. Les erreurs restent atteignables.
for (const [width, height] of [
  [320, 568],
  [1280, 600],
] as const) {
  for (const n of [3, 5]) {
    test(`N1 : ${n} erreurs à ${width} × ${height}, rien ne recouvre la commande, son niveau ni les boutons`, async ({ page }) => {
      const problems = watch(page)
      await page.setViewportSize({ width, height })
      await ouvrirAtelier(page)
      const erreur = page.getByRole('button', { name: 'Notification d’erreur' })
      for (let i = 0; i < n; i++) await erreur.click()
      const erreurs = page.locator('.notifications [role="alert"] .notification')
      await expect(erreurs).toHaveCount(n)

      await page.getByRole('button', { name: 'Confirmation ancrée en bas' }).click()
      const dialog = page.getByRole('dialog', { name: 'Exécuter cette commande ?' })
      await expect(page.locator('.calque-voile')).toHaveAttribute('data-etat', 'ouvert')
      await expect(dialog.getByRole('button', { name: 'Exécuter', exact: true })).toBeFocused()
      // La pile repliée tient en une ligne, qui dit combien d'erreurs attendent.
      await expect(page.locator('.notifications-compte')).toHaveText(`${n} erreurs en attente`)
      await expect(page.locator('.notifications-compte')).toBeInViewport({ ratio: 1 })

      const cibles: [string, Locator][] = [
        ['titre', dialog.getByRole('heading', { name: 'Exécuter cette commande ?' })],
        ['commande', dialog.locator('pre[data-commande]')],
        ['niveau et phrase', dialog.locator('p:has(> .niveau)')],
        ['Exécuter', dialog.getByRole('button', { name: 'Exécuter', exact: true })],
        ['Annuler', dialog.getByRole('button', { name: 'Annuler', exact: true })],
      ]
      for (const [nom, cible] of cibles) {
        await expect(cible, nom).toBeInViewport({ ratio: 1 })
        expect(await recouvert(cible), nom).toEqual([])
      }
      // Même hors de la vue, aucune boîte de notification ne s'étend sur le panneau (une loupe suit les boîtes).
      const surLePanneau = await page.evaluate(() => {
        const p = document.querySelector('#calques .calque')?.getBoundingClientRect()
        if (!p) return -1
        return [...document.querySelectorAll('.notifications .notification')].filter((x) => {
          const q = x.getBoundingClientRect()
          return q.left < p.right && q.right > p.left && q.top < p.bottom && q.bottom > p.top
        }).length
      })
      expect(surLePanneau).toBe(0)

      // À la fermeture, les n erreurs reviennent, visibles, chacune avec sa croix.
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      await expect(page.locator('.notifications-compte')).toHaveCount(0)
      await expect(erreurs).toHaveCount(n)
      for (let i = 0; i < n; i++) await expect(erreurs.nth(i).getByRole('button', { name: 'Fermer la notification' })).toBeVisible()
      expect(problems).toEqual([])
    })
  }
}

test('hauteur sous 30 rem : à 320 × 256, les deux boutons d’une confirmation restent atteignables (point 7)', async ({ page }) => {
  const problems = watch(page)
  await page.setViewportSize({ width: 320, height: 256 })
  await ouvrirAtelier(page)

  for (const scene of ['Confirmation ancrée en bas', 'Confirmation sensible']) {
    await page.getByRole('button', { name: scene }).click()
    const dialog = page.getByRole('dialog', { name: 'Exécuter cette commande ?' })
    await expect(dialog).toBeVisible()
    await expect(page.locator('.calque-voile')).toHaveAttribute('data-etat', 'ouvert')
    // Un seul défilement, celui du panneau, à la hauteur de la fenêtre. Pas de linteau.
    const forme = await dialog.evaluate((el) => {
      const corps = el.querySelector('.calque-corps')
      const linteau = el.querySelector('.calque-linteau')
      return {
        hauteur: el.getBoundingClientRect().height,
        defile: getComputedStyle(el).overflowY,
        corps: corps ? getComputedStyle(corps).overflowY : null,
        linteau: linteau ? getComputedStyle(linteau).display : 'absent',
      }
    })
    expect(forme.hauteur).toBeLessThanOrEqual(256)
    expect(forme.defile).toBe('auto')
    expect(forme.corps).toBe('visible')
    expect(['none', 'absent']).toContain(forme.linteau)

    if (scene === 'Confirmation sensible') {
      // Le focus est sur la case : Espace la coche, « Exécuter » s'allume.
      await expect(dialog.getByRole('checkbox')).toBeFocused()
      await page.keyboard.press('Space')
    }
    for (const nom of ['Exécuter', 'Annuler']) {
      const bouton = dialog.getByRole('button', { name: nom, exact: true })
      await expect(bouton).toBeEnabled()
      await bouton.scrollIntoViewIfNeeded()
      await expect(bouton).toBeInViewport({ ratio: 1 })
      expect((await libre(bouton)).touche, `${scene}, ${nom}`).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  }
  expect(problems).toEqual([])
})
