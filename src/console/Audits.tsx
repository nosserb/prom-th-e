/**
 * Audits (P5) : le périmètre autorisé, puis les huit modules en liste, de α à θ (ARB 3.4 et T36, UX 4.4, RESP 5.3).
 * Chaque ligne est un lien entier : son nom est le titre du module, l'ordinal, la cible, l'objectif et le dernier passage sont
 * sa description (UX A10). 64 px sur une ligne à partir de 44 rem de page, deux lignes de 28 à 44 rem, trois en dessous.
 */
import { ArrowRight } from 'lucide-react'
import { useId } from 'react'
import type { ModuleInfo } from '@shared/types.ts'
import { ButtonLink } from '@/components/Button.tsx'
import { ErrorBlock, Loading } from '@/components/Message.tsx'
import { Band } from '@/components/Register.tsx'
import { Ordinal, PageHead } from '@/components/Text.tsx'
import { ago, fr } from '@/lib/format.ts'
import { href } from '@/lib/router.ts'
import { useLoad, useStatus } from '@/services/stores.tsx'
import { actionable, bilan, nomDuModule, TYPE_DE_CIBLE } from './auditUtils.ts'
import { Perimetre, ResultatCourt } from './auditViews.tsx'
import '@/styles/console/audits.css'

export default function AuditsPage() {
  const modules = useLoad<{ modules: ModuleInfo[] }>('/api/audits/modules')
  const { status } = useStatus()
  const perimetre = useId()
  const liste = useId()
  const derniers = status?.audits ?? []
  const lances = derniers.filter((a) => a.last).length
  const aCorriger = derniers.reduce((n, a) => n + (a.last && a.last.status === 'done' ? actionable(a.last.counts) : 0), 0)
  const total = modules.data?.modules.length ?? 8

  return (
    <div className="vue">
      <div className="vue-contenu audits-page">
        <PageHead
          title="Audits de sécurité"
          actions={
            <ButtonLink size="s" href={href({ page: 'reports' })} iconEnd={<ArrowRight aria-hidden="true" />}>
              Rapports et historique
            </ButtonLink>
          }
        >
          {status ? bilan(lances, total, aCorriger, 'modules') : fr('Chaque module vise cette machine ou une cible de ton périmètre autorisé.')}
        </PageHead>

        <Perimetre titreId={perimetre} />

        <Band
          labelledBy={liste}
          head={
            <h2 id={liste} className="t-titre-3">
              Modules
            </h2>
          }
        >
          {modules.error ? <ErrorBlock message={modules.error} onRetry={modules.reload} /> : null}
          {modules.loading && !modules.data ? <Loading label="Chargement des modules" /> : null}
          <ol className="audits-liste">
            {(modules.data?.modules ?? []).map((m) => {
              const last = derniers.find((a) => a.module === m.id)?.last ?? null
              const id = `module-${m.id}`
              return (
                <li key={m.id}>
                  <a className="audits-module" href={href({ page: 'audit', module: m.id })} aria-labelledby={`${id}-titre`} aria-describedby={`${id}-ordinal ${id}-type ${id}-etat ${id}-objectif`}>
                    <span id={`${id}-ordinal`} className="audits-module-ordinal">
                      <Ordinal letter={m.letter} name={nomDuModule(m.letter)} />
                    </span>
                    <span id={`${id}-titre`} className="audits-module-titre">
                      {m.title}
                    </span>
                    <span id={`${id}-type`} className="audits-module-type">
                      {TYPE_DE_CIBLE[m.input]}
                    </span>
                    <span id={`${id}-objectif`} className="audits-module-objectif">
                      {fr(m.objective)}
                    </span>
                    <span id={`${id}-etat`} className="audits-module-etat">
                      {last ? (
                        <>
                          <ResultatCourt run={last} />
                          <span className="audits-module-date">{ago(last.startedAt)}</span>
                        </>
                      ) : (
                        <span className="audits-module-jamais">Jamais lancé</span>
                      )}
                    </span>
                    <ArrowRight className="audits-module-fleche" aria-hidden="true" />
                  </a>
                </li>
              )
            })}
          </ol>
        </Band>
      </div>
    </div>
  )
}
