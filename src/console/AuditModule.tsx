/** Page d'un module d'audit : ce qu'il fait, son formulaire, son exécution et ses résultats. */
import { ArrowLeft, Crosshair, Eye, ListChecks, Play, Trash2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import type { AuditEvent, AuditRun, AuditSummary, ModuleId, ModuleInfo, ScopeTarget } from '@shared/types.ts'
import { PageHead } from '@/components/Text.tsx'
import { Callout, Dot, Empty, ErrorBlock, Loading, Modal, Ps, Skeleton, useArmement } from '@/components/ui.tsx'
import { ago, dateTime, duration, fr, plural } from '@/lib/format.ts'
import { href } from '@/lib/router.ts'
import { api, apiStream, errorMessage } from '@/services/api.ts'
import { useConnection, useLoad, useStatus, useToast } from '@/services/stores.tsx'
import { actionable } from './auditUtils.ts'
import { RunResult } from './auditViews.tsx'

interface Progress {
  label: string
  done: number
  total: number
}

/** « Lancer » du dialogue de confirmation, armé : une touche maintenue sur le bouton du formulaire ne lance pas l'audit. */
function LaunchButton({ onLaunch }: { onLaunch(): void }) {
  const armement = useArmement(onLaunch)
  return (
    <button type="button" className="btn btn-feu" data-autofocus="" {...armement}>
      <Play size={16} /> Lancer
    </button>
  )
}

export default function AuditModulePage({ module }: { module: ModuleId }) {
  const modules = useLoad<{ modules: ModuleInfo[] }>('/api/audits/modules')
  const history = useLoad<{ runs: AuditSummary[] }>(`/api/audits/history?module=${module}`)
  const scope = useLoad<{ targets: ScopeTarget[] }>('/api/scope')
  const { refresh } = useStatus()
  const { report } = useConnection()
  const toast = useToast()
  const info = modules.data?.modules.find((m) => m.id === module)
  const [input, setInput] = useState<Record<string, string>>({})
  const [confirming, setConfirming] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [run, setRun] = useState<AuditRun | null>(null)
  const [error, setError] = useState<string | null>(null)

  // À l'ouverture, on montre le dernier passage enregistré.
  const lastId = history.data?.runs[0]?.id
  useEffect(() => {
    if (!lastId || run || progress) return
    api<AuditRun>('GET', `/api/audits/${lastId}`)
      .then(setRun)
      .catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastId])

  if (!info) {
    return (
      <div className="page">
        <PageHead kicker="Auditer" title="Module d’audit" />
        {modules.error ? <ErrorBlock message={modules.error} onRetry={modules.reload} /> : <div className="carte carte-pad pile"><Skeleton height={22} width="40%" /><Skeleton height={90} /></div>}
      </div>
    )
  }

  const missing = info.fields.filter((f) => f.required && !(input[f.key] ?? '').trim())
  const targetLabel = info.input === 'none' ? 'cette machine' : (input[info.fields[0]?.key ?? ''] ?? '').trim()

  const launch = async (): Promise<void> => {
    setConfirming(false)
    setError(null)
    setRun(null)
    setProgress({ label: 'Démarrage', done: 0, total: 1 })
    try {
      await apiStream<AuditEvent>('/api/audits/run', { module, input, confirm: true }, (event) => {
        if (event.type === 'progress') setProgress({ label: event.label, done: event.done, total: event.total })
        else if (event.type === 'result') setRun(event.run)
        else setError(event.message)
      })
    } catch (err) {
      report(err)
      setError(errorMessage(err))
    } finally {
      setProgress(null)
      history.reload()
      refresh()
    }
  }

  const open = async (id: string): Promise<void> => {
    try {
      setRun(await api<AuditRun>('GET', `/api/audits/${id}`))
      setError(null)
    } catch (err) {
      toast('erreur', 'Audit illisible', errorMessage(err))
    }
  }

  const remove = async (id: string): Promise<void> => {
    try {
      await api('DELETE', `/api/audits/${id}`)
      if (run?.id === id) setRun(null)
      history.reload()
      refresh()
    } catch (err) {
      toast('erreur', 'Suppression impossible', errorMessage(err))
    }
  }

  const onSubmit = (e: FormEvent): void => {
    e.preventDefault()
    if (missing.length === 0 && !progress) setConfirming(true)
  }

  const hosts = scope.data?.targets ?? []

  return (
    <div className="page">
      <PageHead
        kicker={`Module ${info.letter}`}
        title={info.title}
        actions={
          <a className="btn btn-trait btn-s" href={href({ page: 'audits' })}>
            <ArrowLeft size={15} /> Tous les modules
          </a>
        }
      >
        {fr(info.objective)}
      </PageHead>

      <div className="grille-1-1 module-page">
        <section className="carte carte-reflet">
          <div className="carte-corps pile explications">
            <div>
              <h3>
                <Crosshair size={15} /> Objectif
              </h3>
              <p className="t2">{fr(info.objective)}</p>
            </div>
            <div>
              <h3>
                <Eye size={15} /> Périmètre du test
              </h3>
              <p className="t2">{fr(info.perimeter)}</p>
            </div>
            <div>
              <h3>
                <ListChecks size={15} /> Résultats
              </h3>
              <p className="t2">{fr(info.results)}</p>
            </div>
            {info.commands ? (
              <details>
                <summary>Voir les {info.commands.length} commandes exécutées</summary>
                <div className="pile" style={{ marginTop: 10 }}>
                  {info.commands.map((c) => (
                    <Ps key={c} code={c} block />
                  ))}
                </div>
              </details>
            ) : null}
          </div>
        </section>

        <section className="carte carte-reflet">
          <div className="carte-tete">
            <Play size={16} />
            <h2>Lancer le module</h2>
          </div>
          <form className="carte-corps pile" onSubmit={onSubmit}>
            {info.fields.map((f) => (
              <label key={f.key} className="champ">
                <span>
                  {f.label}
                  {f.required ? '' : ' (facultatif)'}
                </span>
                <input
                  className="saisie mono"
                  value={input[f.key] ?? ''}
                  onChange={(e) => setInput((v) => ({ ...v, [f.key]: e.target.value }))}
                  placeholder={f.placeholder}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={progress !== null}
                  {...(f.key === 'target' || f.key === 'url' ? { list: 'cibles-autorisees' } : {})}
                />
                <small>{fr(f.help)}</small>
              </label>
            ))}
            {info.input === 'target' || info.input === 'url' ? (
              <>
                <datalist id="cibles-autorisees">
                  <option value={info.input === 'url' ? 'http://127.0.0.1' : '127.0.0.1'} />
                  {hosts.map((t) => (
                    <option key={t.id} value={info.input === 'url' ? `https://${t.host}` : t.host} />
                  ))}
                </datalist>
                {hosts.length === 0 ? (
                  <Callout>
                    Aucune cible extérieure dans ton périmètre : seul <span className="mono">127.0.0.1</span> est accepté. <a href={href({ page: 'audits' })}>Déclarer une cible</a>
                  </Callout>
                ) : null}
              </>
            ) : null}
            {info.input === 'none' ? <Callout>Ce module ne demande rien : il lit la configuration de cette machine. Certaines vérifications exigent des droits administrateur et seront marquées « non vérifié » sans eux.</Callout> : null}
            {progress ? (
              <div className="pile" role="status">
                <div className="rangee">
                  <Loading label={progress.label} />
                  <span className="espace" />
                  <span className="t3 num">
                    {progress.done} / {progress.total}
                  </span>
                </div>
                <div className="barre">
                  <i style={{ width: `${progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0}%` }} />
                </div>
              </div>
            ) : (
              <button type="submit" className="btn btn-feu" disabled={missing.length > 0}>
                <Play size={16} /> Lancer {info.title.toLowerCase()}
              </button>
            )}
            {error ? <ErrorBlock message={error} /> : null}
          </form>
        </section>
      </div>

      {run ? <RunResult run={run} title={info.title} /> : !progress && !history.loading && (history.data?.runs.length ?? 0) === 0 ? <div className="carte"><Empty title="Pas encore de résultat">Lance le module pour voir ici ses constats et le détail de chaque vérification.</Empty></div> : null}

      {history.data && history.data.runs.length > 0 ? (
        <section className="carte carte-reflet">
          <div className="carte-tete">
            <h2>Historique de ce module</h2>
            <span className="espace" />
            <span className="t3">{plural(history.data.runs.length, 'passage', 'passages')}</span>
          </div>
          <div className="tableau-zone">
            <table className="tableau">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Cible</th>
                  <th>Résultat</th>
                  <th>Durée</th>
                  <th className="droite">Actions</th>
                </tr>
              </thead>
              <tbody>
                {history.data.runs.map((r) => {
                  const issues = actionable(r.counts)
                  return (
                    <tr key={r.id} className={r.id === run?.id ? 'ligne-active' : undefined}>
                      <td className="num" style={{ whiteSpace: 'nowrap' }} title={dateTime(r.startedAt)}>
                        {ago(r.startedAt)}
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
                          <button type="button" className="btn btn-nu btn-s" onClick={() => void open(r.id)}>
                            Voir
                          </button>
                          <button type="button" className="btn btn-nu btn-s btn-carre" onClick={() => void remove(r.id)} aria-label={`Supprimer l’audit du ${dateTime(r.startedAt)}`}>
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
        </section>
      ) : null}

      {confirming ? (
        <Modal
          title={`Lancer « ${info.title} » ?`}
          subtitle={
            <>
              Cible : <span className="mono">{targetLabel}</span>
            </>
          }
          onClose={() => setConfirming(false)}
          width={560}
          footer={
            <>
              <button type="button" className="btn btn-trait" onClick={() => setConfirming(false)}>
                Annuler
              </button>
              <LaunchButton onLaunch={() => void launch()} />
            </>
          }
        >
          <p className="t2">{fr(info.perimeter)}</p>
          {info.input === 'target' || info.input === 'url' ? <Callout tone="alerte">Ce test envoie du trafic vers la cible. Il sera refusé si elle n’est pas dans ton périmètre autorisé.</Callout> : <Callout>Lecture seule : rien n’est modifié sur ta machine.</Callout>}
        </Modal>
      ) : null}
    </div>
  )
}
