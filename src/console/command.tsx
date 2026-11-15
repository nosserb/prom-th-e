/**
 * Prévisualisation d'une commande et confirmation humaine, communes au terminal (P3) et au Cerveau (P4).
 * La confirmation est CommandConfirm (components/CommandConfirm.tsx) : l'ordre, le focus et ce qui est lu à l'ouverture y sont
 * fixés une fois pour les deux pages. Ce fichier garde les noms que le Cerveau importe (ConfirmCommand, VerdictDetails).
 */
import { useEffect } from 'react'
import type { Preview, Verdict } from '@shared/types.ts'
import { aConfirmer, CommandConfirm, detailUtile, notesDuVerdict, phraseDuNiveau } from '@/components/CommandConfirm.tsx'
import { Message } from '@/components/Message.tsx'
import { DataList, Fact } from '@/components/Register.tsx'
import { Level } from '@/components/Status.tsx'
import { frRaison } from '@/lib/litteraux.ts'
import { niveauDuRisque } from '@/lib/tons.ts'
import { href, type Route } from '@/lib/router.ts'
import '@/styles/console/commande.css'

/** La raison d'un refus : les raisons bloquantes de la politique, dans l'ordre, en une phrase chacune. */
export function raisonDuRefus(verdict: Verdict): string {
  const blocages = verdict.reasons.filter((r) => r.severity === 'block').map((r) => r.message)
  return blocages.length > 0 ? blocages.join(' ') : 'La politique de sécurité la refuse.'
}

/** Le lieu qui peut lever une raison de blocage : la liste blanche ou le périmètre des audits. */
export type LieuQuiLeve = 'liste-blanche' | 'perimetre'

/** Le lien vers chaque lieu, son adresse et son libellé. */
export const LIEN_QUI_LEVE: Readonly<Record<LieuQuiLeve, { route: Route; mot: string }>> = {
  'liste-blanche': { route: { page: 'settings', partie: 'liste-blanche' }, mot: 'Voir la liste blanche' },
  perimetre: { route: { page: 'audits' }, mot: 'Voir le périmètre' },
}

/**
 * Le lieu qui lève une raison de blocage, d'après son code. `destructive` se débloque dans la liste blanche. `not-allowlisted`
 * s'y ajoute s'il nomme ce qu'il faut ajouter (`subject`) : sans sujet, c'est un type de commande non pris en charge, que rien ne
 * lève. `target-out-of-scope` se lève en déclarant la cible au périmètre. Tout autre code n'a pas de lieu.
 */
export function lieuDeLaRaison(code: string, nommeSonSujet: boolean): LieuQuiLeve | null {
  if (code === 'destructive' || (code === 'not-allowlisted' && nommeSonSujet)) return 'liste-blanche'
  if (code === 'target-out-of-scope') return 'perimetre'
  return null
}

/** Le lieu commun à toutes les raisons, ou null s'il n'y en a aucune, si l'une n'a pas de lieu ou si deux lieux diffèrent. */
export function lieuCommun(lieux: readonly (LieuQuiLeve | null)[]): LieuQuiLeve | null {
  const premier = lieux[0] ?? null
  return premier !== null && lieux.every((l) => l === premier) ? premier : null
}

/**
 * La règle des liens sous un refus (CD, C-arbitrage-P4-P8 §3) : un refus ne montre un lien que vers le lieu qui peut lever chacune
 * de ses raisons de blocage. Une seule raison sans lieu suffit à ne rien montrer, comme deux raisons qui renvoient à deux lieux.
 * Seule source de la règle pour le terminal, le Cerveau et le détail d'une proposition. Le journal l'applique à ses codes.
 */
export function lieuQuiLeve(verdict: Verdict): LieuQuiLeve | null {
  return lieuCommun(verdict.reasons.filter((r) => r.severity === 'block').map((r) => lieuDeLaRaison(r.code, Boolean(r.subject))))
}

/** Le lien vers le lieu qui lève un refus, ou rien. `className` : la classe de lien de la page qui l'accueille. */
export function lienQuiLeve(lieu: LieuQuiLeve | null, className: string) {
  if (!lieu) return undefined
  const lien = LIEN_QUI_LEVE[lieu]
  return (
    <a className={className} href={href(lien.route)}>
      {lien.mot}
    </a>
  )
}

/**
 * Le refus de la politique (ARB 3.3 point 5, T18, MVT 16) : le message « Refusée. » et son bouclier rouge, la raison en texte
 * principal, puis le lien vers le lieu qui la lève s'il y en a un (lieuQuiLeve). Aucun dialogue. Le même message qu'au journal et
 * dans une conversation (critère 15). `frais` : arrivée qui vient de se produire, `retombe` une fois.
 * La raison est écrite une seule fois dans la page : rien ne la répète (ni région vivante, ni légende).
 */
export function Refus({ verdict, frais = false, className }: { verdict: Verdict; frais?: boolean; className?: string }) {
  return (
    <Message issue="refusee" word="Refusée" fresh={frais} className={className} action={lienQuiLeve(lieuQuiLeve(verdict), 'commande-lien')}>
      {raisonDuRefus(verdict)}
    </Message>
  )
}

/**
 * Détail du verdict hors dialogue : un refus (issue et raison), ou ce que la politique a vu dans une commande qui attend
 * (niveau et sa phrase, avis, faits). Le Cerveau s'en sert sous une proposition.
 */
export function VerdictDetails({ verdict, cwd }: { verdict: Verdict; cwd?: string }) {
  if (verdict.level === 'denied') return <Refus verdict={verdict} />
  const avis = verdict.reasons.filter((r) => r.severity === 'warn')
  const notes = notesDuVerdict(verdict)
  const detail = detailUtile(verdict)
  return (
    <div className="commande-verdict">
      <p className="commande-niveau">
        <Level level={verdict.level} />
        <span>{phraseDuNiveau({ ...verdict, level: verdict.level })}</span>
      </p>
      {avis.map((r) => (
        <p key={r.code + r.message} className="commande-avis">
          {frRaison(r)}
        </p>
      ))}
      {verdict.writes.length > 0 || verdict.network.length > 0 || cwd || detail ? (
        <DataList>
          {verdict.writes.length > 0 ? (
            <Fact label="Écrit dans" literal>
              {verdict.writes.join(', ')}
            </Fact>
          ) : null}
          {verdict.network.length > 0 ? (
            <Fact label="Contacte" literal>
              {verdict.network.join(', ')}
            </Fact>
          ) : null}
          {cwd ? (
            <Fact label="Dossier" literal>
              {cwd}
            </Fact>
          ) : null}
          {detail ? (
            <Fact label="Commandes" literal>
              {verdict.commands.map((c, i) => {
                const niveau = niveauDuRisque(c.level)
                return (
                  <span key={`${c.name}-${i}`} className="commande-detail">
                    {c.resolved && c.resolved.toLowerCase() !== c.name.toLowerCase() ? `${c.name} → ${c.resolved}` : c.name}
                    {niveau ? <Level level={niveau} /> : null}
                  </span>
                )
              })}
            </Fact>
          ) : null}
        </DataList>
      ) : null}
      {notes.map((r) => (
        <p key={r.code + r.message} className="phrase-note">
          {frRaison(r)}
        </p>
      ))}
    </div>
  )
}

interface ConfirmProps {
  preview: Preview
  /** Qui propose la commande : l'utilisateur dans le terminal, ou le modèle. */
  source: 'terminal' | 'ai'
  explanation?: string
  onConfirm(acknowledge: boolean): void
  onCancel(): void
}

/**
 * Confirmation humaine avant exécution : CommandConfirm, sous le nom que le Cerveau importe. Une commande sensible exige en plus
 * de cocher la case. Un refus n'a rien à confirmer : si une prévisualisation refusée arrive ici (la politique a changé entre la
 * proposition et ton accord), le dialogue ne s'ouvre pas et la page reprend la main par onCancel.
 */
export function ConfirmCommand({ preview, source, explanation, onConfirm, onCancel }: ConfirmProps) {
  const refusee = !aConfirmer(preview)
  useEffect(() => {
    if (refusee) onCancel()
  }, [refusee, onCancel])
  if (!aConfirmer(preview)) return null
  return <CommandConfirm preview={preview} origine={source === 'terminal' ? 'toi' : 'modele'} explication={explanation} onConfirm={onConfirm} onCancel={onCancel} />
}
