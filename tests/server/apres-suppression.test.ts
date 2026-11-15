/**
 * Concordance de P5 (Responsive, C-arbitrage-P5-P1 §4) : ce que le client annonce avant de supprimer un passage d'audit
 * (`apresSuppression`, src/console/auditUtils.ts) est ce que fait le vrai registre (server/audits/registry.ts). Pour chaque
 * historique inventé, les passages sont écrits dans un dossier temporaire, le registre les charge. On note `latest()` pour le
 * couple module et cible, on supprime par `remove()`, on relit `latest()` : ce qui a changé doit être le cas prévu.
 * Rien ne touche aux données de l'utilisateur : le registre ne lit et ne supprime que dans ces dossiers, retirés à la fin.
 * Le test est côté serveur parce qu'il charge le registre (node:fs). Il lit une fonction du client : tsconfig.server.json
 * résout donc `@/` et `@shared/`, et frontiere.test.ts garde la frontière (le serveur n'importe rien de src/).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { apresSuppression } from '@/console/auditUtils.ts'
import { Audits, type AuditDeps } from '../../server/audits/registry.ts'
import type { Engine } from '../../server/engine/engine.ts'
import type { Journal } from '../../server/journal.ts'
import type { AuditRun, Settings } from '../../shared/types.ts'

const dossiers: string[] = []
afterAll(() => {
  for (const d of dossiers) fs.rmSync(d, { recursive: true, force: true })
})

let n = 0
const run = (target: string, startedAt: string, status: AuditRun['status'], module: AuditRun['module'] = 'ports'): AuditRun => ({
  id: (++n).toString(16).padStart(16, '0'),
  module,
  target,
  startedAt,
  durationMs: 1000,
  status,
  summary: '',
  findings: [],
  checks: [],
})

function charger(runs: AuditRun[]): Audits {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promethee-apres-suppression-'))
  dossiers.push(dir)
  for (const r of runs) fs.writeFileSync(path.join(dir, `${r.id}.json`), JSON.stringify(r))
  const deps: AuditDeps = { engine: {} as Engine, journal: {} as Journal, settings: () => ({}) as Settings, targets: () => [], home: dir, dir }
  return new Audits(deps)
}

const cle = (r: Pick<AuditRun, 'module' | 'target'>): string => `${r.module}|${r.target}`

/** Le cas prévu par le client et le cas constaté sur le serveur, sous la même forme. */
function comparer(runs: AuditRun[], supprime: AuditRun): { prevu: string; constate: string } {
  const audits = charger(runs)
  const prevu = apresSuppression(supprime, audits.history())
  const avant = audits.latest().find((r) => cle(r) === cle(supprime))
  audits.remove(supprime.id)
  const apres = audits.latest().find((r) => cle(r) === cle(supprime))
  const constate = avant?.id === apres?.id ? 'inchange' : apres ? `relais ${apres.id}` : 'plus-rien'
  return { prevu: prevu.cas === 'relais' ? `relais ${prevu.passage.id}` : prevu.cas, constate }
}

describe('apresSuppression suit latest() du registre', () => {
  const a = '127.0.0.1'
  const b = '192.168.1.10'
  const cas: [string, () => [AuditRun[], AuditRun]][] = [
    [
      'A : relais, avec un échec plus récent et une autre cible entre les deux',
      () => {
        const supprime = run(a, '2026-11-12T09:00:00.000Z', 'done')
        return [[run(a, '2026-11-10T09:00:00.000Z', 'done'), run(b, '2026-11-11T09:00:00.000Z', 'done'), supprime, run(a, '2026-11-13T09:00:00.000Z', 'error')], supprime]
      },
    ],
    [
      'B : plus rien, avec un échec plus ancien',
      () => {
        const supprime = run(a, '2026-11-12T09:00:00.000Z', 'done')
        return [[run(a, '2026-11-10T09:00:00.000Z', 'error'), run(b, '2026-11-11T09:00:00.000Z', 'done'), supprime], supprime]
      },
    ],
    [
      'C : un passage en échec',
      () => {
        const supprime = run(a, '2026-11-12T09:00:00.000Z', 'error')
        return [[run(a, '2026-11-10T09:00:00.000Z', 'done'), supprime], supprime]
      },
    ],
    [
      'C : un réussi plus récent existe',
      () => {
        const supprime = run(a, '2026-11-10T09:00:00.000Z', 'done')
        return [[supprime, run(a, '2026-11-12T09:00:00.000Z', 'done')], supprime]
      },
    ],
    [
      'C : même cible, autre module',
      () => {
        const supprime = run(a, '2026-11-10T09:00:00.000Z', 'done', 'tls')
        return [[supprime, run(a, '2026-11-12T09:00:00.000Z', 'done'), run(a, '2026-11-09T09:00:00.000Z', 'done', 'tls')], supprime]
      },
    ],
    [
      'égalité de startedAt entre deux relais possibles',
      () => {
        const supprime = run(a, '2026-11-12T09:00:00.000Z', 'done')
        return [[run(a, '2026-11-10T09:00:00.000Z', 'done'), run(a, '2026-11-10T09:00:00.000Z', 'done'), supprime], supprime]
      },
    ],
    [
      'égalité de startedAt avec le passage supprimé',
      () => {
        const jumeau = run(a, '2026-11-12T09:00:00.000Z', 'done')
        const supprime = run(a, '2026-11-12T09:00:00.000Z', 'done')
        return [[run(a, '2026-11-10T09:00:00.000Z', 'done'), jumeau, supprime], supprime]
      },
    ],
  ]
  for (const [nom, fabriquer] of cas) {
    it(nom, () => {
      const [runs, supprime] = fabriquer()
      const { prevu, constate } = comparer(runs, supprime)
      expect(prevu).toBe(constate)
    })
  }
})
