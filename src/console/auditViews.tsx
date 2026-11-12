/** Vues partagées des audits : résultat d'un passage, constats, vérifications, périmètre autorisé. */
import { Check, Download, Info, Minus, Plus, Target, Trash2, TriangleAlert, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { SEVERITIES, type AuditCheck, type AuditRun, type Finding, type ScopeTarget } from '@shared/types.ts'
import { SeverityBar } from '@/components/charts.tsx'
import { Callout, Empty, ErrorBlock, Modal, SeverityBadge, Spinner } from '@/components/ui.tsx'
import { ago, dateTime, duration } from '@/lib/format.ts'
import { api, apiText, errorMessage, saveText } from '@/services/api.ts'
import { useLoad, useToast } from '@/services/stores.tsx'
import { countBySeverity } from './auditUtils.ts'

const CHECK = {
  pass: { label: 'conforme', Icon: Check, tone: 'ok' },
  fail: { label: 'à corriger', Icon: X, tone: 'ko' },
  warn: { label: 'à surveiller', Icon: TriangleAlert, tone: 'alerte' },
  info: { label: 'information', Icon: Info, tone: 'neutre' },
  skip: { label: 'non vérifié', Icon: Minus, tone: 'neutre' },
} as const

export function Checks({ checks }: { checks: readonly AuditCheck[] }) {
  return (
    <div className="tableau-zone">
      <table className="tableau verifs">
        <thead>
          <tr>
            <th>Vérification</th>
            <th>État</th>
            <th>Valeur relevée</th>
          </tr>
        </thead>
        <tbody>
          {checks.map((c, i) => {
            const { label, Icon, tone } = CHECK[c.status]
            return (
              <tr key={`${c.label}-${i}`}>
                <td>{c.label}</td>
                <td>
                  <span className={`verif verif-${tone}`}>
                    <Icon size={14} /> {label}
                  </span>
                </td>
                <td className="mono verif-valeur">{c.value}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function FindingCard({ finding, context }: { finding: Finding; context?: string }) {
  return (
    <article className="constat" style={{ '--c': `var(--sev-${finding.severity})` } as React.CSSProperties}>
      <header>
        <SeverityBadge severity={finding.severity} />
        {context ? <span className="t3">{context}</span> : null}
      </header>
      <h3>{finding.title}</h3>
      <p className="t2">{finding.detail}</p>
      {finding.evidence ? <pre className="ps ps-bloc constat-preuve">{finding.evidence}</pre> : null}
      {finding.recommendation ? (
        <p className="constat-correction">
          <b>Correction.</b> {finding.recommendation}
        </p>
      ) : null}
    </article>
  )
}

/** Résultat complet d'un passage : résumé, constats triés par gravité, tableau des vérifications, export. */
export function RunResult({ run, title }: { run: AuditRun; title: string }) {
  const toast = useToast()
  const [exporting, setExporting] = useState(false)
  const counts = countBySeverity(run.findings)
  const sorted = SEVERITIES.flatMap((s) => run.findings.filter((f) => f.severity === s))

  const exportReport = async (): Promise<void> => {
    setExporting(true)
    try {
      saveText(`promethee-${run.module}-${run.startedAt.slice(0, 10)}.md`, await apiText(`/api/audits/${run.id}/report`), 'text/markdown')
    } catch (err) {
      toast('erreur', 'Export impossible', errorMessage(err))
    } finally {
      setExporting(false)
    }
  }

  return (
    <section className="carte carte-reflet resultat">
      <div className="carte-tete">
        <div>
          <h2>
            {title} · <span className="mono">{run.target}</span>
          </h2>
          <p className="t3 num">
            {dateTime(run.startedAt)} · {duration(run.durationMs)}
          </p>
        </div>
        <span className="espace" />
        <button type="button" className="btn btn-trait btn-s" onClick={() => void exportReport()} disabled={exporting}>
          {exporting ? <Spinner size={14} /> : <Download size={14} />} Rapport Markdown
        </button>
      </div>
      <div className="carte-corps pile">
        {run.status === 'error' ? <ErrorBlock message={run.error ?? 'Le module a échoué.'} /> : <p className="resultat-resume">{run.summary}</p>}
        {run.findings.length > 0 ? <SeverityBar counts={counts} /> : null}
        {sorted.length > 0 ? (
          <div className="constats">
            {sorted.map((f) => (
              <FindingCard key={f.id} finding={f} />
            ))}
          </div>
        ) : null}
        {run.checks.length > 0 ? <Checks checks={run.checks} /> : null}
      </div>
    </section>
  )
}

/** Périmètre autorisé : les seules cibles réseau que les audits et les tests de ports peuvent viser. */
export function ScopeCard() {
  const scope = useLoad<{ targets: ScopeTarget[] }>('/api/scope')
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<ScopeTarget | null>(null)

  const remove = async (target: ScopeTarget): Promise<void> => {
    try {
      await api('DELETE', `/api/scope/${target.id}`)
      toast('ok', 'Cible retirée', target.host)
      scope.reload()
    } catch (err) {
      toast('erreur', 'Retrait impossible', errorMessage(err))
    }
    setRemoving(null)
  }

  return (
    <section className="carte carte-reflet">
      <div className="carte-tete">
        <Target size={17} />
        <div>
          <h2>Périmètre autorisé</h2>
          <p className="t3">Les audits réseau refusent toute cible qui n’est pas déclarée ici.</p>
        </div>
        <span className="espace" />
        <button type="button" className="btn btn-or btn-s" onClick={() => setAdding(true)}>
          <Plus size={14} /> Déclarer une cible
        </button>
      </div>
      <div className="carte-corps pile">
        {scope.error ? <ErrorBlock message={scope.error} onRetry={scope.reload} /> : null}
        <ul className="perimetre">
          <li>
            <span className="mono">localhost · 127.0.0.1</span>
            <span className="t3">cette machine, toujours autorisée</span>
          </li>
          {(scope.data?.targets ?? []).map((t) => (
            <li key={t.id}>
              <span className="mono">
                {t.includeSubdomains ? '*.' : ''}
                {t.host}
              </span>
              <span className="t3">
                {t.note ? `${t.note} · ` : ''}attestée {ago(t.attestedAt)}
              </span>
              <span className="espace" />
              <button type="button" className="btn btn-nu btn-s btn-carre" onClick={() => setRemoving(t)} aria-label={`Retirer ${t.host} du périmètre`}>
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
        {scope.data && scope.data.targets.length === 0 ? <p className="t3">Aucune cible extérieure déclarée : seuls les audits de cette machine sont possibles.</p> : null}
      </div>
      {adding ? (
        <AddTarget
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false)
            scope.reload()
          }}
        />
      ) : null}
      {removing ? (
        <Modal
          title="Retirer cette cible ?"
          subtitle={<span className="mono">{removing.host}</span>}
          onClose={() => setRemoving(null)}
          width={480}
          footer={
            <>
              <button type="button" className="btn btn-trait" onClick={() => setRemoving(null)}>
                Annuler
              </button>
              <button type="button" className="btn btn-danger" onClick={() => void remove(removing)}>
                Retirer du périmètre
              </button>
            </>
          }
        >
          <p className="t2">Les audits et les tests de ports vers cette cible seront refusés. L’historique de ses audits est conservé.</p>
        </Modal>
      ) : null}
    </section>
  )
}

function AddTarget({ onClose, onAdded }: { onClose(): void; onAdded(): void }) {
  const toast = useToast()
  const [host, setHost] = useState('')
  const [note, setNote] = useState('')
  const [sub, setSub] = useState(false)
  const [attest, setAttest] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!attest) return
    setSaving(true)
    setError(null)
    try {
      const target = await api<ScopeTarget>('POST', '/api/scope', { host: host.trim().replace(/^https?:\/\//i, '').replace(/[/:].*$/, ''), note, includeSubdomains: sub, attest: true })
      toast('ok', 'Cible ajoutée au périmètre', target.host)
      onAdded()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title="Déclarer une cible"
      subtitle="Un nom d’hôte ou une adresse IP que tu as le droit de tester."
      onClose={onClose}
      width={540}
      footer={
        <>
          <button type="button" className="btn btn-trait" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" form="form-cible" className="btn btn-feu" disabled={!attest || !host.trim() || saving}>
            {saving ? <Spinner /> : null} Ajouter au périmètre
          </button>
        </>
      }
    >
      <form id="form-cible" className="pile" onSubmit={(e) => void submit(e)}>
        <label className="champ">
          <span>Nom d’hôte ou adresse IP</span>
          <input className="saisie mono" value={host} onChange={(e) => setHost(e.target.value)} placeholder="exemple.fr" data-autofocus="" autoComplete="off" spellCheck={false} aria-invalid={error ? true : undefined} />
          <small>Une cible à la fois : ni plage d’adresses, ni masque.</small>
        </label>
        <label className="champ">
          <span>Note (facultatif)</span>
          <input className="saisie" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Mon site personnel, labo du cours, autorisation du 12/11…" maxLength={200} />
        </label>
        <label className="coche">
          <input type="checkbox" checked={sub} onChange={(e) => setSub(e.target.checked)} />
          <span>Inclure aussi ses sous-domaines</span>
        </label>
        <Callout tone="alerte">Accéder à un système sans autorisation est un délit (article 323-1 du Code pénal). Cette déclaration est écrite au journal.</Callout>
        <label className="coche">
          <input type="checkbox" checked={attest} onChange={(e) => setAttest(e.target.checked)} />
          <span>
            <b>J’atteste</b> que cette cible m’appartient, ou que j’ai une autorisation écrite de son propriétaire pour la tester.
          </span>
        </label>
        {error ? <ErrorBlock message={error} /> : null}
      </form>
    </Modal>
  )
}

export function NoRun() {
  return (
    <Empty title="Pas encore de résultat">
      Lance le module pour voir ici ses constats et le détail de chaque vérification.
    </Empty>
  )
}
