/** Tests unitaires de l'interface : coloration, rendu des réponses, routage, mise en forme, fenêtre modale, présentation. */
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Modal } from '@/components/Overlay.tsx'
import { CommandPalette } from '@/landing/widgets/CommandPalette.tsx'
import { PermissionDemo } from '@/landing/widgets/PermissionDemo.tsx'
import { ago, bytes, duration, fr, plural } from '@/lib/format.ts'
import { Markdown } from '@/lib/markdown.tsx'
import { tokenize } from '@/lib/psHighlight.ts'
import { enLocal } from '@/lib/reseau.ts'
import { href, parseRoute, type Route } from '@/lib/router.ts'
import { EXPOSEE, MOT_DE_L_ISSUE } from '@/lib/tons.ts'

describe('coloration PowerShell', () => {
  const kinds = (source: string): string[] => tokenize(source).filter((t) => t.text.trim() !== '').map((t) => `${t.kind}:${t.text}`)

  it('distingue commandes, paramètres, chaînes, variables et opérateurs', () => {
    expect(kinds('Get-Process -Name "notepad" | Where-Object { $_.CPU -gt 10 }')).toEqual([
      'cmd:Get-Process', 'param:-Name', 'str:"notepad"', 'op:|', 'cmd:Where-Object', 'op:{', 'var:$_', 'txt:.CPU', 'param:-gt', 'num:10', 'op:}',
    ])
    expect(kinds("whoami /all # commentaire")).toEqual(['cmd:whoami', 'txt:/all', 'com:# commentaire'])
  })

  it('restitue le texte à l’identique, y compris une saisie incomplète', () => {
    for (const source of ['Get-Content "fichier non fermé', "echo 'a''b' ; ls", '', '[math]::Round(3.14, 1)', 'a\nb | c'])
      expect(tokenize(source).map((t) => t.text).join('')).toBe(source)
  })
})

describe('rendu des réponses du modèle', () => {
  it('rend listes, gras, code et blocs de commandes', () => {
    render(<Markdown source={'Voici **trois** ports :\n- `135`\n- `445`\n\n```powershell\nGet-NetTCPConnection -State Listen\n```'} />)
    expect(screen.getByText('trois').tagName).toBe('STRONG')
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    // Contrat écrit : `Ps` garde ses classes k-* (B-plan 1.3), seule classe que les tests lisent.
    expect(screen.getByText('Get-NetTCPConnection').className).toBe('k-cmd')
  })

  it('garde la numérotation d’une liste dont les points sont séparés par une ligne vide', () => {
    const { container } = render(<Markdown source={'Étapes :\n\n1. **Détection**\n\n2. **Résolution**\n3. **Chargement**\n\n4. **Exécution**'} />)
    const listes = [...container.querySelectorAll('ol')]
    expect(listes.map((ol) => [ol.start, ol.children.length])).toEqual([
      [1, 1],
      [2, 2],
      [4, 1],
    ])
    expect(listes[0]?.hasAttribute('start')).toBe(false)
  })

  it('n’injecte jamais de HTML venant du modèle', () => {
    const { container } = render(<Markdown source={'<img src=x onerror="alert(1)"> <script>alert(2)</script> [lien](javascript:alert(3))'} />)
    expect(container.querySelector('img, script, a')).toBeNull()
    expect(container.textContent).toContain('<script>alert(2)</script>')
  })
})

describe('routage et mise en forme', () => {
  it('fait l’aller-retour entre une route et son ancre', () => {
    const routes: Route[] = [
      { page: 'dashboard' },
      { page: 'terminal' },
      { page: 'brain' },
      { page: 'audits' },
      { page: 'audit', module: 'tls' },
      { page: 'reports' },
      { page: 'journal' },
      { page: 'settings' },
      { page: 'settings', partie: 'liste-blanche' },
      { page: 'settings', partie: 'serveur' },
    ]
    for (const route of routes) expect(parseRoute(href(route))).toEqual(route)
    // La liste blanche et le serveur ont leur propre adresse ; les Réglages sans partie gardent la leur.
    expect(href({ page: 'settings', partie: 'liste-blanche' })).toBe('#console-reglages-liste-blanche')
    expect(href({ page: 'settings', partie: 'serveur' })).toBe('#console-reglages-serveur')
    expect(href({ page: 'settings' })).toBe('#console-reglages')
    expect(parseRoute('#console-reglages')).toEqual({ page: 'settings' })
    expect(parseRoute('#demo')).toEqual({ page: 'landing', anchor: 'demo' })
    expect(parseRoute('#console-audit-inconnu')).toEqual({ page: 'landing', anchor: 'console-audit-inconnu' })
    expect(parseRoute('')).toEqual({ page: 'landing', anchor: null })
  })

  it('met en forme durées, tailles, dates relatives et typographie française', () => {
    expect(duration(420)).toBe('420\u00a0ms')
    expect(duration(2469)).toBe('2,5\u00a0s')
    expect(duration(125_000)).toBe('2\u00a0min 5\u00a0s')
    expect(bytes(5_027_785_798)).toBe('4,7\u00a0Go')
    expect(plural(1, 'port', 'ports')).toBe('1 port')
    expect(plural(3, 'port', 'ports')).toBe('3 ports')
    expect(ago('2026-11-12T10:00:00Z', Date.parse('2026-11-12T10:03:00Z'))).toBe('il y a 3\u00a0min')
    expect(fr('Attention : 8 192 tokens « ici » ?')).toBe('Attention : 8 192 tokens « ici » ?')
  })
})

interface Fs {
  readFileSync(path: URL, encoding: 'utf8'): string
  readdirSync(path: URL, options: { recursive: true; encoding: 'utf8' }): string[]
}
const fs = (globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): Fs } }).process.getBuiltinModule('node:fs')
// En deux temps, comme garde.test.tsx : Vite réécrit la forme `new URL('…', import.meta.url)` en adresse du document simulé.
const ici = import.meta.url
const SRC = new URL('../../src/', ici)
/** Les fichiers .ts et .tsx de src dont le code, commentaires retirés, contient le motif. Chemins relatifs à src, triés. */
const ouDansSrc = (motif: RegExp): string[] =>
  fs
    .readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => /\.tsx?$/.test(f) && motif.test(fs.readFileSync(new URL(f, SRC), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')))
    .sort()

describe('adresse d’écoute du serveur et ligne « exposée »', () => {
  it('ne dit « cette machine » que pour une boucle locale, lue en entier', () => {
    const locales = ['127.0.0.1:4317', '127.0.0.1', '127.1.2.3:80', 'localhost:4317', 'LOCALHOST', '::1:4317', '[::1]:4317', '[::1]', '::ffff:127.0.0.1:4317', ' 127.0.0.1:4317 ']
    for (const a of locales) expect(enLocal(a), a).toBe(true)
    // Toutes les interfaces, le réseau local, un nom d'hôte, et deux noms qui ne commencent comme la boucle que par leurs lettres.
    const exposees = ['0.0.0.0:4317', '[::]:4317', ':::4317', '192.168.1.20:4317', '10.0.0.5', 'monpc:4317', 'localhost.exemple.fr:4317', '127.exemple.fr:4317', '1127.0.0.1:4317', '::1:4317:80', '']
    for (const a of exposees) expect(enLocal(a), a).toBe(false)
  })

  it('une seule source : enLocal dans src/lib/reseau.ts, le mot de la ligne dans tons.ts, lu par la marque « à toi »', () => {
    expect(ouDansSrc(/(?:function|const|let)\s+enLocal\b/)).toEqual(['lib/reseau.ts'])
    // Le mot écrit comme chaîne ou comme texte d'un élément. Une page le prend dans EXPOSEE, elle ne l'écrit pas.
    expect(ouDansSrc(new RegExp(`(['"\x60]|>\\s*)${EXPOSEE.mot}`))).toEqual(['lib/tons.ts'])
    expect(EXPOSEE.kind).toBe('a-toi')
    // Ce n'est pas le mot par défaut de « à toi » : une page qui l'oublie écrirait « À confirmer ».
    expect(EXPOSEE.mot).not.toBe(MOT_DE_L_ISSUE['a-toi'])
  })
})

describe('fenêtre modale', () => {
  it('se ferme avec Échap et garde le focus à l’intérieur', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(
      <Modal title="Confirmer" onClose={onClose} footer={<button type="button">Valider</button>}>
        <input aria-label="Champ" />
      </Modal>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Confirmer' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    for (let i = 0; i < 6; i++) {
      await user.tab()
      expect(dialog.contains(document.activeElement)).toBe(true)
    }
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('présentation : éléments interactifs', () => {
  it('la palette filtre par nom et par alias', async () => {
    const user = userEvent.setup()
    render(<CommandPalette />)
    expect(screen.getAllByRole('option')).toHaveLength(22)
    const input = screen.getByRole('textbox', { name: 'Filtrer les commandes de la TUI' })
    await user.type(input, 'co')
    expect(screen.getAllByRole('option').map((o) => within(o).getAllByText(/^\//)[0]?.textContent)).toEqual(['/compact', '/reprendre', '/code', '/commandes', '/contexte', '/copier'])
    await user.clear(input)
    await user.type(input, 'pe')
    expect(screen.getAllByRole('option').map((o) => within(o).getAllByText(/^\//)[0]?.textContent)).toEqual(['/permissions', '/perimetre'])
    await user.clear(input)
    await user.type(input, '/zzz')
    expect(screen.getByText(/Aucune commande ne commence par/)).toBeInTheDocument()
  })

  it('la démo de validation suit les règles de la TUI', async () => {
    const user = userEvent.setup()
    render(<PermissionDemo />)
    // Les segments disent ce que fait la commande, et chacun mène à la règle de la TUI qui lui correspond.
    const segment = (nom: string): HTMLElement => screen.getByRole('button', { name: nom })
    // Lit (Get-ChildItem), choisi au départ : verdict affiché, trois choix dont « ne plus demander »
    expect(segment('Lit')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getAllByRole('option')).toHaveLength(3)
    expect(screen.getByText('● lecture')).toBeInTheDocument()
    // Écrit (Set-Content) : sensible, signalée, redemandée à chaque fois
    await user.click(segment('Écrit'))
    expect(segment('Écrit')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getAllByRole('option')).toHaveLength(2)
    expect(screen.getByText('▲ sensible')).toBeInTheDocument()
    expect(screen.getByText(/peut modifier ou supprimer/)).toBeInTheDocument()
    screen.getByRole('listbox').focus()
    await user.keyboard('2')
    expect(await screen.findByText('Refusée')).toBeInTheDocument()
    expect(screen.getByText('Prométhée attend que tu lui dises quoi faire autrement.')).toBeInTheDocument()
    // Suppression : refusée par la politique, sans demande de validation
    await user.click(segment('Supprime'))
    expect(segment('Supprime')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.getByText('✕ Refusée par la politique')).toBeInTheDocument()
    expect(screen.getByText(/\/permissions autoriser remove-item/)).toBeInTheDocument()
    // Retour à Lit par un geste : la même règle qu'au départ
    await user.click(segment('Lit'))
    expect(screen.getAllByRole('option')).toHaveLength(3)
    expect(screen.getByText('● lecture')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /ne plus demander pour « get-childitem »/ })).toBeInTheDocument()
  })
})
