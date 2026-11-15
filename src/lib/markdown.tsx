/**
 * Rendu des réponses du modèle : un sous-ensemble de Markdown, construit en éléments React.
 * Aucun HTML venant du modèle n'est injecté : tout passe par du texte. Un lien n'est rendu que vers http ou https.
 * Après une recherche web, les numéros cités entre crochets ([1], [2, 3]) deviennent des liens vers leurs sources, quand chaque
 * numéro en a une (les sources du tour, données par la page). Un numéro sans source reste du texte.
 * Mémorisé : le Cerveau redessine le fil à chaque jeton et à chaque relevé de l'état (toutes les 5 s), seule la réponse dont la
 * source change est recalculée (B-plan P4).
 * La mise en forme est dans composants/markdown.css, réglable par ses variables --md-* (la démo de la présentation, P8).
 */
import { memo, type ReactNode } from 'react'
import type { WebSource } from '@shared/types.ts'
import { Ps } from '@/components/Code.tsx'
import { cx } from '@/lib/format.ts'
import { adresseWeb, domaine } from '@/lib/web.ts'
import '@/styles/composants/markdown.css'

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g

/** Un renvoi aux sources : un numéro entre crochets, ou plusieurs séparés par des virgules. */
const RENVOI = /\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g

/** Les renvois d'un texte en liens vers leurs sources. Un renvoi dont un numéro n'a pas de source reste tel quel. */
function renvoyer(text: string, keyBase: string, sources: readonly WebSource[] | undefined): ReactNode[] {
  if (!sources || sources.length === 0 || !text.includes('[')) return [text]
  const out: ReactNode[] = []
  let fin = 0
  for (const m of text.matchAll(RENVOI)) {
    const cibles = (m[1] ?? '').split(',').map((n) => sources.find((s) => s.n === Number(n.trim()) && adresseWeb(s.url)))
    if (cibles.some((c) => c === undefined)) continue
    const debut = m.index
    out.push(text.slice(fin, debut), '[')
    cibles.forEach((c, i) => {
      if (!c) return
      if (i > 0) out.push(', ')
      out.push(
        <a key={`${keyBase}-r${debut}-${i}`} className="markdown-renvoi" href={c.url} target="_blank" rel="noopener noreferrer" title={c.title}>
          {c.n}
          <span className="sr">, source {domaine(c.url)}</span>
        </a>,
      )
    })
    out.push(']')
    fin = debut + m[0].length
  }
  out.push(text.slice(fin))
  return out
}

function inline(text: string, keyBase: string, sources?: readonly WebSource[]): ReactNode[] {
  return text.split(INLINE).flatMap((part, i) => {
    const key = `${keyBase}-${i}`
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={key}>{part.slice(1, -1)}</code>
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={key}>{part.slice(2, -2)}</strong>
    const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part)
    if (link)
      return (
        <a key={key} href={link[2]} target="_blank" rel="noopener noreferrer">
          {link[1]}
        </a>
      )
    return renvoyer(part, key, sources)
  })
}

const SHELL_LANGS = new Set(['powershell', 'ps1', 'ps', 'pwsh', 'shell', 'console', 'cmd', 'bat', 'bash', 'sh'])

/**
 * `curseur` : la réponse s'écrit encore. Le curseur ambre plein suit le dernier texte (MVT 19), posé par la feuille, sans
 * clignoter : la page le retire à la fin de la réponse. `sources` : celles de la recherche web du tour, pour les renvois [n].
 */
export const Markdown = memo(function Markdown({ source, curseur = false, className, sources }: { source: string; curseur?: boolean; className?: string; sources?: readonly WebSource[] | undefined }) {
  const blocks: ReactNode[] = []
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  let i = 0
  let key = 0
  while (i < lines.length) {
    const line = lines[i] ?? ''
    const fence = /^\s*```\s*([\w+-]*)\s*$/.exec(line)
    if (fence) {
      const lang = (fence[1] ?? '').toLowerCase()
      const body: string[] = []
      i++
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i] ?? '')) body.push(lines[i++] ?? '')
      i++
      const code = body.join('\n')
      // Un bloc PowerShell (ou sans langue) est coloré par Ps, le même dessin qu'au terminal. Un autre langage reste du texte
      // brut dans la même boîte : Ps le colorerait comme du PowerShell.
      blocks.push(
        SHELL_LANGS.has(lang) || lang === '' ? (
          <Ps key={key++} as="bloc" code={code} className="markdown-code" />
        ) : (
          <pre key={key++} className="markdown-brut">
            {code}
          </pre>
        ),
      )
      continue
    }
    if (line.trim() === '') {
      i++
      continue
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line)
    if (heading) {
      blocks.push(
        <p key={key++} className="markdown-titre">
          {inline(heading[2] ?? '', `h${key}`, sources)}
        </p>,
      )
      i++
      continue
    }
    const bullet = /^\s*(?:[-*•]|\d{1,2}[.)])\s+/
    if (bullet.test(line)) {
      const ordered = /^\s*\d/.test(line)
      // Les modèles séparent souvent « 1. », « 2. »… par une ligne vide : chaque liste repart du numéro écrit, pas de 1
      const start = Number(/^\s*(\d{1,2})/.exec(line)?.[1] ?? 1)
      const items: ReactNode[] = []
      while (i < lines.length && bullet.test(lines[i] ?? '')) {
        items.push(<li key={items.length}>{inline((lines[i] ?? '').replace(bullet, ''), `l${key}-${items.length}`, sources)}</li>)
        i++
      }
      blocks.push(ordered ? <ol key={key++} start={start !== 1 ? start : undefined}>{items}</ol> : <ul key={key++}>{items}</ul>)
      continue
    }
    const paragraph: string[] = []
    while (i < lines.length && (lines[i] ?? '').trim() !== '' && !/^\s*```/.test(lines[i] ?? '') && !bullet.test(lines[i] ?? '') && !/^#{1,4}\s/.test(lines[i] ?? '')) paragraph.push(lines[i++] ?? '')
    blocks.push(
      <p key={key++}>
        {paragraph.flatMap((text, n) => [...(n > 0 ? [<br key={`br${n}`} />] : []), ...inline(text, `p${key}-${n}`, sources)])}
      </p>,
    )
  }
  return (
    <div className={cx('markdown', className)} data-curseur={curseur ? '' : undefined}>
      {blocks}
    </div>
  )
})
