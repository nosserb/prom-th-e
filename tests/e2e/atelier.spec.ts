/**
 * Parcours de l'atelier des jetons (corrections avant le gel, C-arbitrage-atelier.md partie 2) : ce que jsdom ne sait pas mesurer.
 * Point 8 : `Segmented` se replie selon la place disponible, sans osciller. Point 6 : aucune notification ne recouvre les boutons
 * d'une confirmation. Point 7 : à 320 × 256 (zoom 400 %), les deux boutons restent atteignables. F4 (QA, recette F3) : l'armement
 * de la confirmation d'une commande dans un vrai navigateur, et l'atelier sans débordement à 320 px.
 * Serveur de développement à part (4398, sans API) : les dialogues de l'atelier ne lancent rien. Une confirmation y ferme le
 * dialogue, c'est tout.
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
    const chevauche = [...document.querySelectorAll('.notifications:not([data-replie]) .notification, .notifications .notifications-compte')]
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

    for (const scene of ['Lecture tapée par toi', 'Lecture proposée par le modèle', 'Confirmation sensible']) {
      await page.getByRole('button', { name: scene }).click()
      const dialog = page.getByRole('alertdialog', { name: 'Exécuter cette commande ?' })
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
 * Plafond de la pièce (CD, revue de F4) : à 320 × 568, cinq erreurs, aucun dialogue. La pièce tient dans un tiers de la fenêtre
 * et défile en elle-même. Aucune erreur n'est évincée : les cinq restent dans la région alert. La plus récente est entière à
 * l'écran contre le bord d'ancrage, et la plus ancienne s'atteint en défilant la pièce, au clavier comme au doigt.
 */
test('notifications : à 320 × 568, cinq erreurs tiennent dans un tiers de la fenêtre, sans en perdre une', async ({ page }) => {
  const problems = watch(page)
  await page.setViewportSize({ width: 320, height: 568 })
  await ouvrirAtelier(page)
  const erreur = page.getByRole('button', { name: 'Notification d’erreur' })
  for (let i = 0; i < 5; i++) await erreur.click()
  const piece = page.locator('.notifications')
  const alerte = piece.getByRole('alert')
  await expect(alerte.locator('.notification')).toHaveCount(5)
  await expect(piece).not.toHaveAttribute('data-replie')
  await expect(page.getByRole('alertdialog')).toHaveCount(0)

  const forme = await piece.evaluate((el) => ({
    hauteur: el.getBoundingClientRect().height,
    contenu: el.scrollHeight,
    visible: el.clientHeight,
    defile: getComputedStyle(el).overflowY,
  }))
  expect(forme.hauteur).toBeLessThanOrEqual(568 / 3 + 0.5)
  expect(forme.defile).toBe('auto')
  expect(forme.contenu).toBeGreaterThan(forme.visible)

  // Sous 37,5 rem, la pièce est en haut : la plus récente des erreurs est la première sous le bord, entière.
  const lignes = alerte.locator('.notification')
  const recente = lignes.nth(4)
  await expect(recente).toBeInViewport({ ratio: 1 })
  const dansLaPiece = (ligne: Locator) =>
    ligne.evaluate((el) => {
      const p = el.closest('.notifications')!.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      return r.top >= p.top - 0.5 && r.bottom <= p.bottom + 0.5
    })
  expect(await dansLaPiece(recente)).toBe(true)

  // Un succès qui arrive au plafond se lit entier (sa pile colle au bord opposé de la zone qui défile), sans pousser l'erreur.
  await page.getByRole('button', { name: 'Notification de succès' }).click()
  const succes = piece.getByRole('status').locator('.notification')
  await expect(succes).toHaveCount(1)
  expect(await dansLaPiece(succes)).toBe(true)
  expect(await dansLaPiece(recente)).toBe(true)

  // La plus ancienne : au clavier, sa croix prend le focus et la pièce défile jusqu'à elle. Elle la ferme, les quatre restent.
  const ancienne = lignes.nth(0)
  expect(await dansLaPiece(ancienne)).toBe(false)
  const croix = ancienne.getByRole('button', { name: 'Fermer la notification' })
  await croix.focus()
  expect(await dansLaPiece(ancienne)).toBe(true)
  expect((await libre(croix)).touche).toBe(true)
  await page.keyboard.press('Enter')
  await expect(alerte.locator('.notification:not([data-etat="sortie"])')).toHaveCount(4)
  expect(problems).toEqual([])
})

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

      await page.getByRole('button', { name: 'Lecture tapée par toi' }).click()
      const dialog = page.getByRole('alertdialog', { name: 'Exécuter cette commande ?' })
      await expect(page.locator('.calque-voile')).toHaveAttribute('data-etat', 'ouvert')
      await expect(dialog.getByRole('button', { name: 'Exécuter', exact: true })).toBeFocused()
      // La pile repliée tient en une ligne, qui dit combien d'erreurs attendent.
      await expect(page.locator('.notifications .notifications-compte')).toHaveText(`${n} erreurs en attente`)
      await expect(page.locator('.notifications .notifications-compte')).toBeInViewport({ ratio: 1 })

      const cibles: [string, Locator][] = [
        ['titre', dialog.getByRole('heading', { name: 'Exécuter cette commande ?' })],
        ['commande', dialog.locator('pre[data-commande]')],
        ['niveau et phrase', dialog.locator('.confirmation-niveau')],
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
      await expect(page.locator('.notifications .notifications-compte')).toHaveCount(0)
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

  for (const scene of ['Lecture tapée par toi', 'Confirmation sensible']) {
    await page.getByRole('button', { name: scene }).click()
    const dialog = page.getByRole('alertdialog', { name: 'Exécuter cette commande ?' })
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

/** Relevé posé dans la page : l'ouverture du dialogue, son armement, le début de sa fermeture, chaque Entrée. En ms de la page. */
interface Releve {
  ouvert: number[]
  arme: number[]
  ferme: number[]
  entree: { t: number; repeat: boolean }[]
}

async function poserReleve(page: Page): Promise<void> {
  await page.evaluate(() => {
    const r: Releve = { ouvert: [], arme: [], ferme: [], entree: [] }
    Object.assign(window, { releveArmement: r })
    let ouvert = false
    let arme = false
    const voir = (): void => {
      const t = performance.now()
      const d = document.querySelector('#calques [role="alertdialog"]')
      // Fermé dès que la sortie commence : le voile passe à « sortie », le dialogue reste le temps de l'animation.
      const la = d !== null && d.closest('.calque-voile')?.getAttribute('data-etat') !== 'sortie'
      if (la && !ouvert) r.ouvert.push(t)
      if (!la && ouvert) r.ferme.push(t)
      ouvert = la
      const a = la && d?.querySelector('[data-arme]') != null
      if (a && !arme) r.arme.push(t)
      arme = a
    }
    new MutationObserver(voir).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-arme', 'data-etat'] })
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Enter') r.entree.push({ t: performance.now(), repeat: e.repeat })
      },
      true,
    )
  })
}

const lireReleve = (page: Page): Promise<Releve> => page.evaluate(() => (window as unknown as { releveArmement: Releve }).releveArmement)

/**
 * L'armement de CommandConfirm dans un vrai navigateur (DEC 9, MVT 1, QA recette F3) : jsdom ne tape pas de vraies touches.
 * Entrée maintenue sur le déclencheur ouvre le dialogue, sa répétition ne traverse pas « Exécuter ». Une Entrée neuve avant
 * l'armement ne confirme pas. Le bouton s'arme 240 ms au moins après l'ouverture, et seulement alors Entrée confirme.
 */
test('armement de la confirmation : Entrée maintenue ou trop tôt ne confirme pas, rien ne part avant 240 ms', async ({ page }) => {
  const problems = watch(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await ouvrirAtelier(page)
  await poserReleve(page)
  const declencheur = page.getByRole('button', { name: 'Lecture tapée par toi' })
  const dialog = page.getByRole('alertdialog', { name: 'Exécuter cette commande ?' })
  const executer = dialog.getByRole('button', { name: 'Exécuter', exact: true })
  const voile = page.locator('.calque-voile')

  // 1. Entrée enfoncée sur le déclencheur, puis maintenue : la répétition du clavier pendant 600 ms.
  await declencheur.focus()
  await page.keyboard.down('Enter')
  await expect(dialog).toBeVisible()
  await expect(executer).toBeFocused()
  for (let i = 0; i < 15; i++) {
    await page.keyboard.down('Enter')
    await page.waitForTimeout(40)
  }
  await page.keyboard.up('Enter')
  await expect(voile).toHaveAttribute('data-etat', 'ouvert')
  await expect(executer).toHaveAttribute('data-arme', '')
  let r = await lireReleve(page)
  expect(r.entree.filter((e) => e.repeat).length).toBeGreaterThanOrEqual(15)
  expect(r.ferme).toEqual([])
  const [ouvert1, arme1] = [r.ouvert[0] ?? Number.NaN, r.arme[0] ?? Number.NaN]
  expect(arme1 - ouvert1).toBeGreaterThanOrEqual(240)
  // Armé, une Entrée neuve confirme : l'atelier ferme le dialogue.
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  r = await lireReleve(page)
  expect(r.ferme).toHaveLength(1)

  // 2. Ouvert à la souris, une Entrée neuve aussitôt le focus posé : avant l'armement, elle ne confirme pas.
  await declencheur.click()
  await expect(executer).toBeFocused()
  await page.keyboard.press('Enter')
  r = await lireReleve(page)
  const ouvert2 = r.ouvert[1] ?? Number.NaN
  const tot = r.entree.filter((e) => !e.repeat && e.t > ouvert2)[0]?.t ?? Number.NaN
  expect(tot - ouvert2, 'l’Entrée doit partir avant l’armement pour que le relevé dise quelque chose').toBeLessThan(240)
  await expect(executer).toHaveAttribute('data-arme', '')
  await expect(voile).toHaveAttribute('data-etat', 'ouvert')
  r = await lireReleve(page)
  expect(r.ferme).toHaveLength(1)
  expect((r.arme[1] ?? Number.NaN) - ouvert2).toBeGreaterThanOrEqual(240)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  expect(problems).toEqual([])
})

/** L'atelier à 320 px (QA, recette F3) : aucune partie ne pousse la page de côté. */
/**
 * Ce qui sort de la fenêtre, hors des boîtes qui rognent ou défilent : les plus hauts éléments fautifs (8 au plus), et tous les
 * boutons fautifs, même dans un fautif. Un élément sans largeur (panneau inactif, case repliée) ne compte pas.
 */
async function debordements(page: Page): Promise<{ defile: number; largeur: number; fautifs: string[]; boutons: string[] }> {
  return page.evaluate(() => {
    const largeur = document.documentElement.clientWidth
    // Dans une boîte qui rogne ou défile (sous body, dont le overflow-x passe à la fenêtre), un dépassement ne pousse rien.
    const coupe = (el: Element): boolean => {
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== 'visible') return true
      return false
    }
    const dehors = (el: Element): boolean => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && (r.right > largeur + 0.5 || r.left < -0.5) && getComputedStyle(el).position !== 'fixed' && !coupe(el)
    }
    const fautifs = [...document.querySelectorAll<HTMLElement>('#root *')]
      .filter(dehors)
      // Seulement les plus hauts : un enfant d'un fautif n'apprend rien de plus.
      .filter((el, _, tous) => !tous.some((autre) => autre !== el && autre.contains(el)))
      .slice(0, 8)
      .map((el) => `${el.tagName.toLowerCase()}.${el.className} ${Math.round(el.getBoundingClientRect().right)}`)
    const boutons = [...document.querySelectorAll<HTMLElement>('#root button, #root .bouton, #root [role="button"]')]
      .filter(dehors)
      .map((b) => `« ${(b.getAttribute('aria-label') ?? b.textContent ?? '').trim()} » de ${Math.round(b.getBoundingClientRect().left)} à ${Math.round(b.getBoundingClientRect().right)}`)
    return { defile: document.documentElement.scrollWidth, largeur, fautifs, boutons }
  })
}

test('atelier à 320 × 568 : rien ne déborde de la fenêtre', async ({ page }) => {
  const problems = watch(page)
  await page.setViewportSize({ width: 320, height: 568 })
  await ouvrirAtelier(page)
  await page.evaluate(() => document.fonts.ready)
  const mesure = await debordements(page)
  expect(mesure.fautifs).toEqual([])
  expect(mesure.defile).toBeLessThanOrEqual(mesure.largeur)
  expect(problems).toEqual([])
})

/**
 * La même largeur au doigt (recette du Responsive, phase D, RD-1). Sans survol, le nom de l'état « survol » porte « (aucun sur
 * cet appareil) » : la colonne des noms poussait les boutons à x 214, et « Supprimer » finissait à 333 pour 320. La passe
 * vérifie d'abord qu'elle voit ce cas (pas de survol, la phrase dans les cases), puis qu'aucun bouton ne sort de la fenêtre.
 */
test.describe('au doigt', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true })

  test('atelier à 320 × 568 au doigt : aucun bouton ne sort de la fenêtre, la colonne des noms d’état cède (RD-1)', async ({ page }) => {
    const problems = watch(page)
    await ouvrirAtelier(page)
    await page.evaluate(() => document.fonts.ready)
    expect(await page.evaluate(() => matchMedia('(hover: none)').matches), 'le contexte émule le doigt : pas de survol').toBe(true)
    const grille = page.getByRole('table', { name: 'Boutons dans chaque état' })
    await expect(grille.locator('.atelier-grille-etat .atelier-sans-survol').first()).toBeVisible()
    const mesure = await debordements(page)
    // En émulation mobile, la fenêtre de mise en page ne s'élargit pas au contenu : la mesure se fait sur 320 au plus.
    expect(mesure.largeur).toBeLessThanOrEqual(320)
    expect(mesure.boutons).toEqual([])
    expect(mesure.fautifs).toEqual([])
    expect(mesure.defile).toBeLessThanOrEqual(mesure.largeur)
    expect(problems).toEqual([])
  })
})
