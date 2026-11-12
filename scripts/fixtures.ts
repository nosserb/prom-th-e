/**
 * Enregistre l'analyse réelle de chaque commande des cas de test (tests/server/cases.ts)
 * dans tests/server/fixtures/analyses.json. À relancer sous Windows quand on ajoute un cas :
 *   node scripts/fixtures.ts
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Analysis } from '../shared/analysis.ts'
import { PowerShellAnalyzer } from '../server/engine/analyzer.ts'
import { engineEnv } from '../server/engine/runner.ts'
import { CONFIG_CHECKS } from '../server/audits/modules/local.ts'
import { CASES, EXTRA_COMMANDS } from '../tests/server/cases.ts'

const analyzer = new PowerShellAnalyzer({ env: engineEnv(process.env), cwd: os.tmpdir() })
const commands = [...new Set([...CASES.map((c) => c.command), ...CONFIG_CHECKS.map((c) => c.command), ...EXTRA_COMMANDS, 'Get-Date -Format yyyy', 'Start-Sleep -Seconds 30'])]
const out: Record<string, Analysis> = {}
for (const command of commands) {
  const analysis = await analyzer.analyze(command)
  // Les chemins des exécutables dépendent de la machine : on garde l'emplacement de Windows tel quel,
  // c'est ce que la politique vérifie.
  out[command] = analysis
}
analyzer.dispose()
const file = path.resolve(import.meta.dirname, '../tests/server/fixtures/analyses.json')
fs.mkdirSync(path.dirname(file), { recursive: true })
// Le dossier personnel est remplacé par un nom neutre : le jeu d'essai ne contient rien de la machine d'origine.
const home = JSON.stringify(os.homedir()).slice(1, -1)
const neutral = JSON.stringify('C:\\Users\\essai').slice(1, -1)
fs.writeFileSync(file, `${JSON.stringify(out, null, 1).replaceAll(home, neutral)}\n`, 'utf8')
console.log(`${commands.length} analyses écrites dans ${file}`)
