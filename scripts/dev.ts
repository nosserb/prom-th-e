/**
 * Développement : npm run dev
 * Lance le serveur local (relancé à chaque modification) et Vite (rechargement à chaud de l'interface).
 * L'interface est alors sur http://127.0.0.1:5173 et relaie /api vers le serveur.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const children: ChildProcess[] = []

function start(label: string, args: string[], env: NodeJS.ProcessEnv = {}): void {
  const child = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  const print = (chunk: Buffer): void => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) if (line.trim()) console.log(`[${label}] ${line}`)
  }
  child.stdout?.on('data', print)
  child.stderr?.on('data', print)
  child.on('exit', (code) => {
    console.log(`[${label}] arrêté (code ${code ?? '?'})`)
    stop()
  })
  children.push(child)
}

let stopping = false
function stop(): void {
  if (stopping) return
  stopping = true
  for (const child of children) child.kill()
  setTimeout(() => process.exit(0), 300)
}

start('serveur', ['--watch', 'server/index.ts'], { PROMETHEE_DEV: '1' })
start('interface', [path.join('node_modules', 'vite', 'bin', 'vite.js')])
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
