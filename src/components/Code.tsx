/**
 * Code et sortie (B-plan 1.4). `Ps` colore une commande PowerShell sans rien interpréter : les classes `k-*` sont un contrat
 * de test. Trois tailles : dans une ligne, en bloc (--t-code), et la commande à confirmer (--t-commande, jamais coupée).
 */
import { Check, Copy, X } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { cx } from '@/lib/format.ts'
import { TENUE } from '@/lib/mouvement.ts'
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
function coupures(texte: string, accroche: ReactNode = null): ReactNode {
  if (!texte.includes(BARRE))
    return accroche === null ? (
      texte
    ) : (
      <>
        {texte}
        {accroche}
      </>
    )
  const mots = texte.split(/(\s+)/)
  return mots.flatMap((mot, i): ReactNode[] => {
    if (!mot.includes(BARRE)) return mot ? [mot] : []
    const morceaux = mot.split(BARRE)
    return morceaux.flatMap((m, j): ReactNode[] => {
      const dernier = j === morceaux.length - 1
      const segment = dernier ? m : m + BARRE
      if (!segment) return []
      const chemin = (
        <span key={`${i}-${j}`} className="chemin">
          {segment}
          {dernier && i === mots.length - 1 ? accroche : null}
        </span>
      )
      return dernier ? [chemin] : [chemin, <wbr key={`${i}-${j}-w`} />]
    })
  })
}

/**
 * Ponctuation qui ferme : elle ne commence jamais une ligne. Après un nom tenu entier (bloc en ligne : commande, paramètre,
 * segment de chemin), la ligne pourrait se couper entre le bloc et la virgule. Elle est donc rendue dans ce bloc, collée à lui.
 */
const FERMANTE = /^[,;)}]$/
const enBloc = (t: { kind: string; text: string }): boolean => t.kind === 'cmd' || t.kind === 'param' || (t.kind === 'txt' && t.text.includes(BARRE))

/**
 * La commande se lit d'un seul tenant (recette de P3, 3.9). Chrome lit chaque bloc en ligne (.k-cmd, .k-param, .chemin) comme un
 * morceau à part et met un espace entre deux blocs : « C:\ Users\ toi\ ». Ce qui va s'exécuter doit s'entendre en une chaîne.
 * Chaque morceau dessiné est donc caché à l'arbre d'accessibilité, un par un (aria-hidden), et la commande y est donnée une fois,
 * entière, par un texte hors de la vue placé après le dessin (.ps-lu). Aucune enveloppe autour du dessin : seul .ps-lu porte la
 * commande entière, et une recherche par le texte n'en trouve qu'un. .ps-lu n'est pas sélectionnable : la commande sélectionnée
 * à la main et copiée est celle du dessin, une seule fois. Le texte du dessin reste la commande telle quelle.
 */
export function Ps({ code, as = 'ligne', id, className }: PsProps) {
  const tokens = useMemo(() => tokenize(code), [code])
  const contenu: ReactNode[] = []
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i]
    if (!t) continue
    const suivant = tokens[i + 1]
    const colle = suivant && suivant.kind === 'op' && FERMANTE.test(suivant.text) && enBloc(t)
    const accroche = colle ? <span className="k-op">{suivant.text}</span> : null
    contenu.push(
      <span key={i} className={t.kind === 'txt' ? undefined : `k-${t.kind}`} aria-hidden="true">
        {coupures(t.text, accroche)}
      </span>,
    )
    if (colle) i += 1
  }
  const lu = <span className="sr ps-lu">{code}</span>
  if (as === 'ligne') {
    return (
      <code id={id} className={cx('code', className)}>
        {contenu}
        {lu}
      </code>
    )
  }
  return (
    <pre id={id} className={cx('bloc-code', className)} data-commande={as === 'commande' ? '' : undefined}>
      <code>
        {contenu}
        {lu}
      </code>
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

/** Ce que la région vivante annonce quand la copie échoue (presse-papiers absent ou refusé par le navigateur). */
export const ECHEC_DE_COPIE = 'Copie impossible. Sélectionne le texte pour le copier à la main.'

/**
 * Entre la région vivante vidée (au clic) et remplie (l'issue de la copie) : plusieurs images, pour que le lecteur d'écran voie
 * le changement. Sans cet écart, un refus immédiat (presse-papiers absent) viderait et remplirait la région avant la moindre
 * image, et un second échec ne s'annoncerait pas.
 */
export const REANNONCE_MS = 100

/**
 * Copie un texte. « Copié » reste TENUE (1 680 ms). « Échec » reste jusqu'au clic suivant ou à la perte du focus (UX, relecture
 * des libellés de P7) : le temps d'une tenue, il disparaissait avant d'être lu. La largeur du bouton ne change pas (MVT 21) : les trois libellés
 * occupent la même case. Le nom accessible est fixe : `label`, suivi de `subject` s'il est donné (« Copier » et « la commande
 * npm start » font « Copier la commande npm start »). Le libellé visible reste au début du nom (WCAG 2.5.3). Seule la région
 * vivante dit ce qui s'est passé. Elle est hors du bouton, juste avant lui : les enfants d'un bouton sont présentationnels
 * (ARIA), une région vivante y est mal annoncée. Avant et non après, pour qu'un parent qui place le bouton par `:last-child`
 * le trouve toujours (`.sr` est en position absolue, il ne prend pas de case).
 */
export function CopyButton({ text, label = 'Copier', subject }: { text: string; label?: string; subject?: string }) {
  const [etat, setEtat] = useState<'repos' | 'copie' | 'echec'>('repos')
  useEffect(() => {
    if (etat !== 'copie') return
    const timer = window.setTimeout(() => setEtat('repos'), TENUE)
    return () => window.clearTimeout(timer)
  }, [etat])
  const copier = async (): Promise<void> => {
    // Le clic suivant clôt l'échec (ou la tenue de « Copié ») et vide la région vivante, puis retente la copie. L'issue arrive
    // REANNONCE_MS plus tard au plus tôt, par les deux chemins (refus immédiat ou du navigateur) : chaque issue s'annonce.
    setEtat('repos')
    let issue: 'copie' | 'echec' = 'echec'
    try {
      if (!navigator.clipboard) throw new Error('Presse-papiers absent')
      await navigator.clipboard.writeText(text)
      issue = 'copie'
    } catch {
      issue = 'echec'
    }
    await new Promise((fin) => window.setTimeout(fin, REANNONCE_MS))
    setEtat(issue)
  }
  return (
    <>
      <span className="sr" aria-live="polite">
        {etat === 'copie' ? 'Copié' : etat === 'echec' ? ECHEC_DE_COPIE : ''}
      </span>
      <Button
        variant="nu"
        size="s"
        icon={etat === 'copie' ? <Check aria-hidden="true" /> : etat === 'echec' ? <X aria-hidden="true" /> : <Copy aria-hidden="true" />}
        aria-label={subject ? `${label} ${subject}` : label}
        onClick={() => void copier()}
        onBlur={() => setEtat((e) => (e === 'echec' ? 'repos' : e))}
      >
        {/* Les trois libellés occupent la même case : le plus large fixe la largeur. */}
        <span className="copier-libelle" data-etat={etat === 'repos' ? undefined : etat} aria-hidden="true">
          <span>{label}</span>
          <span>Copié</span>
          <span>Échec</span>
        </span>
      </Button>
    </>
  )
}
