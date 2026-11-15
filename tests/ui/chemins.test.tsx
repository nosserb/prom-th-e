/**
 * Ce que la confirmation d'une commande fait lire quand elle écrit six chemins (UX, seconde recette de P3, §9.10 ; B-decisions
 * 20). Règle de sécurité d'affichage : la description du dialogue lit chaque chemin écrit, en entier et une seule fois, que la
 * liste soit dépliée ou repliée, dans l'ordre commande, niveau, « Écrit dans », « Contacte ». Repliée, la liste devient une
 * région nommée, et le nom d'une région remplace son contenu dans une description : la description lit donc une copie en texte
 * brut, cachée, que la lecture de la page ne rencontre pas.
 * jsdom ne mesure rien : pour replier la liste, ResizeObserver est simulé et la liste des chemins déclare plus de contenu que de
 * place (reprise de .equipe/ux-p3-chemins-replies.test.tsx).
 */
import { isInaccessible, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fr } from '@/lib/format.ts'
import { CASE_SENSIBLE, CommandConfirm, PHRASE_DU_NIVEAU, type PreviewAConfirmer } from '@/components/CommandConfirm.tsx'

const echappe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const DOCS = String.raw`C:\Users\toi\Documents`
const CHEMINS = [...'abcdef'].map((l) => `${DOCS}\\${l}.txt`)
const SIX = CHEMINS.map((c) => `Get-Date | Out-File ${c}`).join('; ')
const C = { resolved: null, kind: 'Cmdlet' as const, source: null, note: '' }
const ECRIT: PreviewAConfirmer = {
  ticket: 'jeton',
  expiresAt: null,
  command: SIX,
  cwd: String.raw`C:\Users\toi`,
  verdict: {
    level: 'sensitive',
    reasons: [],
    network: [],
    writes: CHEMINS,
    commands: CHEMINS.flatMap(() => [
      { ...C, name: 'Get-Date', level: 'read' as const },
      { ...C, name: 'Out-File', level: 'sensitive' as const },
    ]),
  },
}
const CONTACTE = 'Test-NetConnection example.org -Port 443'
const ECRIT_ET_CONTACTE: PreviewAConfirmer = { ...ECRIT, command: `${SIX}; ${CONTACTE}`, verdict: { ...ECRIT.verdict, network: ['example.org:443'] } }
const rien = (): void => undefined
const REGION = 'Les 6 chemins écrits'

/** La description attendue, mot à mot : la commande, le niveau et sa phrase, puis « Écrit dans 6 chemins » et les six chemins. */
const SANS_RESEAU = new RegExp(`^${echappe(SIX)}\\s*Sensible\\s*${echappe(PHRASE_DU_NIVEAU.sensitive)}\\s*Écrit dans 6 chemins\\s*${CHEMINS.map(echappe).join('\\s*')}$`)
const AVEC_RESEAU = new RegExp(
  `^${echappe(`${SIX}; ${CONTACTE}`)}\\s*Sensible\\s*${echappe(PHRASE_DU_NIVEAU.sensitive)}\\s*Écrit dans 6 chemins\\s*${CHEMINS.map(echappe).join('\\s*')}\\s*Contacte\\s*example\\.org:443$`,
)

/** Le nombre de fois qu'un texte apparaît. */
const fois = (texte: string, motif: string): number => texte.split(motif).length - 1

/**
 * La description telle que Chrome la calcule, sur le point qui compte ici (AccName 1.2, pas 2C) : chaque élément désigné par
 * aria-describedby est lu, même caché. Dans son contenu, ce qui est caché (hidden, aria-hidden) ne l'est pas, et un élément qui
 * porte aria-label est lu par ce nom, pas par son contenu. dom-accessibility-api, qui sert toHaveAccessibleDescription, ne fait
 * pas ce remplacement pour une description : sur ce seul calcul, jsdom lirait encore les chemins d'une liste repliée en région
 * nommée, que Chrome remplace par « Les 6 chemins écrits » (UX, P3 §9.10).
 */
function descriptionCommeChrome(el: Element): string {
  const lire = (n: Node, designe: boolean): string => {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? ''
    if (!(n instanceof HTMLElement)) return ''
    if (!designe && (n.hidden || n.getAttribute('aria-hidden') === 'true')) return ''
    const nom = n.getAttribute('aria-label')?.trim()
    if (nom) return ` ${nom} `
    return [...n.childNodes].map((c) => lire(c, false)).join('')
  }
  return (el.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => {
      const cible = document.getElementById(id)
      return cible ? lire(cible, true) : ''
    })
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** La liste des chemins dit qu'elle déborde, la commande non : useDeborde la replie en région nommée. */
function replier(): void {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly rappel: () => void
      constructor(rappel: () => void) {
        this.rappel = rappel
      }
      observe(): void {
        this.rappel()
      }
      unobserve(): void {}
      disconnect(): void {}
    },
  )
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('confirmation-chemins') ? 200 : 0
  })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('confirmation-chemins') ? 60 : 0
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('confirmation qui écrit six chemins : la description les lit tous, une fois, dans l’ordre, liste dépliée ou repliée', () => {
  for (const etat of ['dépliée', 'repliée'] as const) {
    for (const [cas, apercu, attendue] of [
      ['qui écrit', ECRIT, SANS_RESEAU],
      ['qui écrit et contacte', ECRIT_ET_CONTACTE, AVEC_RESEAU],
    ] as const) {
      it(`commande ${cas}, liste ${etat}`, () => {
        if (etat === 'repliée') replier()
        render(<CommandConfirm preview={apercu} origine="modele" onConfirm={rien} onCancel={rien} />)
        const fenetre = screen.getByRole('alertdialog', { name: fr('Exécuter cette commande ?') })
        // L'état de la liste : une région nommée et focalisable quand elle est repliée, rien de tel dépliée.
        if (etat === 'repliée') expect(screen.getByRole('region', { name: REGION })).toHaveAttribute('tabindex', '0')
        else expect(screen.queryByRole('region', { name: REGION })).toBeNull()

        // La description calculée, ancrée aux deux bouts : la commande une fois, puis le niveau, puis « Écrit dans 6 chemins » et
        // les six chemins, chacun une fois et dans l'ordre, puis « Contacte » s'il y a lieu. Rien avant, rien après.
        expect(fenetre).toHaveAccessibleDescription(attendue)
        // Le même texte, calculé comme Chrome : le nom de la région ne remplace jamais les chemins.
        const lue = descriptionCommeChrome(fenetre)
        expect(lue).toMatch(attendue)
        expect(lue).not.toContain(REGION)
        const apresTitre = lue.slice(lue.indexOf('Écrit dans'))
        for (const chemin of CHEMINS) expect(fois(apresTitre, chemin), chemin).toBe(1)
      })
    }
  }

  it('la copie lue par la description est cachée : la lecture de la page ne rencontre pas les chemins une seconde fois', () => {
    replier()
    render(<CommandConfirm preview={ECRIT_ET_CONTACTE} origine="toi" onConfirm={rien} onCancel={rien} />)
    const ids = (screen.getByRole('alertdialog').getAttribute('aria-describedby') ?? '').split(/\s+/)
    expect(ids).toHaveLength(3)
    const copie = document.getElementById(ids[2] ?? '')
    expect(copie).toHaveAttribute('hidden')
    expect(isInaccessible(copie as HTMLElement)).toBe(true)
    // Ce que la page montre : chaque chemin une fois, dans la région.
    const region = screen.getByRole('region', { name: REGION })
    for (const chemin of CHEMINS) expect(fois(region.textContent ?? '', chemin)).toBe(1)
  })
})

/**
 * Les bornes, que les six chemins ne touchent pas (reprise du banc de description de l’UX, qui ne faisait qu’imprimer).
 * Un seul chemin se lit sans nombre (primitives.test.tsx, CommandConfirm). Le nombre paraît dès deux, lu et vu. Une commande
 * qui contacte le réseau sans rien écrire fait lire « Contacte » et ses hôtes, sans « Écrit dans », et le montre avant la case.
 */
describe('confirmation : le nombre de chemins dès deux, « Contacte » sans chemin', () => {
  it('deux chemins : « Écrit dans 2 chemins », dans la description et au-dessus de la liste, chaque chemin une fois', () => {
    const deux = CHEMINS.slice(0, 2)
    const commande = deux.map((c) => `Get-Date | Out-File ${c}`).join('; ')
    const apercu: PreviewAConfirmer = { ...ECRIT, command: commande, verdict: { ...ECRIT.verdict, writes: deux, commands: ECRIT.verdict.commands.slice(0, 4) } }
    render(<CommandConfirm preview={apercu} origine="modele" onConfirm={rien} onCancel={rien} />)
    const fenetre = screen.getByRole('alertdialog', { name: fr('Exécuter cette commande ?') })
    expect(fenetre).toHaveAccessibleDescription(
      new RegExp(`^${echappe(commande)}\\s*Sensible\\s*${echappe(PHRASE_DU_NIVEAU.sensitive)}\\s*Écrit dans 2 chemins\\s*${deux.map(echappe).join('\\s*')}$`),
    )
    expect(within(fenetre).getByText((_, el) => el?.tagName === 'DT' && el.textContent === 'Écrit dans 2 chemins')).toBeInTheDocument()
    // La commande cite déjà les chemins : on compte après le titre.
    const lue = descriptionCommeChrome(fenetre)
    const apresTitre = lue.slice(lue.indexOf('Écrit dans'))
    for (const chemin of deux) expect(fois(apresTitre, chemin), chemin).toBe(1)
  })

  it('le réseau seul : « Contacte » et les hôtes après le niveau, sans « Écrit dans », et « Contacte » avant la case', () => {
    const hotes = ['example.org:443', 'example.net:22']
    const apercu: PreviewAConfirmer = {
      ...ECRIT,
      command: CONTACTE,
      verdict: { ...ECRIT.verdict, writes: [], network: hotes, commands: [{ ...C, name: 'Test-NetConnection', level: 'sensitive' }] },
    }
    render(<CommandConfirm preview={apercu} origine="toi" onConfirm={rien} onCancel={rien} />)
    const fenetre = screen.getByRole('alertdialog', { name: fr('Exécuter cette commande ?') })
    expect(fenetre).toHaveAccessibleDescription(
      new RegExp(`^${echappe(CONTACTE)}\\s*Sensible\\s*${echappe(PHRASE_DU_NIVEAU.sensitive)}\\s*Contacte\\s*${echappe(hotes.join(', '))}$`),
    )
    expect(within(fenetre).queryByText(/Écrit dans/)).toBeNull()
    const contacte = within(fenetre).getByText('Contacte')
    const accord = within(fenetre).getByRole('checkbox', { name: CASE_SENSIBLE })
    expect(contacte.compareDocumentPosition(accord) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})
