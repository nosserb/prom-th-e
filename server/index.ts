/** Point d'entrée : npm start (ou « node server/index.ts »). */
import { createApp } from './app.ts'
import { VERSION, loadConfig } from './config.ts'
import { writeRendezvous } from './lien.ts'

const config = loadConfig()
const app = await createApp({ config })

app.server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') console.error(`Le port ${config.port} est déjà pris. Ferme l'autre instance de Prométhée, ou change de port avec la variable PROMETHEE_PORT.`)
  else console.error(`Le serveur n'a pas pu démarrer : ${err.message}`)
  process.exit(1)
})

app.server.listen(config.port, config.host, () => {
  const url = config.dev ? 'http://127.0.0.1:5173' : `http://${config.host}:${config.port}`
  console.log(`\n  Prométhée ${VERSION}`)
  console.log(`  Console   ${url}`)
  console.log(`  Écoute    ${config.host}:${config.port} (cette machine uniquement)`)
  console.log(`  Données   ${config.dataDir}`)
  console.log(`  Moteur    ${app.engine.available ? 'PowerShell prêt' : 'PowerShell indisponible'}`)
  // La TUI « prmt » lit ce fichier pour partager la liste blanche, le périmètre et le journal.
  const lien = writeRendezvous(config)
  console.log(`  TUI prmt  ${lien ? `reliée (${lien})` : 'non reliée : dossier Documents\\Promethee inaccessible'}\n`)
})

let closing = false
const shutdown = (): void => {
  if (closing) return
  closing = true
  void app.close().then(() => process.exit(0))
  setTimeout(() => process.exit(0), 2000).unref()
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
