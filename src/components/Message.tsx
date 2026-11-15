/**
 * Messages et états (B-plan 1.4, ARB 2.1, MVT 12 et 16, CD décisions 13, 15 et 25).
 * Un message s'écrit comme une ligne du journal : filet de tête, marge de 24 px avec une marque du système (carré d'issue,
 * bouclier du refus, ou icône d'un niveau), un mot de tête en 500 suivi d'un point, puis la phrase. Aucune icône ronde.
 * Une note n'est pas un message : une phrase en --t-note --texte-2 (classe phrase-note), sans marque ni composant.
 * Seule une arrivée fraîche (fresh) pose retombe : le ton à 16 % qui revient au fond en 400 ms.
 */
import { RefreshCw } from 'lucide-react'
import { useState, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import type { CatalogLevel } from '@shared/types.ts'
import { TON_DE_L_ISSUE, TON_DU_NIVEAU, type IssueKind } from '@/lib/tons.ts'
import { cx, frTexte } from '@/lib/format.ts'
import { Flame } from './brand.tsx'
import { Button, ButtonLink } from './Button.tsx'
import { MarqueIssue, NIVEAUX } from './Status.tsx'

export { Busy } from './Button.tsx'

/**
 * La marque et le mot de tête. Une issue : son carré (ou le bouclier), et un mot que la page écrit (« Conforme »). Un niveau :
 * son icône, et son mot à lui (« Sensible »), dans sa couleur. Le point qui suit le mot est posé par le composant.
 * La variante `securite` (CD, arbitrage de P5 §2) : le filet de tête prend le ton de la marque. Elle est réservée aux deux messages
 * de sécurité. Tout refus la porte d'office (filet --danger), et l'avertissement de la loi la demande (issue a-toi, mot
 * « Attention », filet --ambre). Le type n'en admet aucun autre.
 */
export type TeteDuMessage =
  | { issue: IssueKind; word: string; level?: undefined; variant?: undefined }
  | { issue: 'a-toi'; word: 'Attention'; variant: 'securite'; level?: undefined }
  | { level: CatalogLevel; issue?: undefined; word?: undefined; variant?: undefined }

type MessageProps = Omit<ComponentPropsWithoutRef<'div'>, 'title' | 'children'> &
  TeteDuMessage & {
    /** La phrase, sur la ligne du mot quand elle tient. */
    children: ReactNode
    action?: ReactNode
    /** Arrivée qui demande l'attention (refus, erreur) : retombe une fois. Jamais à la relecture ni au rafraîchissement. */
    fresh?: boolean
  }

export function Message({ issue, level, word, variant, action, fresh = false, children, className, ...rest }: MessageProps) {
  const [frais, setFrais] = useState(fresh)
  const niveau = level ? NIVEAUX[level] : null
  const securite = issue === 'refusee' || variant === 'securite'
  return (
    <div
      className={cx('message', className)}
      data-ton={issue ? TON_DE_L_ISSUE[issue] : level ? TON_DU_NIVEAU[level] : undefined}
      data-niveau={level}
      data-issue={issue}
      data-variante={securite ? 'securite' : undefined}
      data-frais={frais ? '' : undefined}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) setFrais(false)
      }}
      {...rest}
    >
      {/* La marque est dans la première ligne de la phrase, en retrait suspendu : elle suit la phrase quand l'action, alignée
          sur sa ligne de base, la fait descendre. */}
      <div className="message-ligne">
        <p className="message-texte">
          <span className="message-marge" aria-hidden="true">
            {niveau ? <niveau.Icone className="message-icone" /> : issue ? <MarqueIssue kind={issue} /> : null}
          </span>
          <span className="message-mot">{niveau ? niveau.mot : word}.</span> {children}
        </p>
        {action ? <div className="message-action">{action}</div> : null}
      </div>
    </div>
  )
}

/**
 * Erreur d'un chargement, avec « Réessayer » quand c'est possible. Le mot de tête est celui de l'issue : « Échec. »
 * Le message peut porter un littéral en mono (une adresse, un fichier : critère 19).
 */
export function ErrorBlock({ message, onRetry }: { message: ReactNode; onRetry?: () => void }) {
  return (
    <Message
      issue="echec"
      word="Échec"
      role="alert"
      action={
        onRetry ? (
          <Button size="s" icon={<RefreshCw aria-hidden="true" />} onClick={onRetry}>
            Réessayer
          </Button>
        ) : null
      }
    >
      {message}
    </Message>
  )
}

/** L'action d'un état vide : un vrai bouton, ou un lien qui en a l'air, avec sa zone d'appui de 44 px au doigt (QA M2, RESP R9). */
export type ActionDuVide = { label: string; icon?: ReactNode } & ({ href: string; onClick?: undefined } | { onClick(): void; href?: undefined })

/** État vide : une phrase alignée à gauche à la place des données, et son action (ARB V6). Aucune illustration. */
export function Empty({ children, action }: { children: ReactNode; action?: ActionDuVide }) {
  return (
    <div className="etat-vide">
      <p>{frTexte(children)}</p>
      {action ? (
        action.href !== undefined ? (
          <ButtonLink href={action.href} icon={action.icon}>
            {action.label}
          </ButtonLink>
        ) : (
          <Button icon={action.icon} onClick={action.onClick}>
            {action.label}
          </Button>
        )
      ) : null}
    </div>
  )
}

/**
 * Chargement d'une zone : rien pendant --attente (200 ms), puis la flamme de 36 px qui vacille et ce qui se passe, par un nom
 * (CD, décision 25) : « Analyse », « Réflexion du modèle », « Énumération des ports ». Aucun verbe tiré au hasard.
 * Le délai est une animation CSS (animation-delay et backwards) : aucune minuterie.
 */
export function Loading({ label }: { label: string }) {
  return (
    <span className="attente" role="status">
      <Flame animated className="attente-flamme" />
      {label}
    </span>
  )
}

/**
 * Squelette d'une valeur (CD, décision 15, revue de F4) : une barre --surface-3 de la largeur du littéral attendu, en signes de la police de
 * la valeur (8 pour une heure, 15 pour une adresse IPv4), après --attente. La zone dessine sa structure autour : filets et
 * rubriques écrites. Une zone qui n'a pas de structure n'a pas de squelette : Loading.
 */
export function Skeleton({ signs }: { signs: number }) {
  return <span className="squelette" style={{ inlineSize: `${signs}ch` }} aria-hidden="true" />
}
