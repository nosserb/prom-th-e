/**
 * Variantes demandées par P7 et acceptées par le CD (arbitrage de P3 et P7, B-decisions §17) : Register à deux colonnes en
 * étroit, l'entrée du logo choisie par la primitive, la place du canvas des braises. Et CopyButton (C-P7 §7.2) : un nom
 * accessible et un état d'échec. Le navigateur simulé n'applique pas les feuilles : on lit ce que les composants posent. Le
 * rendu est mesuré dans Chrome (.equipe/archi-registre-etroit.ts, .equipe/archi-logo-entree.ts, .equipe/archi-copier.ts).
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Embers, Logo } from '@/components/brand.tsx'
import { CopyButton, ECHEC_DE_COPIE, REANNONCE_MS } from '@/components/Code.tsx'
import { Cell, Register } from '@/components/Register.tsx'
import { TENUE } from '@/lib/mouvement.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Register en étroit', () => {
  it('une colonne en étroit par défaut, deux avec narrowColumns={2}', () => {
    const vue = render(
      <>
        <Register columns={4} label="Par défaut">
          <Cell label="Modèle">a</Cell>
        </Register>
        <Register columns={4} narrowColumns={2} label="Repères">
          <Cell label="Modèle">a</Cell>
        </Register>
      </>,
    )
    const [defaut, repere] = [...vue.container.querySelectorAll('.registre-grille')]
    expect(defaut).not.toHaveAttribute('data-etroit')
    expect(repere).toHaveAttribute('data-etroit', '2')
    expect(repere).toHaveAttribute('data-colonnes', '4')
  })
})

describe('entrée du logo', () => {
  const groupe = (c: HTMLElement): SVGGElement => c.querySelector('g.logo-entree') as SVGGElement

  it('par défaut, aucune entrée : le logo est là, gravé', () => {
    const vue = render(<Logo />)
    expect(groupe(vue.container)).not.toHaveAttribute('data-entree')
    expect(groupe(vue.container).style.getPropertyValue('--logo-retard')).toBe('')
  })

  it('« inscription » : jouée depuis le départ du foyer, puis plus du tout dans le même chargement', () => {
    const premier = render(<Logo entrance="inscription" />)
    expect(groupe(premier.container)).toHaveAttribute('data-entree', 'inscription')
    expect(groupe(premier.container).style.getPropertyValue('--logo-retard')).toMatch(/^-?\d+ms$/)
    premier.unmount()
    // Un remontage après l'inscription (retour de la console) : le logo est entier tout de suite.
    const maintenant = performance.now()
    vi.spyOn(performance, 'now').mockReturnValue(maintenant + 60_000)
    const second = render(<Logo entrance="inscription" />)
    expect(groupe(second.container)).not.toHaveAttribute('data-entree')
  })

  it('sous mouvement réduit, pas d’inscription', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((q: string) => ({ matches: q.includes('reduce'), media: q, onchange: null, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false }))
    const vue = render(<Logo entrance="inscription" />)
    expect(groupe(vue.container)).not.toHaveAttribute('data-entree')
  })
})

describe('braises', () => {
  it('la page place le canvas par sa classe, la primitive garde la sienne', () => {
    const vue = render(<Embers anchor={createRef<SVGSVGElement>()} className="hero-braises" />)
    const canvas = vue.container.querySelector('canvas')
    expect(canvas).toHaveClass('braises', 'hero-braises')
    expect(canvas).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('CopyButton', () => {
  const presse = (writeText: ((t: string) => Promise<void>) | null): void => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: writeText ? { writeText } : undefined })
  }
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard')
    vi.useRealTimers()
  })

  it('son nom : le libellé visible, puis ce qu’il copie', () => {
    render(
      <>
        <CopyButton text="npm start" subject="la commande npm start" />
        <CopyButton text="127.0.0.1" label="Copier l’adresse" />
      </>,
    )
    expect(screen.getByRole('button', { name: 'Copier la commande npm start' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copier l’adresse' })).toBeInTheDocument()
  })

  const libelle = (c: HTMLElement): Element | null => c.querySelector('.copier-libelle')
  const region = (c: HTMLElement): Element | null => c.querySelector('[aria-live="polite"]')
  /** Le clic, et ce qu'il fait tout de suite (la copie tentée, la région vidée). L'issue attend REANNONCE_MS. */
  const cliquer = async (bouton: HTMLElement): Promise<void> => {
    await act(async () => {
      bouton.focus()
      fireEvent.click(bouton)
      for (let i = 0; i < 4; i++) await Promise.resolve()
    })
  }
  const issue = async (): Promise<void> => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REANNONCE_MS)
    })
  }

  it('copié : la région vivante le dit, puis le bouton revient au repos après la tenue', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn((): Promise<void> => Promise.resolve())
    presse(writeText)
    const vue = render(<CopyButton text="npm start" subject="la commande npm start" />)
    const bouton = screen.getByRole('button', { name: 'Copier la commande npm start' })
    await cliquer(bouton)
    expect(writeText).toHaveBeenCalledWith('npm start')
    expect(region(vue.container)).toHaveTextContent('')
    await issue()
    expect(region(vue.container)).toHaveTextContent('Copié')
    expect(region(vue.container)?.closest('button')).toBeNull()
    expect(libelle(vue.container)).toHaveAttribute('data-etat', 'copie')
    // Le nom ne bouge pas pendant la tenue.
    expect(screen.getByRole('button', { name: 'Copier la commande npm start' })).toBe(bouton)
    act(() => {
      vi.advanceTimersByTime(TENUE)
    })
    expect(libelle(vue.container)).not.toHaveAttribute('data-etat')
    expect(region(vue.container)).toHaveTextContent('')
  })

  it('chaque échec s’annonce, refusé par le navigateur comme sans presse-papiers : la région se vide au clic, puis se remplit', async () => {
    vi.useFakeTimers()
    const chemins: [string, ((t: string) => Promise<void>) | null][] = [
      ['refusé par le navigateur', () => Promise.reject(new DOMException('Refus', 'NotAllowedError'))],
      ['sans presse-papiers', null],
    ]
    for (const [chemin, writeText] of chemins) {
      presse(writeText)
      const vue = render(<CopyButton text="npm start" />)
      const bouton = screen.getByRole('button', { name: 'Copier' })
      for (const fois of ['premier', 'second']) {
        await cliquer(bouton)
        // Rendu avec la région vide : le lecteur d'écran voit le changement, même quand le refus est immédiat.
        expect(region(vue.container), `${chemin}, ${fois} clic`).toHaveTextContent('')
        expect(libelle(vue.container), `${chemin}, ${fois} clic`).not.toHaveAttribute('data-etat')
        await issue()
        expect(libelle(vue.container), `${chemin}, ${fois} échec`).toHaveAttribute('data-etat', 'echec')
        expect(region(vue.container), `${chemin}, ${fois} échec`).toHaveTextContent(ECHEC_DE_COPIE)
      }
      vue.unmount()
    }
  })

  it('« Échec » reste au-delà de la tenue, jusqu’à la perte du focus ou au clic suivant (UX, relecture des libellés de P7)', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn((): Promise<void> => Promise.reject(new DOMException('Refus', 'NotAllowedError')))
    presse(writeText)
    const vue = render(<CopyButton text="npm start" />)
    const bouton = screen.getByRole('button', { name: 'Copier' })

    await cliquer(bouton)
    await issue()
    expect(libelle(vue.container)).toHaveAttribute('data-etat', 'echec')
    act(() => {
      vi.advanceTimersByTime(TENUE * 10)
    })
    expect(libelle(vue.container)).toHaveAttribute('data-etat', 'echec')
    expect(region(vue.container)).toHaveTextContent(ECHEC_DE_COPIE)

    // La perte du focus le clôt.
    act(() => {
      bouton.blur()
    })
    expect(libelle(vue.container)).not.toHaveAttribute('data-etat')
    expect(region(vue.container)).toHaveTextContent('')

    // Le clic suivant le clôt aussi, et retente : réussie, la copie suit sa tenue (TENUE).
    await cliquer(bouton)
    await issue()
    expect(libelle(vue.container)).toHaveAttribute('data-etat', 'echec')
    writeText.mockImplementation(() => Promise.resolve())
    await cliquer(bouton)
    expect(libelle(vue.container)).not.toHaveAttribute('data-etat')
    await issue()
    expect(writeText).toHaveBeenCalledTimes(3)
    expect(libelle(vue.container)).toHaveAttribute('data-etat', 'copie')
    act(() => {
      vi.advanceTimersByTime(TENUE)
    })
    expect(libelle(vue.container)).not.toHaveAttribute('data-etat')
  })

  it('« Copié » ne survit pas à sa tenue, même sans perte du focus', async () => {
    vi.useFakeTimers()
    presse(() => Promise.resolve())
    const vue = render(<CopyButton text="npm start" />)
    const bouton = screen.getByRole('button', { name: 'Copier' })
    await cliquer(bouton)
    await issue()
    expect(libelle(vue.container)).toHaveAttribute('data-etat', 'copie')
    act(() => {
      vi.advanceTimersByTime(TENUE)
    })
    expect(document.activeElement).toBe(bouton)
    expect(libelle(vue.container)).not.toHaveAttribute('data-etat')
  })

  it('la région vivante est avant le bouton : un parent qui place le bouton par :last-child le trouve', () => {
    const vue = render(
      <div>
        <span>npm start</span>
        <CopyButton text="npm start" />
      </div>,
    )
    expect(vue.container.firstElementChild?.lastElementChild?.tagName).toBe('BUTTON')
  })
})
