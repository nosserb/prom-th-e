/**
 * Copie la TUI « prmt » (Python/Textual) dans le dossier `tui/` du paquet, pour qu'elle voyage avec « npm install ».
 * `tui/` est un artéfact de construction (ignoré par git), régénéré avant chaque empaquetage (prepack) et à la demande.
 *
 * La source de vérité reste le dépôt de la TUI (ollama/promethee). Donne un autre chemin avec PROMETHEE_TUI_SRC.
 * Lancer : node scripts/pack-tui.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = process.env.PROMETHEE_TUI_SRC ? path.resolve(process.env.PROMETHEE_TUI_SRC) : path.resolve(root, '..', '..', 'ollama', 'promethee')
const dest = path.join(root, 'tui')

if (!fs.existsSync(path.join(src, 'prmt_tui.py'))) {
  console.error(`TUI introuvable à « ${src} ». Donne son chemin avec PROMETHEE_TUI_SRC, ou saute cette étape si tu n'empaquettes pas la TUI.`)
  process.exit(process.env.PROMETHEE_TUI_OPTIONAL ? 0 : 1)
}

const SKIP = new Set(['.venv', '.git', '__pycache__', 'tests', 'node_modules', '.pytest_cache'])
const filter = (s) => {
  const base = path.basename(s)
  if (SKIP.has(base)) return false
  if (base.endsWith('.pyc')) return false
  return true
}

fs.rmSync(dest, { recursive: true, force: true })
fs.mkdirSync(dest, { recursive: true })
for (const entry of ['promethee', 'prmt_tui.py', 'Modelfile', 'README.md']) {
  const from = path.join(src, entry)
  if (fs.existsSync(from)) fs.cpSync(from, path.join(dest, entry), { recursive: true, filter })
}
// textual tire rich, markdown-it-py, linkify-it-py et pygments. On épingle la version testée.
fs.writeFileSync(path.join(dest, 'requirements.txt'), 'textual>=8,<9\n')

// Le paquet peut être public : on retire des docs les chemins de la machine de dev (C:\Users\<nom>\…), pour n'exposer aucun nom.
const genericisePaths = (s) => s.replace(/([A-Za-z]:\\Users\\|\/home\/|\/Users\/)[^\\/\r\n"'`\]]+/g, '$1<utilisateur>')
for (const nom of fs.readdirSync(dest, { recursive: true })) {
  const p = path.join(dest, String(nom))
  if (!fs.statSync(p).isFile()) continue
  if (!/\.(md|txt|py)$|(^|[\\/])Modelfile$/.test(String(nom))) continue
  const avant = fs.readFileSync(p, 'utf8')
  const apres = genericisePaths(avant)
  if (apres !== avant) fs.writeFileSync(p, apres)
}

const count = (dir) => fs.readdirSync(dir, { recursive: true }).filter((n) => String(n).endsWith('.py')).length
console.log(`TUI copiée dans tui/ (${count(dest)} fichiers .py) depuis ${src}`)
