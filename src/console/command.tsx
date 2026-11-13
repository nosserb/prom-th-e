/** Prévisualisation d'une commande et confirmation humaine, communes au terminal et au cerveau. */
import { FolderOpen, Globe, Pencil, ShieldAlert, ShieldCheck, ShieldX, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import type { Preview, Verdict } from '@shared/types.ts'
import { LevelBadge, Modal, Ps, useArmement } from '@/components/ui.tsx'

const LEVEL_TEXT = {
  read: 'Lecture seule : la commande ne modifie rien.',
  sensitive: 'Commande sensible : elle écrit, contacte le réseau ou agit sur le système.',
  denied: 'Refusée par la politique de sécurité : elle ne sera pas exécutée.',
} as const

/** Détail du verdict : ce que la politique a vu dans la commande, et pourquoi. */
export function VerdictDetails({ verdict, cwd }: { verdict: Verdict; cwd?: string }) {
  const blocks = verdict.reasons.filter((r) => r.severity === 'block')
  const warns = verdict.reasons.filter((r) => r.severity === 'warn')
  const infos = verdict.reasons.filter((r) => r.severity === 'info')
  return (
    <div className="verdict">
      <p className={`verdict-niveau verdict-${verdict.level}`}>
        {verdict.level === 'read' ? <ShieldCheck size={16} /> : verdict.level === 'sensitive' ? <ShieldAlert size={16} /> : <ShieldX size={16} />}
        {LEVEL_TEXT[verdict.level]}
      </p>
      {blocks.length > 0 ? (
        <ul className="verdict-raisons verdict-blocages">
          {blocks.map((r) => (
            <li key={r.code + r.message}>{r.message}</li>
          ))}
        </ul>
      ) : null}
      {warns.length > 0 ? (
        <ul className="verdict-raisons verdict-alertes">
          {warns.map((r) => (
            <li key={r.code + r.message}>
              <TriangleAlert size={14} /> {r.message}
            </li>
          ))}
        </ul>
      ) : null}
      {verdict.commands.length > 0 ? (
        <ul className="verdict-commandes">
          {verdict.commands.map((c, i) => (
            <li key={`${c.name}-${i}`}>
              <LevelBadge level={c.level} />
              <span className="mono">{c.resolved && c.resolved.toLowerCase() !== c.name.toLowerCase() ? `${c.name} → ${c.resolved}` : c.name}</span>
              <span className="t3">{c.source ?? c.note}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {verdict.writes.length > 0 || verdict.network.length > 0 || cwd || infos.length > 0 ? (
        <dl className="verdict-faits">
          {cwd ? (
            <div>
              <dt>
                <FolderOpen size={14} /> Dossier
              </dt>
              <dd className="mono">{cwd}</dd>
            </div>
          ) : null}
          {verdict.writes.length > 0 ? (
            <div>
              <dt>
                <Pencil size={14} /> Écrit dans
              </dt>
              <dd className="mono">{verdict.writes.join('\n')}</dd>
            </div>
          ) : null}
          {verdict.network.length > 0 ? (
            <div>
              <dt>
                <Globe size={14} /> Contacte
              </dt>
              <dd className="mono">{verdict.network.join(', ')}</dd>
            </div>
          ) : null}
          {infos.map((r) => (
            <div key={r.code + r.message}>
              <dt>Note</dt>
              <dd>{r.message}</dd>
            </div>
          ))}
        </dl>
      ) : null}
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

/** Confirmation humaine avant exécution. Une commande sensible exige en plus de cocher la case. */
export function ConfirmCommand({ preview, source, explanation, onConfirm, onCancel }: ConfirmProps) {
  const [ack, setAck] = useState(false)
  const sensitive = preview.verdict.level === 'sensitive'
  const armement = useArmement(() => onConfirm(ack))
  return (
    <Modal
      title={sensitive ? 'Commande sensible à confirmer' : 'Exécuter cette commande ?'}
      subtitle={source === 'ai' ? 'Proposée par le modèle. Rien ne s’exécute sans ton accord.' : 'Relis la commande : elle s’exécutera telle quelle sur ta machine.'}
      onClose={onCancel}
      width={680}
      footer={
        <>
          <button type="button" className="btn btn-trait" onClick={onCancel}>
            Annuler
          </button>
          <button type="button" className="btn btn-feu" data-autofocus={sensitive ? undefined : ''} disabled={sensitive && !ack} {...armement}>
            Exécuter
          </button>
        </>
      }
    >
      <Ps code={preview.command} block />
      {explanation ? <p className="t2">{explanation}</p> : null}
      <VerdictDetails verdict={preview.verdict} cwd={preview.cwd} />
      {sensitive ? (
        <label className="coche">
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} data-autofocus="" />
          <span>J’ai lu la commande et je confirme qu’elle peut modifier ma machine ou contacter le réseau.</span>
        </label>
      ) : null}
    </Modal>
  )
}
