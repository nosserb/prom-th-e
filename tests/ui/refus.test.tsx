/**
 * Critère 24 réécrit (arbitrage du CD sur P3 et P7, B-decisions §17) : « Refusée » en --danger 600, et le filet de tête du message
 * de refus en --danger. Aucune autre issue ne porte ces signes. Le navigateur simulé n'applique pas les feuilles : on lit le DOM
 * (l'issue est posée sur la racine du message et sur l'issue) et les règles des deux feuilles qui les dessinent.
 */
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Message } from '@/components/Message.tsx'
import { Issue } from '@/components/Status.tsx'
import { TON_DE_L_ISSUE, type IssueKind } from '@/lib/tons.ts'

interface Fs {
  readFileSync(path: URL, encoding: 'utf8'): string
  readdirSync(path: URL, options: { recursive: true; encoding: 'utf8' }): string[]
}
const fs = (globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): Fs } }).process.getBuiltinModule('node:fs')
// En deux temps, comme garde.test.tsx : Vite réécrit la forme `new URL('…', import.meta.url)` en adresse du document simulé.
const ici = import.meta.url
const SRC = new URL('../../src/', ici)
const STYLES = new URL('../../src/styles/', ici)
const COMPOSANTS = new URL('../../src/styles/composants/', ici)
const feuille = (nom: string): string => fs.readFileSync(new URL(nom, COMPOSANTS), 'utf8')
const lister = (dossier: URL, fin: string): string[] =>
  fs
    .readdirSync(dossier, { recursive: true, encoding: 'utf8' })
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => f.endsWith(fin))
/** Les composants de src, chemins relatifs à src. */
const tsx = (): string[] => lister(SRC, '.tsx')
const lire = (f: string): string => fs.readFileSync(new URL(f, SRC), 'utf8')
/** Les feuilles de la refonte : l'héritage est gelé, et garde.test.tsx l'exclut aussi. */
const feuilles = (): string[] => lister(STYLES, '.css').filter((f) => !f.startsWith('heritage/'))

/** Les règles d'une feuille, à plat (celles d'un @container comprises), commentaires retirés. */
function regles(css: string): { selecteur: string; corps: string }[] {
  const sans = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...sans.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selecteur: (m[1] ?? '').trim().replace(/\s+/g, ' '), corps: m[2] ?? '' }))
}
const declare = (corps: string, propriete: string, valeur: string): boolean => new RegExp(`(^|[;\\s])${propriete}\\s*:\\s*${valeur.replace(/[()]/g, '\\$&')}\\s*(;|$)`).test(corps.trim())

const ISSUES: IssueKind[] = ['en-cours', 'a-toi', 'reussie', 'echec', 'refusee', 'neutre']

describe('le refus se voit, et lui seul', () => {
  it('le message et l’issue portent leur issue à la racine', () => {
    for (const kind of ISSUES) {
      const vue = render(
        <>
          <Message issue={kind} word="Mot">
            Phrase.
          </Message>
          <Issue kind={kind} />
        </>,
      )
      expect(vue.container.querySelector('.message')).toHaveAttribute('data-issue', kind)
      expect(vue.container.querySelector('.issue')).toHaveAttribute('data-issue', kind)
      expect(vue.container.querySelector('.issue .issue-mot')).not.toBeNull()
      vue.unmount()
    }
    render(
      <Message issue="refusee" word="Refusée">
        Remove-Item est refusée par défaut.
      </Message>,
    )
    expect(screen.getByText('Refusée.')).toHaveClass('message-mot')
  })

  it('« Refusée » en --danger 600, dans un message comme dans une issue', () => {
    const message = regles(feuille('message.css'))
    const issue = regles(feuille('niveau-issue.css'))
    const motDuMessage = message.find((r) => r.selecteur === ".message[data-issue='refusee'] .message-mot")
    const motDeLIssue = issue.find((r) => r.selecteur === ".issue[data-issue='refusee'] .issue-mot")
    for (const r of [motDuMessage, motDeLIssue]) {
      expect(r).toBeDefined()
      expect(declare(r?.corps ?? '', 'color', 'var(--danger)')).toBe(true)
      expect(declare(r?.corps ?? '', 'font-weight', 'var(--graisse-forte)')).toBe(true)
    }
  })

  it('aucune autre issue ne colore son mot : « Écartée par toi » (a-toi) reste en --texte', () => {
    const toutes = [...regles(feuille('message.css')), ...regles(feuille('niveau-issue.css'))]
    const surUnMot = toutes.filter((r) => /\.(message|issue)-mot\b/.test(r.selecteur) && /\bdata-issue\b/.test(r.selecteur))
    expect(surUnMot.length).toBeGreaterThan(0)
    for (const r of surUnMot) expect(r.selecteur, r.selecteur).toContain("data-issue='refusee'")
    // Aucune règle ne vise l'issue a-toi, ni dans le message, ni dans le mot de l'issue.
    expect(toutes.filter((r) => /data-issue='a-toi'/.test(r.selecteur) && /\.(message|issue)/.test(r.selecteur) && !/marge-etat/.test(r.selecteur))).toEqual([])
    // Le mot d'une issue reste en --texte 500 par défaut.
    const base = regles(feuille('niveau-issue.css')).find((r) => r.selecteur === '.issue')
    expect(declare(base?.corps ?? '', 'color', 'var(--texte)')).toBe(true)
    expect(declare(base?.corps ?? '', 'font-weight', 'var(--graisse-moyenne)')).toBe(true)
  })

})

/**
 * Les deux messages de sécurité (arbitrage du CD sur P5, §2) : le filet de tête prend le ton de la marque, en --danger pour le refus
 * et en --ambre pour l'avertissement de la loi. Le filet rouge n'existe que pour le refus, le filet ambre que pour la loi, et aucun
 * message n'a de cadre ni de fond au repos (T21, décision 13).
 */
describe('les deux messages de sécurité : filet rouge pour le refus, ambre pour la loi, et pour eux seuls', () => {
  const LOI = 'Accéder à un système sans autorisation est un délit (article 323-1 du Code pénal). Cette déclaration est écrite au journal.'

  it('la variante securite : sur tout refus, sur l’avertissement de la loi, et sur aucun autre message', () => {
    for (const kind of ISSUES) {
      const vue = render(
        <Message issue={kind} word="Mot">
          Phrase.
        </Message>,
      )
      const message = vue.container.querySelector('.message')
      if (kind === 'refusee') {
        expect(message).toHaveAttribute('data-variante', 'securite')
        expect(message).toHaveAttribute('data-ton', 'danger')
      } else expect(message, kind).not.toHaveAttribute('data-variante')
      vue.unmount()
    }
    for (const level of ['read', 'sensitive', 'destructive', 'forbidden'] as const) {
      const vue = render(<Message level={level}>Phrase.</Message>)
      expect(vue.container.querySelector('.message'), level).not.toHaveAttribute('data-variante')
      vue.unmount()
    }
    const vue = render(
      <Message issue="a-toi" word="Attention" variant="securite">
        {LOI}
      </Message>,
    )
    const loi = vue.container.querySelector('.message')
    expect(loi).toHaveAttribute('data-variante', 'securite')
    expect(loi).toHaveAttribute('data-ton', 'attention')
    // Le mot reste « Attention. », en --texte 500 : aucune règle ne vise le mot d'une issue a-toi (test plus haut).
    expect(screen.getByText('Attention.')).toHaveClass('message-mot')
  })

  it('le type n’admet la variante que pour la loi : ni un échec, ni un autre mot, ni un niveau, ni un refus (qui la porte d’office)', () => {
    // Ces lignes ne compilent pas : `npm run typecheck` échoue si l'une d'elles devient admise (directive inutilisée).
    const refusees = [
      // @ts-expect-error : un échec ne porte pas le filet rouge.
      <Message issue="echec" word="Échec" variant="securite" key="1">x</Message>,
      // @ts-expect-error : une autre demande à toi ne porte pas le filet ambre.
      <Message issue="a-toi" word="À confirmer" variant="securite" key="2">x</Message>,
      // @ts-expect-error : un niveau ne la porte pas.
      <Message level="destructive" variant="securite" key="3">x</Message>,
      // @ts-expect-error : le refus la porte d'office, elle ne se demande pas.
      <Message issue="refusee" word="Refusée" variant="securite" key="4">x</Message>,
    ]
    expect(refusees).toHaveLength(4)
  })

  it('le filet de tête : --trait par défaut, le ton de la marque dans la variante, aucune autre règle dans message.css', () => {
    const message = regles(feuille('message.css'))
    const base = message.find((r) => r.selecteur === '.message')
    expect(declare(base?.corps ?? '', 'border-block-start', '1px solid var(--trait)')).toBe(true)
    const filets = message.filter((r) => /(^|[;\s])border[\w-]*\s*:/.test(r.corps) && r.selecteur !== '.message')
    expect(filets.map((r) => r.selecteur)).toEqual([".message[data-variante='securite']"])
    expect(declare(filets[0]?.corps ?? '', 'border-block-start-color', 'var(--ton-trait)')).toBe(true)
  })

  it('le ton du filet : --danger pour le refus, --ambre pour la loi', () => {
    expect(TON_DE_L_ISSUE.refusee).toBe('danger')
    expect(TON_DE_L_ISSUE['a-toi']).toBe('attention')
    const jetons = regles(fs.readFileSync(new URL('../jetons/semantiques.css', COMPOSANTS), 'utf8'))
    const corps = (selecteur: string): string => jetons.find((r) => r.selecteur === selecteur)?.corps ?? ''
    expect(declare(corps(':root'), '--ton-danger-trait', 'var(--danger)')).toBe(true)
    expect(declare(corps(':root'), '--ton-attention-trait', 'var(--ambre)')).toBe(true)
    expect(declare(corps("[data-ton='danger']"), '--ton-trait', 'var(--ton-danger-trait)')).toBe(true)
    expect(declare(corps("[data-ton='attention']"), '--ton-trait', 'var(--ton-attention-trait)')).toBe(true)
  })

  it('dans le code, la variante ne sert qu’à l’avertissement de la loi, et sa démonstration dans l’atelier', () => {
    const usages = tsx()
      .filter((f) => f !== 'components/Message.tsx')
      .flatMap((f) =>
        [...lire(f).matchAll(/variant=(?:"securite"|\{'securite'\})/g)].map((m) => {
          const suite = lire(f).slice(m.index)
          return { f, phrase: suite.slice(suite.indexOf('>') + 1, suite.indexOf('</Message>')).replace(/\s+/g, ' ').trim() }
        }),
      )
    expect(usages.map((u) => u.f).sort()).toEqual(['atelier/Primitives.tsx', 'console/auditViews.tsx'])
    for (const u of usages) expect(u.phrase, u.f).toBe(LOI)
  })

  it('aucune autre feuille ne dessine le filet, le cadre ou le fond d’un message', () => {
    // Les classes qu'une page pose sur un message (Message, et Refus qui le rend).
    const classes = new Set(
      tsx().flatMap((f) =>
        [...lire(f).matchAll(/<(?:Message|Refus)\b([^>]*?)>/g)].flatMap((m) => [...(m[1] ?? '').matchAll(/className="([^"]+)"/g)].flatMap((c) => (c[1] ?? '').split(/\s+/))),
      ),
    )
    classes.add('message')
    const vise = (selecteur: string): boolean =>
      selecteur.split(',').some((s) => {
        const sujet = s.trim().split(/\s*[\s>+~]\s*/).at(-1) ?? ''
        return [...classes].some((c) => new RegExp(`\\.${c}(?![\\w-])`).test(sujet))
      })
    const fautes = feuilles()
      .filter((f) => f !== 'composants/message.css')
      .flatMap((f) => regles(fs.readFileSync(new URL(f, STYLES), 'utf8')).filter((r) => vise(r.selecteur) && /(^|[;\s])(border|background|outline|box-shadow)[\w-]*\s*:/.test(r.corps)).map((r) => `${f} : ${r.selecteur}`))
    expect(fautes).toEqual([])
  })
})
