/**
 * La borne du coordinateur sur D1 : `fr()` ne touche jamais une commande, un chemin, un argument ni une sortie, même dans un
 * texte du serveur. Ce qui les porte rend le littéral octet pour octet, et seule la prose reçoit l'insécable.
 */
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { JournalEntry } from '@shared/types.ts'
import App from '@/App.tsx'
import { VerdictDetails } from '@/console/command.tsx'
import { detailDuJournal, frProse, frRaison, RAISONS_AU_CADRE, RAISONS_BRUTES, titreDuJournal } from '@/lib/litteraux.ts'
import { fakeApi, verdict } from './fakeApi.ts'

const NB = '\u00a0'
const COMMANDE = 'Get-Process | ? { $_.CPU -gt 10 }'
const AUTRE_COMMANDE = 'Start-Sleep 5 ; Write-Host « 1 000 Mo ? »'
const CHEMIN = 'C:\\Users\\toi\\Mes essais ?\\note 5 s.txt'
const HORS = `Set-Content : « ${CHEMIN} » est en dehors des dossiers autorisés en écriture.`
const HORS_VU = `Set-Content${NB}: « ${CHEMIN} » est en dehors des dossiers autorisés en écriture.`
const LUE = `Get-Content lit en dehors de tes dossiers autorisés : ${CHEMIN}`
const LUE_VUE = `Get-Content lit en dehors de tes dossiers autorisés${NB}: ${CHEMIN}`
const DESTRUCTRICE = 'Remove-Item est une commande destructrice (efface des fichiers), refusée par défaut. Tu peux la débloquer dans Réglages › Liste blanche.'

const entree = (over: Partial<JournalEntry> & Pick<JournalEntry, 'id' | 'kind' | 'title'>): JournalEntry => ({ at: '2026-11-14T10:00:00.000Z', outcome: 'refused', ...over })
const ECARTEE = entree({ id: 'ecartee', kind: 'ai', title: `Proposition écartée par toi : ${COMMANDE}`, data: { conversation: 'c1', command: COMMANDE } })
const REFUS = entree({ id: 'refus', kind: 'refusal', title: 'Set-Content x', detail: `${HORS}\n${DESTRUCTRICE}`, data: { command: 'Set-Content x', cwd: 'C:\\Users\\essai', origin: 'terminal', codes: ['out-of-scope', 'destructive'] } })

describe('la borne de D1 : un littéral du serveur reste tel qu’il a servi', () => {
  it('un titre du journal : la commande après « : » reste octet pour octet, le cadre prend l’insécable', () => {
    expect(titreDuJournal(ECARTEE)).toBe(`Proposition écartée par toi${NB}: ${COMMANDE}`)
    const autre = titreDuJournal({ title: `Proposition écartée par toi : ${AUTRE_COMMANDE}`, data: { command: AUTRE_COMMANDE } })
    expect(autre).toBe(`Proposition écartée par toi${NB}: ${AUTRE_COMMANDE}`)
    expect(autre.slice(autre.indexOf(': ') + 2)).toBe(AUTRE_COMMANDE)
  })

  it('une commande pour titre reste brute : entière, coupée à 120 signes par le serveur, ou blancs resserrés par la TUI', () => {
    const longue = `Write-Output "a : b ?" ; ${'x'.repeat(130)}`
    const tui = 'Get-Process  |  ?  { $_.CPU -gt 10 }'
    for (const [title, command] of [
      [AUTRE_COMMANDE, AUTRE_COMMANDE],
      [`${longue.slice(0, 120)}…`, longue],
      ['Get-Process | ? { $_.CPU -gt 10 }', tui],
    ] as const) {
      expect(titreDuJournal({ title, data: { command } })).toBe(title)
    }
    // Sans « : », un titre qui n'est pas une commande reste brut lui aussi : on ne sait pas où serait le littéral.
    expect(titreDuJournal({ title: 'ecrire_fichier D:\\Notes ! 2026\\a ?.txt', data: { path: 'D:\\Notes ! 2026\\a ?.txt' } })).toBe('ecrire_fichier D:\\Notes ! 2026\\a ?.txt')
  })

  it('une raison de la politique avec un chemin et un « ? » : le chemin reste octet pour octet, seule la prose prend l’insécable', () => {
    expect(frRaison({ code: 'out-of-scope', message: HORS })).toBe(HORS_VU)
    expect(frRaison({ code: 'read-outside', message: LUE })).toBe(LUE_VUE)
    // Un cadre qui porte lui-même un littéral sans guillemets reste brut, une raison que la console ne connaît pas aussi.
    const methode = "L’appel de méthode .'a ?'() n’est pas autorisé : il échapperait à la liste blanche."
    expect(frRaison({ code: 'method-call', message: methode })).toBe(methode)
    expect(frRaison({ code: 'raison-nouvelle', message: HORS })).toBe(HORS)
  })

  it('frProse : le passage entre guillemets et les littéraux donnés restent tels quels, un guillemet seul laisse tout brut', () => {
    expect(frProse('Lancer « a ? b » ?')).toBe(`Lancer «${NB}a ? b${NB}»${NB}?`)
    expect(frProse('Analyse de fichiers sur D:\\Mes docs ! 2026 ?', ['D:\\Mes docs ! 2026'])).toBe(`Analyse de fichiers sur D:\\Mes docs ! 2026${NB}?`)
    expect(frProse('a » b ?')).toBe('a » b ?')
  })

  it('le détail d’un refus : chaque ligne suit sa raison ; brut si lignes et codes ne se répondent pas, pour la TUI, et pour une erreur', () => {
    expect(detailDuJournal(REFUS)).toBe(`${HORS_VU}\n${DESTRUCTRICE}`)
    expect(detailDuJournal({ ...REFUS, data: { ...REFUS.data, codes: ['out-of-scope'] } })).toBe(REFUS.detail)
    expect(detailDuJournal({ ...REFUS, data: { ...REFUS.data, origin: 'tui' } })).toBe(REFUS.detail)
    const erreur = 'model "x" not found : try ollama pull x ?'
    expect(detailDuJournal({ kind: 'ai', outcome: 'error', detail: erreur, data: {} })).toBe(erreur)
    expect(detailDuJournal({ kind: 'command', outcome: 'ok', detail: 'Code de sortie 0 en 45 ms.', data: {} })).toBe(`Code de sortie 0 en 45${NB}ms.`)
  })

  it('à l’écran : l’avis et la note de la politique rendent le chemin octet pour octet', () => {
    const remote = 'Test-Connection interroge une autre machine : srv 01 ?.'
    const { container } = render(
      <VerdictDetails
        verdict={verdict('read', {
          reasons: [
            { code: 'remote-host', message: remote, severity: 'warn' },
            { code: 'read-outside', message: LUE, severity: 'info' },
          ],
        })}
      />,
    )
    const textes = [...container.querySelectorAll('p')].map((p) => p.textContent)
    expect(textes).toContain(`Test-Connection interroge une autre machine${NB}: srv 01 ?.`)
    expect(textes).toContain(LUE_VUE)
  })

  it('à l’écran : le journal rend la commande d’un titre et le chemin d’un refus octet pour octet', async () => {
    fakeApi({ 'GET /api/journal': { entries: [ECARTEE, REFUS], total: 2 } })
    window.location.hash = '#console-journal'
    render(<App />)
    const user = userEvent.setup()
    const titre = await screen.findByRole('button', { name: `Proposition écartée par toi${NB}: ${COMMANDE}` })
    expect(titre.textContent).toBe(`Proposition écartée par toi${NB}: ${COMMANDE}`)
    await user.click(screen.getByRole('button', { name: 'Set-Content x' }))
    const message = document.querySelector('.journal-fiche .message[data-issue="refusee"]')
    expect(message?.textContent).toContain(`${HORS_VU}\n${DESTRUCTRICE}`)
  })
})

interface Fs {
  readFileSync(path: URL, encoding: 'utf8'): string
}
const fs = (globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): Fs } }).process.getBuiltinModule('node:fs')
// En deux temps, comme unites.test.tsx : Vite réécrit la forme `new URL('…', import.meta.url)` en adresse du document simulé.
const ici = import.meta.url
const SERVEUR = new URL('../../server/', ici)

describe('chaque raison du serveur a sa règle', () => {
  it('les codes de policy.ts, catalog.ts et bridge.ts sont tous classés, au cadre ou bruts, et jamais les deux', () => {
    const codes = new Set<string>()
    for (const f of ['engine/policy.ts', 'engine/catalog.ts', 'cli/bridge.ts']) {
      const source = fs.readFileSync(new URL(f, SERVEUR), 'utf8')
      for (const m of source.matchAll(/\b(?:block|floor|warn|info|refuse)\('([a-z-]+)'|code: '([a-z-]+)', message/g)) codes.add(m[1] ?? m[2] ?? '')
    }
    expect(codes.size).toBeGreaterThan(30)
    expect([...codes].filter((c) => !RAISONS_AU_CADRE.has(c) && !RAISONS_BRUTES.has(c))).toEqual([])
    expect([...RAISONS_AU_CADRE].filter((c) => RAISONS_BRUTES.has(c))).toEqual([])
  })
})
