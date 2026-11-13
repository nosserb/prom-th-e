/** Rapports : les constats ouverts de tous les audits, puis l'historique complet. */
import { Download, FileText, History, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { SEVERITIES, type AuditRun, type AuditSummary, type ModuleInfo, type Severity } from '@shared/types.ts'
import { SeverityBar } from '@/components/charts.tsx'
import { PageHead } from '@/components/Text.tsx'
import { Dot, Empty, ErrorBlock, Modal, Skeleton } from '@/components/ui.tsx'
import { SEVERITY_LABEL, ago, dateTime, duration, fr, plural } from '@/lib/format.ts'
import { href } from '@/lib/router.ts'
import { api, apiText, errorMessage, saveText } from '@/services/api.ts'
import { useLoad, useStatus, useToast } from '@/services/stores.tsx'
import { actionable, countBySeverity } from './auditUtils.ts'
import { FindingCard, RunResult } from './auditViews.tsx'

type Filter = Severity | 'all'

export default function ReportsPage() {
  const findings = useLoad<{ runs: AuditRun[] }>('/api/audits/findings')
  const history = useLoad<{ runs: AuditSummary[] }>('/api/audits/history')
  const modules = useLoad<{ modules: ModuleInfo[] }>('/api/audits/modules')
  const { refresh } = useStatus()
  const toast = useToast()
  const [filter, setFilter] = useState<Filter>('all')
  const [viewing, setViewing] = useState<AuditRun | null>(null)
  const [removing, setRemoving] = useState<AuditSummary | null>(null)

  const titleOf = (id: string): string => modules.data?.modules.find((m) => m.id === id)?.title ?? id
  const all = useMemo(() => (findings.data?.runs ?? []).flatMap((run) => run.findings.map((finding) => ({ finding, run }))), [findings.data])
  const counts = useMemo(() => countBySeverity(all.map((x) => x.finding)), [all])
  const shown = useMemo(() => SEVERITIES.flatMap((s) => all.filter((x) => x.finding.severity === s && (filter === 'all' || filter === s))), [all, filter])

  const view = async (id: string): Promise<void> => {
    try {
      setViewing(await api<AuditRun>('GET', `/api/audits/${id}`))
    } catch (err) {
      toast('erreur', 'Audit illisible', errorMessage(err))
    }
  }
  const download = async (r: AuditSummary): Promise<void> => {
    try {
      saveText(`promethee-${r.module}-${r.startedAt.slice(0, 10)}.md`, await apiText(`/api/audits/${r.id}/report`), 'text/markdown')
    } catch (err) {
      toast('erreur', 'Export impossible', errorMessage(err))
    }
  }
  const remove = async (r: AuditSummary): Promise<void> => {
    try {
      await api('DELETE', `/api/audits/${r.id}`)
      toast('ok', 'Audit supprimé')
      findings.reload()
      history.reload()
      refresh()
    } catch (err) {
      toast('erreur', 'Suppression impossible', errorMessage(err))
    }
    setRemoving(null)
  }

  return (
    <div className="page">
      <PageHead kicker="Auditer" title="Rapports de vulnérabilités">
        {fr('Les constats ci-dessous viennent du dernier passage réussi de chaque module sur chaque cible : c’est l’état connu aujourd’hui.')}
      </PageHead>

      <section className="carte carte-reflet">
        <div className="carte-tete">
          <FileText size={17} />
          <h2>Constats ouverts</h2>
          <span className="espace" />
          <span className="t3 num">{plural(actionable(counts), 'point à corriger', 'points à corriger')}</span>
        </div>
        <div className="carte-corps pile">
          {findings.error ? <ErrorBlock message={findings.error} onRetry={findings.reload} /> : null}
          {findings.loading && !findings.data ? (
            <Skeleton height={80} />
          ) : all.length === 0 ? (
            <Empty title="Aucun constat" action={<a className="btn btn-or btn-s" href={href({ page: 'audits' })}>Choisir un module</a>}>
              {(history.data?.runs.length ?? 0) === 0 ? 'Aucun audit n’a encore été lancé.' : 'Les derniers audits n’ont rien relevé.'}
            </Empty>
          ) : (
            <>
              <SeverityBar counts={counts} />
              <div className="segments" role="group" aria-label="Filtrer par gravité">
                <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
                  Tous ({all.length})
                </button>
                {SEVERITIES.filter((s) => counts[s] > 0).map((s) => (
                  <button key={s} type="button" aria-pressed={filter === s} onClick={() => setFilter(s)}>
                    {SEVERITY_LABEL[s]} ({counts[s]})
                  </button>
                ))}
              </div>
              <div className="constats">
                {shown.map(({ finding, run }) => (
                  <FindingCard key={`${run.id}-${finding.id}`} finding={finding} context={`${titleOf(run.module)} · ${run.target} · ${ago(run.startedAt)}`} />
                ))}
              </div>
            </>
          )}
        </div>
      </section>

      <section className="carte carte-reflet">
        <div className="carte-tete">
          <History size={17} />
          <h2>Historique des audits</h2>
          <span className="espace" />
          <span className="t3 num">{plural(history.data?.runs.length ?? 0, 'audit', 'audits')}</span>
        </div>
        {history.error ? <div className="carte-corps"><ErrorBlock message={history.error} onRetry={history.reload} /></div> : null}
        {history.data && history.data.runs.length === 0 ? (
          <Empty title="Historique vide">Chaque audit lancé est conservé ici avec ses résultats, et peut être exporté en Markdown.</Empty>
        ) : (
          <div className="tableau-zone">
            <table className="tableau">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Module</th>
                  <th>Cible</th>
                  <th>Résultat</th>
                  <th>Durée</th>
                  <th className="droite">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(history.data?.runs ?? []).map((r) => {
                  const issues = actionable(r.counts)
                  return (
                    <tr key={r.id}>
                      <td className="num" style={{ whiteSpace: 'nowrap' }} title={dateTime(r.startedAt)}>
                        {ago(r.startedAt)}
                      </td>
                      <td>
                        <a href={href({ page: 'audit', module: r.module })}>{titleOf(r.module)}</a>
                      </td>
                      <td className="mono">{r.target}</td>
                      <td>
                        <span className="rangee" style={{ gap: 8, flexWrap: 'nowrap' }}>
                          <Dot state={r.status === 'error' ? 'ko' : issues > 0 ? 'attente' : 'ok'} />
                          {r.status === 'error' ? 'échec' : issues === 0 ? 'rien à corriger' : plural(issues, 'point', 'points')}
                        </span>
                      </td>
                      <td className="t3 num">{duration(r.durationMs)}</td>
                      <td className="droite">
                        <span className="rangee" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap', gap: 4 }}>
                          <button type="button" className="btn btn-nu btn-s" onClick={() => void view(r.id)}>
                            Voir
                          </button>
                          <button type="button" className="btn btn-nu btn-s btn-carre" onClick={() => void download(r)} aria-label="Télécharger le rapport Markdown">
                            <Download size={14} />
                          </button>
                          <button type="button" className="btn btn-nu btn-s btn-carre" onClick={() => setRemoving(r)} aria-label="Supprimer cet audit">
                            <Trash2 size={14} />
                          </button>
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {viewing ? (
        <Modal title={titleOf(viewing.module)} subtitle={`${viewing.target} · ${dateTime(viewing.startedAt)}`} onClose={() => setViewing(null)} width={900} footer={<button type="button" className="btn btn-trait" onClick={() => setViewing(null)}>Fermer</button>}>
          <RunResult run={viewing} title={titleOf(viewing.module)} />
        </Modal>
      ) : null}
      {removing ? (
        <Modal
          title="Supprimer cet audit ?"
          subtitle={`${titleOf(removing.module)} · ${removing.target} · ${dateTime(removing.startedAt)}`}
          onClose={() => setRemoving(null)}
          width={480}
          footer={
            <>
              <button type="button" className="btn btn-trait" onClick={() => setRemoving(null)}>
                Annuler
              </button>
              <button type="button" className="btn btn-danger" onClick={() => void remove(removing)}>
                Supprimer définitivement
              </button>
            </>
          }
        >
          <p className="t2">Ses résultats seront effacés du disque. La trace de son lancement reste dans le journal.</p>
        </Modal>
      ) : null}
    </div>
  )
}
