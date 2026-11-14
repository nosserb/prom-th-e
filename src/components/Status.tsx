/**
 * Les signaux d'état (ARB 2.1, décision 9). Le niveau d'une commande : icône et mot coloré, sans boîte. L'issue d'une opération :
 * marque colorée (carré de 4 cellules, ou bouclier du refus) et mot en texte principal. Ils ne partagent jamais un élément,
 * et chacun se lit sans la couleur.
 */
import { Ban, OctagonAlert, ShieldCheck, ShieldX, TriangleAlert } from 'lucide-react'
import type { CatalogLevel, Severity } from '@shared/types.ts'
import { SEVERITY_LABEL } from '@/lib/format.ts'
import { MOT_DE_L_ISSUE, type IssueKind, type MotDIssue } from '@/lib/tons.ts'

export const NIVEAUX: Record<CatalogLevel, { mot: string; Icone: typeof ShieldCheck }> = {
  read: { mot: 'Lecture', Icone: ShieldCheck },
  sensitive: { mot: 'Sensible', Icone: TriangleAlert },
  destructive: { mot: 'Destructrice', Icone: OctagonAlert },
  forbidden: { mot: 'Interdite', Icone: Ban },
}

/** Niveau d'une commande : icône de 16 px et mot, en --t-note. Destructrice et Interdite en rouge et en 600. */
export function Level({ level }: { level: CatalogLevel }) {
  const { mot, Icone } = NIVEAUX[level]
  return (
    <span className="niveau" data-niveau={level}>
      <Icone aria-hidden="true" />
      {mot}
    </span>
  )
}

/** Forme du carré : plein (la machine a fini ou travaille), demi (c'est ton tour), contour (rien n'a tourné). Refusée : le bouclier. */
const FORME: Record<Exclude<IssueKind, 'refusee'>, 'plein' | 'demi' | 'contour'> = { 'en-cours': 'plein', 'a-toi': 'demi', reussie: 'plein', echec: 'plein', neutre: 'contour' }

/**
 * La marque d'une issue dans sa marge de 24 px : le carré, ou pour « Refusée » le bouclier barré, en rouge. Elle porte la
 * couleur. Seule, elle sert aux messages et aux notifications, qui s'écrivent comme une ligne du journal (CD, décisions 13 et 14).
 */
export function MarqueIssue({ kind }: { kind: IssueKind }) {
  return (
    <span className="marge-etat" data-issue={kind} aria-hidden="true">
      {kind === 'refusee' ? <ShieldX className="issue-icone" /> : <Carre forme={FORME[kind]} />}
    </span>
  )
}

/**
 * Issue d'une opération : la marque, puis le mot, en texte principal (CD, décision 4). « En cours » clignote sur l'horloge du feu.
 * Le mot vient de tons.ts (UX C11) : celui de son kind par défaut, ou celui que rend issueDeLaFin, issueDuJournal ou
 * issueDeLaProposition. La page ne donne que la durée ou le code (detail), écrit après une virgule : « En cours, 12 s ».
 */
export function Issue({ kind, mot = MOT_DE_L_ISSUE[kind], detail }: { kind: IssueKind; mot?: MotDIssue; detail?: string }) {
  return (
    <span className="issue" data-issue={kind}>
      <MarqueIssue kind={kind} />
      <span className="issue-mot">{detail ? `${mot}, ${detail}` : mot}</span>
    </span>
  )
}

/**
 * Le carré d'issue : 4 × 4 cellules (2 unités chacune), en cellules pleines, sans trait (CD, revue de F4). Un trait d'une
 * cellule reste sur la grille des pixels à toute densité, comme la jauge de gravité et l'indicateur occupé.
 * Contour : un anneau d'une cellule autour d'un trou de 2 × 2. Demi : la rangée du haut, les deux côtés de la deuxième, les
 * deux rangées du bas (trou de 2 × 1).
 */
function Carre({ forme }: { forme: 'plein' | 'demi' | 'contour' }) {
  return (
    <svg className="issue-carre" viewBox="0 0 8 8">
      {forme === 'plein' ? <rect width="8" height="8" /> : null}
      {forme === 'demi' ? (
        <>
          <rect width="8" height="2" />
          <rect y="2" width="2" height="2" />
          <rect x="6" y="2" width="2" height="2" />
          <rect y="4" width="8" height="4" />
        </>
      ) : null}
      {forme === 'contour' ? (
        <>
          <rect width="8" height="2" />
          <rect y="2" width="2" height="4" />
          <rect x="6" y="2" width="2" height="4" />
          <rect y="6" width="8" height="2" />
        </>
      ) : null}
    </svg>
  )
}

const CRANS: Record<Severity, number> = { info: 1, low: 2, medium: 3, high: 4, critical: 5 }

/** Gravité d'un constat : cinq cases, n allumées, et le libellé. « Critique » est à 1,04:1 de l'ambre : jamais sans sa jauge et son mot. */
export function SeverityGauge({ severity }: { severity: Severity }) {
  const n = CRANS[severity]
  return (
    <span className="jauge-gravite" data-gravite={severity}>
      <svg viewBox="0 0 38 6" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <rect key={i} x={i * 8} width="6" height="6" data-allume={i < n ? '' : undefined} />
        ))}
      </svg>
      {SEVERITY_LABEL[severity]}
    </span>
  )
}
