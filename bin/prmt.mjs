#!/usr/bin/env node
/**
 * prmt : le lanceur unique de Prométhée.
 *
 *   prmt run            lance la console web (serveur + SearXNG + navigateur). Ctrl+C pour arrêter.
 *   prmt                lance la TUI (terminal) ET sa pile : liaison, SearXNG, serveur du moteur en fond. Comme prmt -m, -c, -r, "question".
 *   prmt update         met à jour Prométhée : réinstalle le paquet global depuis GitHub.
 *   prmt searxng        installe ou redémarre SearXNG (recherche web, Docker). « prmt searxng arreter » l'arrête.
 *   prmt lier           écrit le fichier de liaison de la TUI sans démarrer le serveur.
 *   prmt --help         cette aide. prmt --version : la version.
 *
 * La console est en Node (fournie par ce paquet). La TUI est en Python : au premier « prmt », un environnement
 * Python est créé tout seul (il faut Python 3.10+ sur la machine). Ollama doit être installé pour le modèle.
 */
import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const isWin = process.platform === 'win32'

/** Un module du serveur : le JS compilé (paquet installé), sinon la source .ts (développement). */
function modulePath(rel) {
  const js = path.join(root, 'lib', `${rel}.js`)
  return fs.existsSync(js) ? js : path.join(root, `${rel}.ts`)
}
const say = (s = '') => process.stdout.write(`${s}\n`)
const die = (s) => {
  process.stderr.write(`${s}\n`)
  process.exit(1)
}

function help() {
  say(`Prométhée ${pkg.version} — IA locale de cybersécurité

  prmt run            Console web : démarre le serveur et SearXNG, puis ouvre le navigateur. Ctrl+C pour arrêter.
  prmt                TUI dans le terminal, avec sa pile (liaison, SearXNG, serveur du moteur en fond). Aussi : prmt -m MODELE, -c, -r, "ta question".
  prmt update         Met à jour Prométhée : réinstalle le paquet global depuis GitHub.
  prmt searxng        Installe ou redémarre SearXNG (recherche web, Docker). « arreter » pour l'arrêter.
  prmt lier           Écrit le fichier de liaison de la TUI sans démarrer le serveur.
  prmt --help         Cette aide.    prmt --version : la version.

Prérequis : Node 24+, Ollama (https://ollama.com) avec un modèle. Pour la TUI : Python 3.10+.
Pour la recherche web : Docker. Le moteur de commandes vise Windows (PowerShell).`)
}

/** Lance une commande en premier plan, hérite des flux, et rend son code de sortie. */
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts })
  if (r.error) die(`Impossible de lancer « ${cmd} » : ${r.error.message}`)
  return r.status ?? 1
}

// ------------------------------------------------------------------ Mise à jour

/** Spec d'installation : le dépôt GitHub du paquet. « prmt update » et la commande « /update » de la TUI s'en servent. */
const UPDATE_SPEC = 'git+https://github.com/nosserb/prom-th-e.git'

/**
 * Réinstalle Prométhée globalement depuis GitHub. npm tire la dernière version du dépôt, sans rien reconstruire.
 * `--install-links` force npm à copier les fichiers du dépôt git au lieu d'y laisser un lien vers son cache (sinon,
 * sur certains environnements, l'install « réussit » mais pose un lien cassé et prmt disparaît).
 */
function runUpdate() {
  say('Mise à jour de Prométhée (réinstallation globale depuis GitHub)…')
  const code = run(isWin ? 'npm.cmd' : 'npm', ['install', '-g', '--install-links', UPDATE_SPEC], { shell: isWin })
  if (code === 0) say('Prométhée est à jour. Relance « prmt » (TUI) ou « prmt run » (console).')
  else process.stderr.write(`La mise à jour a échoué. Lance toi-même : npm install -g --install-links ${UPDATE_SPEC}\n`)
  return code
}

// ------------------------------------------------------------------ Services auto-démarrés

/** Environnement avec le dossier de données hors du paquet (sauf si l'utilisateur fixe PROMETHEE_DATA lui-même). */
function envAvecData() {
  const env = { ...process.env }
  if (!env.PROMETHEE_DATA) env.PROMETHEE_DATA = path.join(os.homedir(), '.promethee', 'data')
  return env
}

/** Écrit le fichier de liaison de la TUI (plateforme.json) sans démarrer le serveur. Jamais bloquant. */
function ecrireLiaison(env) {
  try {
    spawnSync(process.execPath, [modulePath('scripts/lier')], { cwd: root, stdio: 'ignore', env })
  } catch {
    /* la liaison n'est pas vitale : la TUI lance son propre pont au besoin */
  }
}

/** Docker est-il installé et joignable ? (condition de SearXNG) */
function dockerPret() {
  try {
    return spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0
  } catch {
    return false
  }
}

/** Démarre SearXNG en arrière-plan si Docker tourne ; sinon ne fait rien (silencieux). Processus détaché, survit à prmt. */
function demarrerSearxng() {
  if (!dockerPret()) return null
  say('Démarrage de SearXNG en arrière-plan (recherche web)…')
  try {
    const p = spawn(process.execPath, [modulePath('scripts/searxng')], { cwd: root, stdio: 'ignore', detached: true })
    p.on('error', () => {})
    p.unref()
    return p
  } catch {
    return null
  }
}

/** Démarre le serveur de la console web en tâche de fond. Rend le processus (à arrêter à la sortie) ou null. */
function demarrerServeurFond(env) {
  try {
    const p = spawn(process.execPath, [modulePath('server/index')], { cwd: root, stdio: 'ignore', env })
    p.on('error', () => {})
    return p
  } catch {
    return null
  }
}

// ------------------------------------------------------------------ Console web

function distPret() {
  return fs.existsSync(path.join(root, 'dist', 'index.html'))
}

async function runConsole(args) {
  if (!distPret()) {
    const vite = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
    if (fs.existsSync(vite)) {
      say('Construction de l’interface (première fois)…')
      if (run(process.execPath, [vite, 'build'], { cwd: root }) !== 0) die('La construction de l’interface a échoué.')
    } else {
      die('L’interface n’est pas construite (dist/ manquant) et l’outil de construction n’est pas là. Réinstalle le paquet.')
    }
  }
  const port = process.env.PROMETHEE_PORT || '4317'
  const url = `http://127.0.0.1:${port}`
  // Données hors du paquet (un node_modules global n'est pas le bon endroit), sauf si l'utilisateur fixe PROMETHEE_DATA.
  const env = envAvecData()
  // La console sert le moteur et la recherche : on démarre SearXNG en même temps (sans bloquer, ignoré si Docker est éteint).
  demarrerSearxng()
  const serveur = spawn(process.execPath, [modulePath('server/index'), ...args], { cwd: root, stdio: 'inherit', env })
  serveur.on('exit', (code) => process.exit(code ?? 0))
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => serveur.kill(sig))
  // Dès que le serveur répond, on ouvre le navigateur (sans bloquer les journaux).
  void ouvrirQuandPret(url)
}

async function ouvrirQuandPret(url) {
  const fin = Date.now() + 20_000
  while (Date.now() < fin) {
    try {
      const res = await fetch(`${url}/api/session`, { signal: AbortSignal.timeout(1500) })
      if (res.ok) {
        ouvrir(url)
        return
      }
    } catch {
      /* pas encore prêt */
    }
    await new Promise((r) => setTimeout(r, 400))
  }
}

function ouvrir(url) {
  const [cmd, args] = isWin ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}

// ------------------------------------------------------------------ TUI (Python)

function tuiDir() {
  const local = path.join(root, 'tui')
  if (fs.existsSync(path.join(local, 'prmt_tui.py'))) return local
  // En développement, la TUI n'est pas encore copiée : on la génère depuis sa source.
  const packer = path.join(root, 'scripts', 'pack-tui.mjs')
  if (fs.existsSync(packer) && run(process.execPath, [packer], { cwd: root }) === 0 && fs.existsSync(path.join(local, 'prmt_tui.py'))) return local
  return null
}

/** Trouve un Python 3.10+ sur la machine. Rend la commande (tableau), ou null. */
function trouverPython() {
  const candidats = isWin ? [['py', ['-3']], ['python', []], ['python3', []]] : [['python3', []], ['python', []]]
  for (const [cmd, pre] of candidats) {
    const r = spawnSync(cmd, [...pre, '-c', 'import sys;print("%d.%d"%sys.version_info[:2])'], { encoding: 'utf8' })
    if (r.status === 0) {
      const [maj, min] = String(r.stdout).trim().split('.').map(Number)
      if (maj === 3 && min >= 10) return [cmd, pre]
      if (maj > 3) return [cmd, pre]
    }
  }
  return null
}

function venvPython(venv) {
  return isWin ? path.join(venv, 'Scripts', 'python.exe') : path.join(venv, 'bin', 'python')
}

/** Crée l'environnement Python de la TUI au premier lancement, puis à chaque changement des dépendances. */
function preparerVenv(dir) {
  const venv = path.join(os.homedir(), '.promethee', 'tui-venv')
  const reqs = fs.readFileSync(path.join(dir, 'requirements.txt'), 'utf8')
  const empreinte = crypto.createHash('sha256').update(reqs).digest('hex').slice(0, 16)
  const marque = path.join(venv, '.prmt-reqs')
  const py = venvPython(venv)
  if (fs.existsSync(py) && fs.existsSync(marque) && fs.readFileSync(marque, 'utf8') === empreinte) return py

  const python = trouverPython()
  if (!python) die('Python 3.10+ est introuvable. Installe-le depuis https://www.python.org, puis relance « prmt ».')
  if (!fs.existsSync(py)) {
    say('Préparation de l’environnement Python de la TUI (première fois)…')
    fs.mkdirSync(path.dirname(venv), { recursive: true })
    const [cmd, pre] = python
    if (run(cmd, [...pre, '-m', 'venv', venv]) !== 0) die('Création de l’environnement Python impossible.')
  }
  say('Installation des dépendances de la TUI (textual)…')
  if (run(py, ['-m', 'pip', 'install', '--disable-pip-version-check', '-q', '-r', path.join(dir, 'requirements.txt')]) !== 0) die('Installation des dépendances de la TUI impossible.')
  fs.writeFileSync(marque, empreinte)
  return py
}

function runTui(args) {
  const dir = tuiDir()
  if (!dir) die('La TUI n’est pas incluse dans cette installation.')
  // where/which rend 0 si trouvé : on n'empêche pas le lancement, on prévient seulement.
  if (spawnSync(isWin ? 'where' : 'which', ['ollama'], { stdio: 'ignore' }).status !== 0) say('Note : Ollama est introuvable. Installe-le depuis https://ollama.com pour le modèle.')
  const py = preparerVenv(dir)
  // La TUI a besoin du moteur (politique, périmètre) et profite de la recherche : on prépare sa pile avant de lancer.
  // Liaison écrite tout de suite (pont de politique prêt) ; SearXNG en fond si Docker tourne ; serveur de la console en
  // fond (il tient la liaison à jour et sert le moteur), arrêté quand la TUI se ferme.
  const env = envAvecData()
  ecrireLiaison(env)
  demarrerSearxng()
  const serveur = demarrerServeurFond(env)
  const code = run(py, [path.join(dir, 'prmt_tui.py'), ...args], { cwd: dir, env })
  if (serveur) {
    try {
      serveur.kill()
    } catch {
      /* déjà arrêté */
    }
  }
  process.exit(code)
}

// ------------------------------------------------------------------ Aiguillage

const [sous, ...reste] = process.argv.slice(2)
if (sous === 'run') void runConsole(reste)
else if (sous === 'update' || sous === 'maj' || sous === 'upgrade') process.exit(runUpdate())
else if (sous === 'searxng') process.exit(run(process.execPath, [modulePath('scripts/searxng'), ...reste], { cwd: root }))
else if (sous === 'lier') process.exit(run(process.execPath, [modulePath('scripts/lier'), ...reste], { cwd: root }))
else if (sous === '--version' || sous === '-v') say(pkg.version)
else if (sous === 'help' || sous === '--help') help()
else runTui(process.argv.slice(2))
