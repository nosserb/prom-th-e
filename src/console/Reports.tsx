/**
 * Rapports (P5) : les constats ouverts de tous les audits, la couverture des huit modules, puis l'historique complet
 * (ARB 3.4, UX 4.6, RESP 5.3 ligne 6 et 5.4). Constats et couverture côte à côte (3/2) à partir de 44 rem de page. En
 * dessous, la couverture suit les constats, repliée en une ligne en étroit. Les constats viennent d'abord dans le DOM : au
 * clavier, le filtre des constats précède les huit liens de la couverture (C-libelles-P5 §4).
 */
import { ArrowRight } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import type { AuditRun, AuditSummary, ModuleInfo, Severity } from '@shared/types.ts'
import { SeverityBar } from '@/components/charts.tsx'
import { Empty, ErrorBlock, Loading } from '@/components/Message.tsx'
import { Modal } from '@/components/Overlay.tsx'
import { Band } from '@/components/Register.tsx'
import { Segmented } from '@/components/Tabs.tsx'
import { Ordinal, PageHead, Repli } from '@/components/Text.tsx'
import { ago, dateTime, fr, plural, SEVERITY_LABEL } from '@/lib/format.ts'
import { href } from '@/lib/router.ts'
import { api, errorMessage } from '@/services/api.ts'
import { useLoad, useStatus, useToast } from '@/services/stores.tsx'
import { actionable, apresSuppression, bilan, cibleEnPhrase, countBySeverity, nomDuModule, parGravite } from './auditUtils.ts'
import { Cible, Constat, Historique, ResultatCourt, ResultatDAudit, SupprimerUnPassage } from './auditViews.tsx'
import '@/styles/console/rapports.css'

type Filtre = Severity | 'tous'

export default function ReportsPage() {
  const findings = useLoad<{ runs: AuditRun[] }>('/api/audits/findings')
  const history = useLoad<{ runs: AuditSummary[] }>('/api/audits/history')
  const modules = useLoad<{ modules: ModuleInfo[] }>('/api/audits/modules')
  const { status, refresh } = useStatus()
  const toast = useToast()
  const [filtre, setFiltre] = useState<Filtre>('tous')
  const [vu, setVu] = useState<AuditRun | null>(null)
  const [suppression, setSuppression] = useState<AuditSummary | null>(null)
  const ids = { constats: useId(), couverture: useId(), historique: useId() }

  const titreDe = (id: string): string => modules.data?.modules.find((m) => m.id === id)?.title ?? id
  const tous = useMemo(() => (findings.data?.runs ?? []).flatMap((run) => run.findings.map((finding) => ({ finding, run }))), [findings.data])
  const counts = useMemo(() => countBySeverity(tous.map((x) => x.finding)), [tous])
  const montres = useMemo(() => parGravite(tous, (x) => x.finding.severity).filter((x) => filtre === 'tous' || x.finding.severity === filtre), [tous, filtre])
  const derniers = status?.audits ?? []
  const lances = derniers.filter((a) => a.last).length
  const total = modules.data?.modules.length ?? derniers.length
  const aCorriger = actionable(counts)
  const passages = history.data?.runs ?? []

  const voir = async (id: string): Promise<void> => {
    try {
      setVu(await api<AuditRun>('GET', `/api/audits/${id}`))
    } catch (err) {
      toast('erreur', 'Passage illisible', errorMessage(err))
    }
  }

  const options = [
    { value: 'tous', label: 'Tous', count: tous.length },
    ...(['critical', 'high', 'medium', 'low', 'info'] as const).filter((s) => counts[s] > 0).map((s) => ({ value: s, label: SEVERITY_LABEL[s], count: counts[s] })),
  ]

  return (
    <div className="vue">
      <div className="vue-contenu rapports-page">
        <PageHead title="Rapports de vulnérabilités">
          {status ? bilan(lances, total, aCorriger, 'points') : null}
        </PageHead>

        <div className="rapports-grille">
          <Band
            labelledBy={ids.constats}
            className="rapports-constats"
            head={
              <div className="audits-bande-titre">
                <h2 id={ids.constats} className="t-titre-3">
                  Constats ouverts
                </h2>
                <p className="phrase-note">{fr('Ils viennent du dernier passage réussi de chaque module sur chaque cible.')}</p>
              </div>
            }
          >
            {findings.error ? <ErrorBlock message={findings.error} onRetry={findings.reload} /> : null}
            {findings.loading && !findings.data ? (
              <Loading label="Chargement des constats" />
            ) : tous.length === 0 && findings.data ? (
              <Empty
                action={{
                  label: 'Choisir un module',
                  href: href({ page: 'audits' }),
                  icon: <ArrowRight aria-hidden="true" />,
                }}
              >
                {passages.length === 0
                  ? 'Aucun audit n’a encore été lancé.'
                  : `Aucun constat sur ${plural(lances, 'module lancé', 'modules lancés')} sur ${total}.`}
              </Empty>
            ) : tous.length > 0 ? (
              <>
                <SeverityBar counts={counts} />
                <Segmented label="Filtrer par gravité" value={filtre} onChange={(v) => setFiltre(v as Filtre)} options={options} collapse />
                <div className="audit-constats">
                  {montres.map(({ finding, run }) => (
                    <Constat
                      key={`${run.id}-${finding.id}`}
                      finding={finding}
                      context={
                        <>
                          {titreDe(run.module)} sur <Cible target={run.target} enPhrase />, {ago(run.startedAt)}
                        </>
                      }
                    />
                  ))}
                </div>
              </>
            ) : null}
          </Band>

          <Band
            labelledBy={ids.couverture}
            className="rapports-couverture"
            head={
              <h2 id={ids.couverture} className="t-titre-3">
                Couverture <span className="audit-compte">{`${lances} sur ${total}`}</span>
              </h2>
            }
          >
            <Repli shown={0} label="modules" as="ol" className="rapports-modules">
              {(modules.data?.modules ?? []).map((m) => {
                const last = derniers.find((a) => a.module === m.id)?.last ?? null
                return (
                  // La grille est sur un bloc intérieur : le Repli cache l'élément de liste lui-même (data-replie), et une grille posée
                  // sur lui, dans la couche des pages, l'emporterait sur ce « display: none ».
                  <li key={m.id}>
                    <div className="rapports-module">
                      <span className="rapports-module-ordinal">
                        <Ordinal letter={m.letter} name={nomDuModule(m.letter)} />
                      </span>
                      <a className="rapports-module-lien" href={href({ page: 'audit', module: m.id })}>
                        {m.title}
                      </a>
                      <span className="rapports-module-etat">{last ? <ResultatCourt run={last} /> : <span className="audit-second">Jamais lancé</span>}</span>
                      {last ? <span className="audit-second rapports-module-date">{ago(last.startedAt)}</span> : null}
                    </div>
                  </li>
                )
              })}
            </Repli>
          </Band>
        </div>

        <Band
          labelledBy={ids.historique}
          className="rapports-historique"
          head={
            <h2 id={ids.historique} className="t-titre-3">
              Historique des audits <span className="audit-compte">{plural(passages.length, 'passage', 'passages')}</span>
            </h2>
          }
        >
          {history.error ? <ErrorBlock message={history.error} onRetry={history.reload} /> : null}
          {history.data && passages.length === 0 ? (
            <Empty>Chaque passage reste ici avec ses résultats jusqu’à ce que tu le supprimes. Il s’exporte en Markdown.</Empty>
          ) : passages.length > 0 ? (
            <Historique caption="Historique des audits" runs={passages} titreDuModule={titreDe} onVoir={(r) => void voir(r.id)} onSupprimer={setSuppression} />
          ) : null}
        </Band>

        {vu ? (
          <Modal title={`${titreDe(vu.module)} sur ${cibleEnPhrase(vu.target)}`} litteraux={[cibleEnPhrase(vu.target)]} subtitle={dateTime(vu.startedAt)} size="xl" onClose={() => setVu(null)}>
            <ResultatDAudit run={vu} />
          </Modal>
        ) : null}
        {suppression ? (
          <SupprimerUnPassage
            run={suppression}
            titre={titreDe(suppression.module)}
            apres={apresSuppression(suppression, passages)}
            onClose={() => setSuppression(null)}
            onSupprime={(id) => {
              setSuppression(null)
              if (vu?.id === id) setVu(null)
              findings.reload()
              history.reload()
              refresh()
            }}
          />
        ) : null}
      </div>
    </div>
  )
}
