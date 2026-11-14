/**
 * Code et sortie (B-plan 1.4). `Ps` colore une commande PowerShell sans rien interpréter : les classes `k-*` sont un contrat
 * de test. Trois tailles : dans une ligne, en bloc (--t-code), et la commande à confirmer (--t-commande, jamais coupée).
 */
import { Check, Copy } from 'lucide-react'
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { cx } from '@/lib/format.ts'
import { tokenize } from '@/lib/psHighlight.ts'
import { Button } from './Button.tsx'

interface PsProps {
  code: string
  /** `ligne` dans le texte, `bloc` sur --creux avec son contour, `commande` pour la commande qui va partir. */
  as?: 'ligne' | 'bloc' | 'commande'
  id?: string
  className?: string
}

const BARRE = '\\'

/**
 * Un chemin plus long que la ligne se coupe après une barre oblique inverse, jamais au milieu d'un nom de dossier (RESP R10) :
 * chaque segment, avec la barre qui le suit, est dans un span .chemin que code.css tient entier, et un <wbr> suit chaque barre.
 * Les espaces restent hors des spans. Rien n'ajoute de caractère : le texte lu, copié ou testé reste la commande telle quelle.
 */
function coupures(texte: string): ReactNode {
  if (!texte.includes(BARRE)) return texte
  return texte.split(/(\s+)/).flatMap((mot, i): ReactNode[] => {
    if (!mot.includes(BARRE)) return mot ? [mot] : []
    const morceaux = mot.split(BARRE)
    return morceaux.flatMap((m, j): ReactNode[] => {
      const dernier = j === morceaux.length - 1
      const segment = dernier ? m : m + BARRE
      if (!segment) return []
      const chemin = (
        <span key={`${i}-${j}`} className="chemin">
          {segment}
        </span>
      )
      return dernier ? [chemin] : [chemin, <wbr key={`${i}-${j}-w`} />]
    })
  })
}

export function Ps({ code, as = 'ligne', id, className }: PsProps) {
  const tokens = useMemo(() => tokenize(code), [code])
  const contenu = tokens.map((t, i) =>
    t.kind === 'txt' ? <Fragment key={i}>{coupures(t.text)}</Fragment> : <span key={i} className={`k-${t.kind}`}>{coupures(t.text)}</span>,
  )
  if (as === 'ligne') {
    return (
      <code id={id} className={cx('code', className)}>
        {contenu}
      </code>
    )
  }
  return (
    <pre id={id} className={cx('bloc-code', className)} data-commande={as === 'commande' ? '' : undefined}>
      <code>{contenu}</code>
    </pre>
  )
}

/**
 * Sortie d'une commande : le seul défilement horizontal admis dans la console (ARB 3.4). La zone est focalisable et nommée
 * pour qu'on la fasse défiler au clavier.
 */
export function Output({ label = 'Sortie de la commande', children, className }: { label?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cx('sortie-commande', className)} role="region" aria-label={label} tabIndex={0}>
      <pre>{children}</pre>
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="touche">{children}</kbd>
}

/** Copie un texte. « Copié » reste 1,6 s, la largeur du bouton ne change pas (MVT 21). */
export function CopyButton({ text, label = 'Copier' }: { text: string; label?: string }) {
  const [copie, setCopie] = useState(false)
  useEffect(() => {
    if (!copie) return
    const timer = window.setTimeout(() => setCopie(false), 1600)
    return () => window.clearTimeout(timer)
  }, [copie])
  return (
    <Button
      variant="nu"
      size="s"
      icon={copie ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => setCopie(true))
      }}
    >
      {/* Les deux libellés occupent la même case : la plus large fixe la largeur. Seul le texte de la région vivante change. */}
      <span className="copier-libelle" data-copie={copie ? '' : undefined}>
        <span>{label}</span>
        <span aria-hidden="true">Copié</span>
      </span>
      <span className="sr" aria-live="polite">
        {copie ? 'Copié' : ''}
      </span>
    </Button>
  )
}
