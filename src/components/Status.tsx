/**
 * Les signaux d'état (ARB 2.1, décision 9). Le niveau d'une commande : icône et mot, sans boîte. L'issue d'une opération :
 * carré de 8 px et mot. Ils ne partagent jamais un élément, et chacun se lit sans la couleur.
 */
import { Ban, OctagonAlert, ShieldCheck, ShieldX, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import type { CatalogLevel, Severity } from '@shared/types.ts'
import { SEVERITY_LABEL } from '@/lib/format.ts'
import type { IssueKind } from '@/lib/tons.ts'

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

/** Forme du carré : plein (la machine a fini ou travaille), demi (c'est ton tour), contour (rien n'a tourné). */
const FORME: Record<IssueKind, 'plein' | 'demi' | 'contour'> = { 'en-cours': 'plein', 'a-toi': 'demi', reussie: 'plein', echec: 'plein', refusee: 'contour', neutre: 'contour' }

/**
 * Issue d'une opération : le carré dans une marge de 24 px, puis le mot (« code 0 », « Refusée »…), que la page écrit.
 * « En cours » clignote sur l'horloge du feu. « Refusée » ajoute l'icône du refus, qui n'est celle d'aucun niveau.
 */
export function Issue({ kind, children }: { kind: IssueKind; children: ReactNode }) {
  const forme = FORME[kind]
  return (
    <span className="issue" data-issue={kind}>
      <span className="marge-etat" aria-hidden="true">
        <svg className="issue-carre" viewBox="0 0 8 8" width="8" height="8">
          {forme === 'plein' ? <rect width="8" height="8" /> : null}
          {forme === 'demi' ? (
            <>
              <rect x="0.5" y="0.5" width="7" height="7" data-trait="" />
              <rect y="4" width="8" height="4" />
            </>
          ) : null}
          {forme === 'contour' ? <rect x="0.5" y="0.5" width="7" height="7" data-trait="" /> : null}
        </svg>
      </span>
      {kind === 'refusee' ? <ShieldX className="issue-icone" aria-hidden="true" /> : null}
      <span className="issue-mot">{children}</span>
    </span>
  )
}

const CRANS: Record<Severity, number> = { info: 1, low: 2, medium: 3, high: 4, critical: 5 }

/** Gravité d'un constat : cinq pixels, n allumés, et le libellé. « Critique » est à 1,04:1 de l'ambre : jamais sans sa jauge et son mot. */
export function SeverityGauge({ severity }: { severity: Severity }) {
  const n = CRANS[severity]
  return (
    <span className="jauge-gravite" data-gravite={severity}>
      <svg viewBox="0 0 38 6" width="38" height="6" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <rect key={i} x={i * 8} width="6" height="6" data-allume={i < n ? '' : undefined} />
        ))}
      </svg>
      {SEVERITY_LABEL[severity]}
    </span>
  )
}
