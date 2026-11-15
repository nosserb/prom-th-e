/**
 * Critère 24 réécrit (arbitrage du CD sur P3 et P7, B-decisions §17) : « Refusée » en --danger 600, et le filet de tête du message
 * de refus en --danger. Aucune autre issue ne porte ces signes. Le navigateur simulé n'applique pas les feuilles : on lit le DOM
 * (l'issue est posée sur la racine du message et sur l'issue) et les règles des deux feuilles qui les dessinent.
 */
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { JournalEntry, PolicyReason, Verdict } from '@shared/types.ts'
import App from '@/App.tsx'
import { Message } from '@/components/Message.tsx'
import { Issue } from '@/components/Status.tsx'
import { LIEN_QUI_LEVE, lieuQuiLeve, raisonDuRefus, Refus, VerdictDetails, type LieuQuiLeve } from '@/console/command.tsx'
import { lieuDuRefusAuJournal } from '@/console/Journal.tsx'
import { href } from '@/lib/router.ts'
import { TON_DE_L_ISSUE, type IssueKind } from '@/lib/tons.ts'
import { fakeApi, verdict } from './fakeApi.ts'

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

/** Une raison bloquante inventée. Rien n'est soumis : ni prévisualisation, ni exécution. */
const bloque = (code: string, subject?: string): PolicyReason => ({ code, message: `Raison ${code}${subject ? ` (${subject})` : ''}.`, severity: 'block', ...(subject ? { subject } : {}) })
const refus = (...reasons: PolicyReason[]): Verdict => verdict('denied', { reasons })

describe('le lien sous un refus mène au lieu qui lève chacune de ses raisons, sinon il n’y en a pas (CD, arbitrage P4-P8 §3)', () => {
  it('la règle, sur des verdicts inventés : un seul lieu pour toutes les raisons bloquantes, sinon aucun', () => {
    const cas: [nom: string, verdict: Verdict, lieu: LieuQuiLeve | null][] = [
      ['hors liste blanche, nommée', refus(bloque('not-allowlisted', 'winget')), 'liste-blanche'],
      ['hors liste blanche, sans sujet (type de commande non pris en charge)', refus(bloque('not-allowlisted')), null],
      ['destructrice', refus(bloque('destructive', 'Remove-Item')), 'liste-blanche'],
      ['destructrice, même sans sujet', refus(bloque('destructive')), 'liste-blanche'],
      ['deux raisons levées par la liste blanche', refus(bloque('not-allowlisted', 'winget'), bloque('destructive', 'Remove-Item')), 'liste-blanche'],
      ['cible hors périmètre', refus(bloque('target-out-of-scope', '192.0.2.10')), 'perimetre'],
      ['chemin réseau seul', refus(bloque('unc-path')), null],
      ['interdite', refus(bloque('forbidden')), null],
      ['mixte : destructrice et chemin réseau', refus(bloque('destructive', 'Remove-Item'), bloque('unc-path')), null],
      ['mixte : hors liste blanche nommée et sans sujet', refus(bloque('not-allowlisted', 'winget'), bloque('not-allowlisted')), null],
      ['mixte : cible hors périmètre et chemin réseau', refus(bloque('target-out-of-scope', '192.0.2.10'), bloque('unc-path')), null],
      ['deux lieux : liste blanche et périmètre', refus(bloque('destructive', 'Remove-Item'), bloque('target-out-of-scope', '192.0.2.10')), null],
      ['aucune raison bloquante', refus(), null],
      [
        'un avis et une note ne comptent pas',
        refus(bloque('destructive', 'Remove-Item'), { code: 'unc-path', message: 'Avis.', severity: 'warn' }, { code: 'forbidden', message: 'Note.', severity: 'info' }),
        'liste-blanche',
      ],
    ]
    expect(cas.map(([nom, v]) => [nom, lieuQuiLeve(v)])).toEqual(cas.map(([nom, , lieu]) => [nom, lieu]))
  })

  it('le message du refus : la raison entière d’abord, le lien après, et rien quand aucun lieu ne lève le refus', () => {
    const voir = (v: Verdict): { lien: HTMLElement | null; message: HTMLElement } => {
      const vue = render(<Refus verdict={v} />)
      const message = vue.container.querySelector('.message') as HTMLElement
      return { lien: message.querySelector('a'), message }
    }
    const blanche = voir(refus(bloque('not-allowlisted', 'winget'), bloque('destructive', 'Remove-Item')))
    expect(blanche.lien).toHaveTextContent('Voir la liste blanche')
    expect(blanche.lien).toHaveAttribute('href', '#console-reglages-liste-blanche')
    const raison = screen.getByText('Raison not-allowlisted (winget). Raison destructive (Remove-Item).')
    expect(raison.compareDocumentPosition(blanche.lien as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    cleanup()

    const perimetre = voir(refus(bloque('target-out-of-scope', '192.0.2.10')))
    expect(perimetre.lien).toHaveTextContent('Voir le périmètre')
    expect(perimetre.lien).toHaveAttribute('href', '#console-audits')
    cleanup()

    for (const v of [refus(bloque('not-allowlisted')), refus(bloque('destructive', 'Remove-Item'), bloque('unc-path')), refus(bloque('forbidden'))]) {
      const { lien, message } = voir(v)
      expect(lien).toBeNull()
      expect(message.querySelector('.message-action')).toBeNull()
      expect(message).toHaveTextContent(raisonDuRefus(v))
      cleanup()
    }
  })

  it('le détail d’une proposition du Cerveau passe par le même refus', () => {
    const vue = render(<VerdictDetails verdict={refus(bloque('destructive', 'Remove-Item'), bloque('unc-path'))} />)
    expect(vue.container.querySelector('.message[data-issue="refusee"]')).not.toBeNull()
    expect(vue.container.querySelector('a')).toBeNull()
    cleanup()
    render(<VerdictDetails verdict={refus(bloque('target-out-of-scope', '192.0.2.10'))} />)
    expect(screen.getByRole('link', { name: 'Voir le périmètre' })).toHaveAttribute('href', '#console-audits')
  })

  it('une seule source : les libellés des liens de refus ne sont écrits que dans command.tsx, et sous le terminal pour sa note de politique', () => {
    // Le libellé écrit comme texte d'un élément ou comme chaîne, pas cité dans un commentaire.
    const ou = (mot: string): string[] =>
      tsx()
        .filter((f) => !f.startsWith('atelier/'))
        .filter((f) => new RegExp(`(['"\x60]|>\\s*)${mot}`).test(lire(f)))
        .sort()
    expect(ou('Voir la liste blanche')).toEqual(['console/Terminal.tsx', 'console/command.tsx'])
    expect(ou('Voir le périmètre')).toEqual(['console/command.tsx'])
    // La note sous le terminal n'est pas un refus : elle mène à la liste blanche, par sa propre adresse.
    expect(lire('console/Terminal.tsx')).toMatch(/href=\{href\(\{ page: 'settings', partie: 'liste-blanche' \}\)\}>\s*Voir la liste blanche\s*<\/a>/)
  })
})

/** Une entrée de journal inventée. */
const entree = (over: Partial<JournalEntry> & Pick<JournalEntry, 'id' | 'kind' | 'title'>): JournalEntry => ({ at: '2026-11-14T10:00:00.000Z', outcome: 'refused', ...over })
const commandeRefusee = (id: string, codes: unknown): JournalEntry =>
  entree({ id, kind: 'refusal', title: `Commande ${id}`, detail: `Raison de ${id}.`, data: { command: `Commande ${id}`, cwd: 'C:\\Users\\essai', origin: 'terminal', codes } })

describe('le journal applique la même règle à ce qu’il garde : les codes, sans leur sujet (CD, arbitrage P4-P8 §3)', () => {
  const ENTREES: [entry: JournalEntry, lieu: LieuQuiLeve | null][] = [
    [commandeRefusee('destructive', ['destructive']), 'liste-blanche'],
    [commandeRefusee('deux-destructives', ['destructive', 'destructive']), 'liste-blanche'],
    [commandeRefusee('hors-liste', ['not-allowlisted']), null],
    [commandeRefusee('destructive-hors-liste', ['destructive', 'not-allowlisted']), null],
    [commandeRefusee('destructive-unc', ['destructive', 'unc-path']), null],
    [commandeRefusee('cible', ['target-out-of-scope']), 'perimetre'],
    [commandeRefusee('sans-code', []), null],
    [commandeRefusee('codes-illisibles', 'destructive'), null],
    [entree({ id: 'audit', kind: 'refusal', title: 'Audit « Ports » refusé : 192.0.2.10 hors périmètre', data: { module: 'ports', host: '192.0.2.10' } }), 'perimetre'],
    [entree({ id: 'audit-sans-hote', kind: 'refusal', title: 'Audit refusé', data: { module: 'ports' } }), null],
    [entree({ id: 'hote-sans-module', kind: 'refusal', title: 'Refus sans module', data: { host: '192.0.2.10' } }), null],
    // Ce qui n'est pas un refus ne mène nulle part, même avec ce qu'un refus porterait.
    [entree({ id: 'audit-en-echec', kind: 'audit', outcome: 'error', title: 'Audit « TLS » en échec', data: { module: 'tls', host: '127.0.0.1' } }), null],
    [entree({ id: 'proposition-codes', kind: 'ai', title: 'Proposition : Remove-Item y', data: { command: 'Remove-Item y', codes: ['destructive'] } }), null],
    [entree({ id: 'garde', kind: 'security', title: 'Requête rejetée par la garde : hôte inconnu', detail: 'GET /api/status', data: { code: 'host', host: 'exemple.invalid', origin: null } }), null],
    [entree({ id: 'ecartee', kind: 'ai', title: 'Proposition refusée par l’utilisateur : Remove-Item x', data: { conversation: 'c1', command: 'Remove-Item x' } }), null],
  ]

  it('sur des entrées inventées : destructive mène à la liste blanche, un audit hors périmètre au périmètre, rien d’autre', () => {
    expect(ENTREES.map(([e]) => [e.id, lieuDuRefusAuJournal(e)])).toEqual(ENTREES.map(([e, lieu]) => [e.id, lieu]))
  })

  it('dans la page, le détail ouvert montre la raison puis ce lien, ou aucun lien', async () => {
    fakeApi({ 'GET /api/journal': { entries: ENTREES.map(([e]) => e), total: ENTREES.length } })
    window.location.hash = '#console-journal'
    render(<App />)
    const user = userEvent.setup()
    for (const [e, lieu] of ENTREES) {
      if (e.kind !== 'refusal') continue
      await user.click(await screen.findByRole('button', { name: e.title }))
      const detail = document.getElementById(screen.getByRole('button', { name: e.title }).getAttribute('aria-controls') ?? '') as HTMLElement
      const message = detail.querySelector('.message[data-issue="refusee"]') as HTMLElement
      expect(message, e.id).not.toBeNull()
      const liens = within(message).queryAllByRole('link')
      if (lieu === null) expect(liens, e.id).toEqual([])
      else {
        expect(
          liens.map((l) => [l.textContent, l.getAttribute('href')]),
          e.id,
        ).toEqual([[LIEN_QUI_LEVE[lieu].mot, href(LIEN_QUI_LEVE[lieu].route)]])
        const raison = within(message).getByText(e.detail ?? e.title)
        expect(raison.compareDocumentPosition(liens[0] as Node) & Node.DOCUMENT_POSITION_FOLLOWING, e.id).toBeTruthy()
      }
      await user.click(screen.getByRole('button', { name: e.title }))
    }
  })
})
