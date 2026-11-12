/**
 * Rendu des réponses du modèle : un sous-ensemble de Markdown, construit en éléments React.
 * Aucun HTML venant du modèle n'est injecté : tout passe par du texte.
 */
import type { ReactNode } from 'react'
import { Ps } from '@/components/ui.tsx'

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g

function inline(text: string, keyBase: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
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
    return part
  })
}

const SHELL_LANGS = new Set(['powershell', 'ps1', 'ps', 'pwsh', 'shell', 'console', 'cmd', 'bat', 'bash', 'sh'])

export function Markdown({ source }: { source: string }) {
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
      blocks.push(
        SHELL_LANGS.has(lang) || lang === '' ? (
          <Ps key={key++} code={code} block />
        ) : (
          <pre key={key++} className="ps ps-bloc" style={{ margin: 0 }}>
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
      blocks.push(<h4 key={key++}>{inline(heading[2] ?? '', `h${key}`)}</h4>)
      i++
      continue
    }
    const bullet = /^\s*(?:[-*•]|\d{1,2}[.)])\s+/
    if (bullet.test(line)) {
      const ordered = /^\s*\d/.test(line)
      const items: ReactNode[] = []
      while (i < lines.length && bullet.test(lines[i] ?? '')) {
        items.push(<li key={items.length}>{inline((lines[i] ?? '').replace(bullet, ''), `l${key}-${items.length}`)}</li>)
        i++
      }
      blocks.push(ordered ? <ol key={key++}>{items}</ol> : <ul key={key++}>{items}</ul>)
      continue
    }
    const paragraph: string[] = []
    while (i < lines.length && (lines[i] ?? '').trim() !== '' && !/^\s*```/.test(lines[i] ?? '') && !bullet.test(lines[i] ?? '') && !/^#{1,4}\s/.test(lines[i] ?? '')) paragraph.push(lines[i++] ?? '')
    blocks.push(
      <p key={key++}>
        {paragraph.flatMap((text, n) => [...(n > 0 ? [<br key={`br${n}`} />] : []), ...inline(text, `p${key}-${n}`)])}
      </p>,
    )
  }
  return <div className="md">{blocks}</div>
}
