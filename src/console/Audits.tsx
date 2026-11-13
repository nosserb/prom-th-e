/** Audits : le périmètre autorisé, puis les huit modules. */
import { ArrowRight } from 'lucide-react'
import type { ModuleInfo } from '@shared/types.ts'
import { PageHead } from '@/components/Text.tsx'
import { Dot, ErrorBlock, Skeleton, glow } from '@/components/ui.tsx'
import { ago, fr, plural } from '@/lib/format.ts'
import { href } from '@/lib/router.ts'
import { useLoad, useStatus } from '@/services/stores.tsx'
import { actionable } from './auditUtils.ts'
import { ScopeCard } from './auditViews.tsx'

const INPUT_LABEL = { target: 'cible réseau', url: 'site web', path: 'fichier local', none: 'cette machine' } as const

export default function AuditsPage() {
  const modules = useLoad<{ modules: ModuleInfo[] }>('/api/audits/modules')
  const { status } = useStatus()

  return (
    <div className="page">
      <PageHead kicker="Auditer" title="Audits de sécurité" actions={<a className="btn btn-trait btn-s" href={href({ page: 'reports' })}>Rapports et historique <ArrowRight size={15} /></a>}>
        {fr('Huit modules, chacun avec un objectif, un périmètre et des résultats expliqués. Les tests ne visent que tes systèmes, ou ceux pour lesquels tu as une autorisation.')}
      </PageHead>

      <ScopeCard />

      {modules.error ? <ErrorBlock message={modules.error} onRetry={modules.reload} /> : null}
      <div className="modules">
        {modules.loading && !modules.data
          ? [0, 1, 2, 3].map((i) => (
              <div key={i} className="carte carte-pad pile">
                <Skeleton height={22} width="55%" />
                <Skeleton height={54} />
              </div>
            ))
          : (modules.data?.modules ?? []).map((m, i) => {
              const last = status?.audits.find((a) => a.module === m.id)?.last ?? null
              const issues = last ? actionable(last.counts) : 0
              return (
                <a key={m.id} className="carte carte-reflet carte-survol lueur module monte" style={{ '--i': i } as React.CSSProperties} href={href({ page: 'audit', module: m.id })} onPointerMove={glow}>
                  <span className="module-lettre" aria-hidden="true">
                    {m.letter}
                  </span>
                  <span className="badge">{INPUT_LABEL[m.input]}</span>
                  <h2>{m.title}</h2>
                  <p className="t2">{m.objective}</p>
                  <span className="module-etat">
                    <Dot state={!last ? 'neutre' : last.status === 'error' ? 'ko' : issues > 0 ? 'attente' : 'ok'} />
                    {!last ? 'Jamais lancé' : last.status === 'error' ? `Échec ${ago(last.startedAt)}` : `${issues === 0 ? 'Rien à corriger' : plural(issues, 'point à corriger', 'points à corriger')} · ${ago(last.startedAt)}`}
                    <span className="espace" />
                    <ArrowRight size={16} />
                  </span>
                </a>
              )
            })}
      </div>
    </div>
  )
}
