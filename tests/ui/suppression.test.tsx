/**
 * Suite de la phrase de suppression d'un passage (C-arbitrage-P5-P1 §4, B-decisions §27, textes de C-libelles-P8 §8). Les
 * rapports et le tableau de bord lisent le dernier passage réussi de chaque couple module + cible (`latest()`,
 * server/audits/registry.ts:145, et server/status.ts). La phrase dit ce qu'ils deviennent quand on supprime un passage, et
 * seulement quand ils changent. Trois historiques inventés, un par cas, ouverts depuis les Rapports. Le dialogue est fermé par
 * « Annuler » : rien n'est supprimé.
 */
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { AuditSummary, ModuleInfo } from '@shared/types.ts'
import App from '@/App.tsx'
import { apresSuppression } from '@/console/auditUtils.ts'
import { dateTime, fr } from '@/lib/format.ts'
import { fakeApi } from './fakeApi.ts'

const PORTS: ModuleInfo = {
  id: 'ports',
  letter: 'β',
  title: 'Ports autorisés',
  objective: 'Comparer les ports réellement ouverts à ceux que tu attends.',
  perimeter: 'Connexions TCP vers la cible.',
  results: 'Un constat par port inattendu.',
  input: 'target',
  fields: [],
  commands: [],
}

const AUCUN = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
let n = 0
const passage = (target: string, startedAt: string, status: AuditSummary['status']): AuditSummary => ({
  id: (++n).toString(16).padStart(16, '0'),
  module: 'ports',
  target,
  startedAt,
  durationMs: 1000,
  status,
  counts: AUCUN,
})

/** L'historique tel que le serveur l'envoie : du plus récent au plus ancien. */
const parDate = (runs: AuditSummary[]): AuditSummary[] => [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt))

const RELAIS = 'Les rapports et le tableau de bord reprendront les constats du passage du'
const PLUS_RIEN = 'Les rapports et le tableau de bord n’auront plus aucun constat de ce module pour cette cible. Rien n’est corrigé pour autant.'

/** Ouvre les Rapports sur cet historique, demande la suppression de `cible`, rend le texte du dialogue, puis annule. */
async function dialogue(historique: AuditSummary[], cible: AuditSummary): Promise<string> {
  const api = fakeApi({
    'GET /api/audits/modules': { modules: [PORTS] },
    'GET /api/audits/history': { runs: parDate(historique) },
    'GET /api/audits/findings': { runs: [] },
  })
  window.location.hash = '#console-rapports'
  render(<App />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: `Supprimer le passage « Ports autorisés » du ${dateTime(cible.startedAt)}` }))
  const fenetre = await screen.findByRole('alertdialog', { name: fr('Supprimer ce passage ?') })
  const texte = fenetre.textContent ?? ''
  await user.click(within(fenetre).getByRole('button', { name: 'Annuler' }))
  expect(api.calls.some((c) => c.method === 'DELETE')).toBe(false)
  return texte
}

describe('supprimer un passage : ce que deviennent les rapports et le tableau de bord', () => {
  it('le dernier passage réussi, avec un plus ancien : la date de celui qui prend le relais, malgré un échec plus récent', async () => {
    const ancien = passage('127.0.0.1', '2026-11-10T09:00:00.000Z', 'done')
    // Une autre cible, réussie entre les deux : elle ne compte pas pour ce couple.
    const autreCible = passage('192.168.1.10', '2026-11-11T09:00:00.000Z', 'done')
    const supprime = passage('127.0.0.1', '2026-11-12T09:00:00.000Z', 'done')
    // Plus récent, en échec : les rapports ne le lisent pas, le passage supprimé reste le dernier réussi.
    const echec = passage('127.0.0.1', '2026-11-13T09:00:00.000Z', 'error')
    const historique = [ancien, autreCible, supprime, echec]

    expect(apresSuppression(supprime, parDate(historique))).toEqual({ cas: 'relais', passage: ancien })
    const texte = await dialogue(historique, supprime)
    expect(texte).toContain(`${RELAIS} ${dateTime(ancien.startedAt)}.`)
    expect(texte).not.toContain(PLUS_RIEN)
  })

  it('le seul passage réussi du couple : plus aucun constat de ce module pour cette cible, rien n’est corrigé pour autant', async () => {
    const echecAncien = passage('127.0.0.1', '2026-11-10T09:00:00.000Z', 'error')
    const autreCible = passage('192.168.1.10', '2026-11-11T09:00:00.000Z', 'done')
    const supprime = passage('127.0.0.1', '2026-11-12T09:00:00.000Z', 'done')
    const historique = [echecAncien, autreCible, supprime]

    expect(apresSuppression(supprime, parDate(historique))).toEqual({ cas: 'plus-rien' })
    const texte = await dialogue(historique, supprime)
    expect(texte).toContain(PLUS_RIEN)
    expect(texte).not.toContain(RELAIS)
  })

  it('un passage en échec : les rapports ne changent pas, pas de suite', async () => {
    const reussi = passage('127.0.0.1', '2026-11-10T09:00:00.000Z', 'done')
    const supprime = passage('127.0.0.1', '2026-11-12T09:00:00.000Z', 'error')
    const historique = [reussi, supprime]

    expect(apresSuppression(supprime, parDate(historique))).toEqual({ cas: 'inchange' })
    const texte = await dialogue(historique, supprime)
    expect(texte).toContain('Le journal garde la ligne de ce passage, avec son résumé.')
    expect(texte).not.toContain(RELAIS)
    expect(texte).not.toContain(PLUS_RIEN)
  })

  it('un passage réussi, mais un plus récent l’est aussi : les rapports ne changent pas', () => {
    const supprime = passage('127.0.0.1', '2026-11-10T09:00:00.000Z', 'done')
    const recent = passage('127.0.0.1', '2026-11-12T09:00:00.000Z', 'done')
    expect(apresSuppression(supprime, parDate([supprime, recent]))).toEqual({ cas: 'inchange' })
  })

  it('un passage absent de l’historique : rien n’est dit plutôt que de dire faux', () => {
    const supprime = passage('127.0.0.1', '2026-11-12T09:00:00.000Z', 'done')
    expect(apresSuppression(supprime, [])).toEqual({ cas: 'inchange' })
  })
})
