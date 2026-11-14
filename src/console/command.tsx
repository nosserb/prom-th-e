/**
 * Prévisualisation d'une commande et confirmation humaine, communes au terminal (P3) et au Cerveau (P4).
 * La confirmation est CommandConfirm (components/CommandConfirm.tsx) : l'ordre, le focus et ce qui est lu à l'ouverture y sont
 * fixés une fois pour les deux pages. Ce fichier garde les noms que le Cerveau importe (ConfirmCommand, VerdictDetails).
 */
import { useEffect } from 'react'
import type { Preview, Verdict } from '@shared/types.ts'
import { aConfirmer, CommandConfirm, detailUtile, PHRASE_DU_NIVEAU } from '@/components/CommandConfirm.tsx'
import { Message } from '@/components/Message.tsx'
import { DataList, Fact } from '@/components/Register.tsx'
import { Level } from '@/components/Status.tsx'
import { niveauDuRisque } from '@/lib/tons.ts'
import { href } from '@/lib/router.ts'
import '@/styles/console/commande.css'

/** La raison d'un refus : les raisons bloquantes de la politique, dans l'ordre, en une phrase chacune. */
export function raisonDuRefus(verdict: Verdict): string {
  const blocages = verdict.reasons.filter((r) => r.severity === 'block').map((r) => r.message)
  return blocages.length > 0 ? blocages.join(' ') : 'La politique de sécurité la refuse.'
}

/**
 * Le refus de la politique (ARB 3.3 point 5, T18, MVT 16) : le message « Refusée. » et son bouclier rouge, la raison en texte
 * principal, le lien vers la liste blanche. Aucun dialogue. Le même message qu'au journal et dans une conversation (critère 15). `frais` : arrivée qui vient de se produire, `retombe` une fois.
 * La raison est écrite une seule fois dans la page : rien ne la répète (ni région vivante, ni légende).
 */
export function Refus({ verdict, frais = false, className }: { verdict: Verdict; frais?: boolean; className?: string }) {
  return (
    <Message
      issue="refusee"
      word="Refusée"
      fresh={frais}
      className={className}
      action={
        <a className="commande-lien" href={href({ page: 'settings' })}>
          Voir la liste blanche
        </a>
      }
    >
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
  const notes = verdict.reasons.filter((r) => r.severity === 'info')
  const detail = detailUtile(verdict)
  return (
    <div className="commande-verdict">
      <p className="commande-niveau">
        <Level level={verdict.level} />
        <span>{PHRASE_DU_NIVEAU[verdict.level]}</span>
      </p>
      {avis.map((r) => (
        <p key={r.code + r.message} className="commande-avis">
          {r.message}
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
          {r.message}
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
