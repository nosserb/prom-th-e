/**
 * La frontière entre le serveur et l'interface. tsconfig.server.json résout `@/` pour qu'un test du serveur puisse lire une
 * fonction du client (apres-suppression.test.ts). Le serveur et les types partagés, eux, n'importent rien de src/ : le
 * serveur ne dépend pas de l'interface, et rien de l'interface ne part avec lui.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const RACINE = path.resolve(import.meta.dirname, '../..')

/** Les fichiers .ts d'un dossier du dépôt, chemins relatifs à la racine, avec la barre oblique. */
const fichiers = (dossier: string): string[] =>
  fs
    .readdirSync(path.join(RACINE, dossier), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts'))
    .map((f) => `${dossier}/${f.replaceAll('\\', '/')}`)

/**
 * Les imports d'une source qui visent l'interface : l'alias `@/`, ou un chemin relatif qui arrive dans src/. `dossier` : celui
 * du fichier, relatif à la racine. Les trois formes : `from '…'`, `import '…'` et `import('…')`.
 */
function versLInterface(source: string, dossier: string): string[] {
  const cibles = [...source.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g)].map((m) => m[1] ?? '')
  const dansSrc = (c: string): boolean => path.relative(RACINE, path.resolve(RACINE, dossier, c)).replaceAll('\\', '/').startsWith('src/')
  return cibles.filter((c) => c.startsWith('@/') || (c.startsWith('.') && dansSrc(c)))
}

describe('frontière entre le serveur et l’interface', () => {
  it('server/ et shared/ n’importent rien de src/', () => {
    const vus = [...fichiers('server'), ...fichiers('shared')]
    // Une garde qui ne lit rien ne prouverait rien.
    expect(vus.length).toBeGreaterThan(20)
    const fautes = vus.flatMap((f) => versLInterface(fs.readFileSync(path.join(RACINE, f), 'utf8'), path.posix.dirname(f)).map((c) => `${f} → ${c}`))
    expect(fautes).toEqual([])
  })

  it('la garde voit les formes d’import vers l’interface, et laisse passer les autres', () => {
    const voit = (source: string): boolean => versLInterface(source, 'server/audits').length > 0
    expect(voit("import { enLocal } from '@/lib/reseau.ts'")).toBe(true)
    expect(voit("import type { Route } from '../../src/lib/router.ts'")).toBe(true)
    expect(voit("const m = await import('@/lib/tons.ts')")).toBe(true)
    expect(voit("import '@/styles/console/ossature.css'")).toBe(true)
    expect(voit("import type { AuditRun } from '../../shared/types.ts'")).toBe(false)
    expect(voit("import { parseHost } from './types.ts'")).toBe(false)
    expect(voit("import fs from 'node:fs'")).toBe(false)
  })
})
