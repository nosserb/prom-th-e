/**
 * Fondations de F4 : seuils, cellule des motifs, construction statique, activité, état mémorisé, banc d'essai.
 */
import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '@/App.tsx'
import { BENCH, BENCH_TABLE } from '@/landing/data.ts'
import { cellule, demiCellule, pixelsDeCellule, pixelsDeDemiCellule, poserLaCellule } from '@/lib/pixels.ts'
import { PAS_CONTENEUR_REM, SEUIL_HAUTEUR_REM, SEUIL_LISTE_REM, SEUIL_TIROIR_REM, SEUILS_FENETRE_REM } from '@/lib/seuils.ts'
import { connect } from '@/services/api.ts'
import { ConnectionProvider, StatusProvider, commencerActivite, partager, useActivite, usePlatformStatus, useSignalerActivite, useStatus } from '@/services/stores.tsx'
import { STATUS, fakeApi } from './fakeApi.ts'

/** Le programme de types de l'interface n'a pas les types de Node : fs par le module intégré (comme garde.test.tsx). */
interface Fs {
  readdirSync(path: URL, options: { recursive: true; encoding: 'utf8' }): string[]
  readFileSync(path: URL, encoding: 'utf8'): string
}
const fs = (globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): Fs } }).process.getBuiltinModule('node:fs')
const here = import.meta.url
const STYLES = new URL('../../src/styles/', here)

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

// ------------------------------------------------------------------ Seuils

/** Toutes les feuilles d'après la refonte (sans l'héritage gelé), en chemins depuis src/styles. */
function feuilles(): string[] {
  return fs
    .readdirSync(STYLES, { recursive: true, encoding: 'utf8' })
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => f.endsWith('.css') && !f.startsWith('heritage/'))
}

describe('lib/seuils', () => {
  it('reprend les seuils écrits en tête d’echelles.css', () => {
    const tete = fs.readFileSync(new URL('jetons/echelles.css', STYLES), 'utf8').split('*/')[0] ?? ''
    for (const [rem, px] of [
      [SEUILS_FENETRE_REM.etroit, 600],
      [SEUILS_FENETRE_REM.moyen, 900],
      [SEUILS_FENETRE_REM.large, 1200],
    ] as const)
      expect(tete).toContain(`${rem}rem (${px})`)
    expect(tete).toContain(`(height < ${SEUIL_HAUTEUR_REM}rem)`)
    expect(tete).toContain(`Pas de conteneur : ${PAS_CONTENEUR_REM.map((r) => `${r}rem`).join(', ')}`)
    expect(SEUIL_TIROIR_REM).toBe(56.25)
    expect(SEUIL_LISTE_REM).toBe(28)
  })

  it('aucune requête de média ou de conteneur ne sort de ces valeurs', () => {
    const fenetre = new Set<number>(Object.values(SEUILS_FENETRE_REM))
    const conteneur = new Set<number>(PAS_CONTENEUR_REM)
    const fautes: string[] = []
    let vues = 0
    for (const f of feuilles()) {
      const css = fs.readFileSync(new URL(f, STYLES), 'utf8')
      for (const m of css.matchAll(/@(media|container)([^{]*)\{/g)) {
        for (const v of (m[2] ?? '').matchAll(/(width|height)\s*(?:<|>|<=|>=)\s*([\d.]+)rem/g)) {
          vues++
          const n = Number(v[2])
          const ok = m[1] === 'container' ? conteneur.has(n) : v[1] === 'height' ? n === SEUIL_HAUTEUR_REM : fenetre.has(n)
          if (!ok) fautes.push(`${f} : ${m[0].trim()}`)
        }
      }
    }
    expect(vues).toBeGreaterThan(10)
    expect(fautes).toEqual([])
  })

  it('aucune feuille ne met un mot-clé intrinsèque dans min(), max() ou clamp() : le navigateur rejetterait la déclaration (P2 §10)', () => {
    const fautes: string[] = []
    let vues = 0
    for (const f of feuilles()) {
      const css = fs.readFileSync(new URL(f, STYLES), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
      // min( ou max( isolés : minmax( n'en est pas un.
      for (const m of css.matchAll(/(?<![\w-])(min|max|clamp)\(/g)) {
        let profondeur = 1
        let i = (m.index ?? 0) + m[0].length
        const debut = i
        for (; i < css.length && profondeur > 0; i++) profondeur += css[i] === '(' ? 1 : css[i] === ')' ? -1 : 0
        const dedans = css.slice(debut, i - 1)
        vues++
        if (/(?<![\w-])(min-content|max-content|fit-content|auto)(?![\w-])/.test(dedans)) fautes.push(`${f} : ${m[1]}(${dedans})`)
      }
    }
    expect(vues).toBeGreaterThan(20)
    expect(fautes).toEqual([])
    // La liste de faits en ligne : la colonne des libellés suit leur largeur, au plus 40 %, au moins 7 rem.
    const faits = fs.readFileSync(new URL('composants/faits.css', STYLES), 'utf8')
    expect(faits).toMatch(/\.liste-faits\[data-disposition='ligne'\] \{\s*grid-template-columns: fit-content\(40%\) minmax\(0, 1fr\);/)
    expect(faits).toMatch(/\.liste-faits\[data-disposition='ligne'\] \.fait > dt \{\s*min-inline-size: 7rem;/)
  })
})

// ------------------------------------------------------------------ Cellule des motifs

describe('lib/pixels', () => {
  it('pose la cellule au plus proche en pixels d’écran, 2 au moins, à 20 % du nominal de 1 à 3', () => {
    expect([1, 1.1, 1.25, 1.5, 1.75, 2, 2.625, 3].map(pixelsDeCellule)).toEqual([2, 2, 3, 3, 4, 4, 5, 6])
    expect(cellule(1)).toBe(2)
    expect(cellule(1.25)).toBeCloseTo(2.4)
    for (let d = 1; d <= 3.0001; d += 0.05) {
      expect(Number.isInteger(pixelsDeCellule(d))).toBe(true)
      expect(Math.abs(cellule(d) - 2) / 2).toBeLessThanOrEqual(0.2 + 1e-9)
    }
  })

  it('pose la demi-cellule en pixels d’écran entiers, 1 au moins, 1,2 px CSS au plus (RD-4)', () => {
    // Les cinq densités de la mesure 12 : 1 pixel à 1, 1,25 et 1,5 (2 feraient 1,33 px CSS à 1,5), 2 à 2, 3 à 3.
    expect([1, 1.25, 1.5, 2, 3].map(pixelsDeDemiCellule)).toEqual([1, 1, 1, 2, 3])
    expect([1, 1.25, 1.5, 2, 3].map((d) => demiCellule(d) * d)).toEqual([1, 1, 1, 2, 3])
    expect(demiCellule(1)).toBe(1)
    expect(demiCellule(1.25)).toBeCloseTo(0.8)
    expect(demiCellule(1.5)).toBeCloseTo(2 / 3)
    for (let d = 1; d <= 3.0001; d += 0.05) {
      expect(Number.isInteger(pixelsDeDemiCellule(d))).toBe(true)
      expect(pixelsDeDemiCellule(d)).toBeGreaterThanOrEqual(1)
      // La flamme de l'onglet (22 demi-cellules et 1 px de marge) tient dans ses 29 px.
      expect(demiCellule(d)).toBeLessThanOrEqual(1.2 + 1e-9)
      expect(22 * demiCellule(d) + 1).toBeLessThanOrEqual(29)
    }
  })

  it('pose --cellule sur la racine et la suit quand la densité change', () => {
    let rappel: (() => void) | null = null
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: true,
          media: query,
          onchange: null,
          addEventListener: (_: string, f: () => void) => {
            rappel = f
          },
          removeEventListener: () => undefined,
          addListener: () => undefined,
          removeListener: () => undefined,
          dispatchEvent: () => false,
        }) as unknown as MediaQueryList,
    )
    const racine = document.createElement('div')
    vi.stubGlobal('devicePixelRatio', 1.25)
    const fin = poserLaCellule(racine)
    expect(racine.style.getPropertyValue('--cellule')).toBe('2.4px')
    expect(racine.style.getPropertyValue('--demi-cellule')).toBe('0.8px')
    vi.stubGlobal('devicePixelRatio', 1.75)
    act(() => rappel?.())
    expect(Number.parseFloat(racine.style.getPropertyValue('--cellule')) * 1.75).toBeCloseTo(4)
    expect(Number.parseFloat(racine.style.getPropertyValue('--demi-cellule')) * 1.75).toBeCloseTo(2)
    fin()
  })
})

// ------------------------------------------------------------------ Construction statique

describe('construction statique', () => {
  it('connect() rejette sans requête', async () => {
    vi.stubEnv('MODE', 'statique')
    const espion = vi.fn()
    vi.stubGlobal('fetch', espion)
    await expect(connect()).rejects.toMatchObject({ code: 'statique' })
    expect(espion).not.toHaveBeenCalled()
  })

  it('la présentation dit « injoignable » et mène à l’installation, sans aucun appel ni nouvelle tentative', async () => {
    vi.stubEnv('MODE', 'statique')
    const espion = vi.fn()
    vi.stubGlobal('fetch', espion)
    window.location.hash = '#accueil'
    render(<App />)
    expect(await screen.findByText('Console injoignable depuis cette page')).toBeInTheDocument()
    const liens = screen.getAllByRole('link', { name: /Installer la console/ })
    expect(liens.length).toBeGreaterThanOrEqual(2)
    for (const l of liens) expect(l).toHaveAttribute('href', '#demarrer')
    expect(screen.queryByRole('link', { name: /Ouvrir la console/ })).not.toBeInTheDocument()
    // Aucune valeur : ni adresse d'écoute, ni version, ni nombre de commandes.
    expect(screen.queryByText(/commandes autorisées/)).not.toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 50))
    expect(espion).not.toHaveBeenCalled()
  })

  it('la console publiée seule ne propose ni de réessayer ni de nouvelle tentative', async () => {
    vi.stubEnv('MODE', 'statique')
    const espion = vi.fn()
    vi.stubGlobal('fetch', espion)
    window.location.hash = '#console'
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Console injoignable depuis cette page' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Réessayer/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/Nouvelles tentatives/)).not.toBeInTheDocument()
    expect(espion).not.toHaveBeenCalled()
  })
})

// ------------------------------------------------------------------ Activité

function Flamme() {
  return <span data-testid="flamme">{useActivite() ? 'vacille' : 'fixe'}</span>
}
function Execution({ actif }: { actif: boolean }) {
  useSignalerActivite(actif)
  return null
}

describe('signal d’activité', () => {
  it('vrai tant qu’une activité au moins est en cours, dès le lancement', () => {
    render(<Flamme />)
    const flamme = screen.getByTestId('flamme')
    expect(flamme).toHaveTextContent('fixe')
    let finA = (): void => undefined
    let finB = (): void => undefined
    act(() => {
      finA = commencerActivite()
    })
    expect(flamme).toHaveTextContent('vacille')
    act(() => {
      finB = commencerActivite()
      finA()
      finA()
    })
    expect(flamme).toHaveTextContent('vacille')
    act(() => finB())
    expect(flamme).toHaveTextContent('fixe')
  })

  it('useSignalerActivite suit son drapeau et s’arrête au démontage', () => {
    render(<Flamme />)
    const { rerender, unmount } = render(<Execution actif={false} />)
    expect(screen.getByTestId('flamme')).toHaveTextContent('fixe')
    rerender(<Execution actif />)
    expect(screen.getByTestId('flamme')).toHaveTextContent('vacille')
    unmount()
    expect(screen.getByTestId('flamme')).toHaveTextContent('fixe')
  })
})

// ------------------------------------------------------------------ État mémorisé

describe('état mémorisé', () => {
  it('partager garde l’identité de ce qui n’a pas changé', () => {
    const avant = { a: { x: 1, l: [1, 2] }, b: { y: 'z' }, c: [{ id: 1 }, { id: 2 }] }
    expect(partager(avant, structuredClone(avant))).toBe(avant)
    const apres = structuredClone(avant)
    apres.b.y = 'w'
    apres.c.push({ id: 3 })
    const p = partager(avant, apres)
    expect(p).not.toBe(avant)
    expect(p).toEqual(apres)
    expect(p.a).toBe(avant.a)
    expect(p.b).not.toBe(avant.b)
    expect(p.c[0]).toBe(avant.c[0])
    expect(partager(null, apres)).toBe(apres)
  })

  it('usePlatformStatus ne redessine pas quand le relevé rapporte les mêmes données', async () => {
    fakeApi()
    const rendus = { etat: 0, releve: 0 }
    function Etat() {
      usePlatformStatus()
      rendus.etat++
      return null
    }
    function Releve() {
      const { updatedAt } = useStatus()
      rendus.releve++
      return <span data-testid="releve">{updatedAt ? 'oui' : 'non'}</span>
    }
    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(
      <ConnectionProvider>
        <StatusProvider>
          <Etat />
          <Releve />
        </StatusProvider>
      </ConnectionProvider>,
    )
    await waitFor(() => expect(screen.getByTestId('releve')).toHaveTextContent('oui'))
    const etat = rendus.etat
    const releve = rendus.releve
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000 * 3)
    })
    expect(rendus.releve).toBeGreaterThan(releve)
    expect(rendus.etat).toBe(etat)
    expect(STATUS.policy.read).toBe(131)
  })
})

// ------------------------------------------------------------------ Banc d'essai

describe('banc d’essai', () => {
  it('s42 et s7 sont les notes de BENCH_TABLE, absentes là où la table n’a qu’une seed', () => {
    const note = (s: string | undefined): number | undefined => (s && /^\d/.test(s) ? Number(s.replace(',', '.')) : undefined)
    for (const ligne of BENCH_TABLE) {
      const row = BENCH.find((b) => b.name === ligne[0])
      expect(row, ligne[0]).toBeDefined()
      expect(row?.s42).toBe(note(ligne[1]))
      expect(row?.s7).toBe(note(ligne[2]))
    }
    // WhiteRabbitNeo n'est pas dans la table : aucune note par seed.
    const wrn = BENCH.find((b) => b.name === 'WhiteRabbitNeo')
    expect(wrn?.s42).toBeUndefined()
    expect(wrn?.s7).toBeUndefined()
  })
})
