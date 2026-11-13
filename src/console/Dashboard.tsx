/** Tableau de bord : l'état réel de la machine, du modèle, du moteur et des audits. */
import { Activity, ArrowRight, Brain, CircleAlert, Cpu, Gauge, Plug, Radar, ScrollText, ShieldCheck, SquareTerminal } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { SEVERITIES, type Alert, type JournalEntry, type PlatformStatus, type Severity } from '@shared/types.ts'
import { ActivityChart, SeverityBar, Sparkline } from '@/components/charts.tsx'
import { PageHead } from '@/components/Text.tsx'
import { Dot, Empty, ErrorBlock, SeverityBadge, Skeleton, glow } from '@/components/ui.tsx'
import { ago, bytes, fr, num, plural } from '@/lib/format.ts'
import { href } from '@/lib/router.ts'
import { useStatus } from '@/services/stores.tsx'

function System({ icon, title, state, headline, children, i }: { icon: ReactNode; title: string; state: 'ok' | 'ko' | 'actif'; headline: string; children: ReactNode; i: number }) {
  const titleId = useId()
  return (
    <section role="group" aria-labelledby={titleId} className="carte carte-reflet carte-survol lueur systeme monte" style={{ '--i': i } as React.CSSProperties} onPointerMove={glow}>
      <header>
        <span className="systeme-ico">{icon}</span>
        <h2 id={titleId}>{title}</h2>
        <span className="espace" />
        <Dot state={state} />
      </header>
      <p className="systeme-titre">{headline}</p>
      <dl>{children}</dl>
    </section>
  )
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
)

const OUTCOME: Record<JournalEntry['outcome'], { label: string; tone: string }> = {
  ok: { label: 'réussi', tone: 'badge-ok' },
  error: { label: 'échec', tone: 'badge-danger' },
  refused: { label: 'refusé', tone: 'badge-alerte' },
  cancelled: { label: 'annulé', tone: '' },
  info: { label: 'info', tone: '' },
}
const KIND: Record<JournalEntry['kind'], string> = { command: 'Commande', refusal: 'Refus', audit: 'Audit', ai: 'Cerveau', scope: 'Périmètre', settings: 'Réglages', security: 'Garde', system: 'Système' }

function Systems({ s, latency }: { s: PlatformStatus; latency: number | null }) {
  const model = s.models.installed.find((m) => m.name === s.models.selected)
  const loaded = s.models.loaded.find((m) => m.name === s.models.selected)
  return (
    <div className="grille-4">
      <System
        i={0}
        icon={<Brain size={18} />}
        title="Cerveau"
        state={s.ollama.available && model ? (loaded ? 'actif' : 'ok') : 'ko'}
        headline={!s.ollama.available ? 'Ollama injoignable' : model ? model.name : 'Aucun modèle installé'}
      >
        {s.ollama.available ? (
          <>
            <Fact label="Ollama">{s.ollama.version} · {s.ollama.latencyMs} ms</Fact>
            {model ? <Fact label="Modèle">{[model.parameterSize, model.quantization, model.family].filter(Boolean).join(' · ')}</Fact> : null}
            <Fact label="En mémoire">{loaded ? `${bytes(loaded.sizeVram)} sur le GPU` : 'non chargé'}</Fact>
            <Fact label="Installés">{plural(s.models.installed.length, 'modèle', 'modèles')}</Fact>
          </>
        ) : (
          <Fact label="Diagnostic">{s.ollama.error ?? 'pas de réponse'}</Fact>
        )}
      </System>
      <System
        i={1}
        icon={<Cpu size={18} />}
        title="Moteur d’exécution"
        state={!s.engine.available ? 'ko' : s.engine.running > 0 ? 'actif' : 'ok'}
        headline={!s.engine.available ? 'PowerShell indisponible' : s.engine.running > 0 ? plural(s.engine.running, 'commande en cours', 'commandes en cours') : 'Prêt'}
      >
        {s.engine.available ? (
          <>
            <Fact label="PowerShell">{s.engine.version}</Fact>
            <Fact label="Isolation">{s.engine.constrained ? 'langage contraint' : 'langage complet'}</Fact>
            <Fact label="Délai par commande">{s.engine.timeoutSec} s</Fact>
            <Fact label="Page de codes">{s.engine.codePage}</Fact>
          </>
        ) : (
          <Fact label="Diagnostic">{s.engine.error ?? 'pas de réponse'}</Fact>
        )}
      </System>
      <System i={2} icon={<ShieldCheck size={18} />} title="Politique" state="ok" headline={`${num(s.policy.read + s.policy.sensitive)} commandes autorisées`}>
        <Fact label="En lecture">{num(s.policy.read)}</Fact>
        <Fact label="Sensibles">{num(s.policy.sensitive)}</Fact>
        <Fact label="Destructrices verrouillées">{num(s.policy.destructive)}</Fact>
        <Fact label="Interdites">{num(s.policy.forbidden)}</Fact>
        <Fact label="Périmètre réseau">{s.policy.targets === 0 ? 'aucune cible' : plural(s.policy.targets, 'cible', 'cibles')}</Fact>
      </System>
      <System i={3} icon={<Plug size={18} />} title="Connexions" state={s.ollama.available && s.engine.available ? 'ok' : 'ko'} headline={`Écoute sur ${s.server.listen}`}>
        <Fact label="Interface ↔ serveur">
          <Dot state="ok" /> {latency === null ? 'mesure en cours' : `${latency} ms`}
        </Fact>
        <Fact label="Serveur ↔ Ollama">
          <Dot state={s.ollama.available ? 'ok' : 'ko'} /> {s.ollama.available ? `${s.ollama.latencyMs} ms` : 'coupée'}
        </Fact>
        <Fact label="Serveur ↔ PowerShell">
          <Dot state={s.engine.available ? 'ok' : 'ko'} /> {s.engine.available ? 'opérationnelle' : 'coupée'}
        </Fact>
        <Fact label="TUI prmt">
          <Dot state={s.tui.linked ? 'ok' : 'ko'} /> {!s.tui.linked ? 'non reliée (npm run lier)' : s.tui.lastAt ? `dernière action ${ago(s.tui.lastAt)}` : 'reliée, aucune action enregistrée'}
        </Fact>
        <Fact label="Depuis le réseau">inaccessible</Fact>
      </System>
    </div>
  )
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="tuile">
      <span>{label}</span>
      <b className="num">{value}</b>
      {hint ? <small>{hint}</small> : null}
    </div>
  )
}

function Alerts({ alerts }: { alerts: readonly Alert[] }) {
  if (alerts.length === 0) return <Empty title="Aucune alerte">Ni refus notable, ni constat critique ou élevé dans les derniers audits.</Empty>
  const source = { policy: 'Politique', audit: 'Audit', guard: 'Garde de l’API', system: 'Système' } as const
  return (
    <ul className="liste">
      {alerts.map((a) => (
        <li key={a.id}>
          <div className="rangee">
            <SeverityBadge severity={a.severity} />
            <span className="badge">{source[a.source]}</span>
            <span className="espace" />
            <span className="t3 num">{ago(a.at)}</span>
          </div>
          <b>{a.title}</b>
          <p className="t2">{a.detail}</p>
        </li>
      ))}
    </ul>
  )
}

export default function Dashboard() {
  const { status: s, error, latencyMs, updatedAt, refresh } = useStatus()

  if (!s) {
    return (
      <div className="page">
        <PageHead kicker="Piloter" title="Tableau de bord" />
        {error ? <ErrorBlock message={error} onRetry={refresh} /> : null}
        <div className="grille-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="carte carte-pad pile">
              <Skeleton height={18} width="50%" />
              <Skeleton height={26} width="80%" />
              <Skeleton height={64} />
            </div>
          ))}
        </div>
      </div>
    )
  }

  const totalFindings = SEVERITIES.reduce((n: number, k: Severity) => n + s.stats.findings[k], 0)
  const ran = s.stats.executed + s.stats.failed
  const lastSpeed = s.stats.speeds[s.stats.speeds.length - 1]

  return (
    <div className="page">
      <PageHead kicker="Piloter" title="Tableau de bord" actions={<span className="t3 num">{updatedAt ? `Actualisé ${ago(new Date(updatedAt).toISOString())}` : ''}</span>}>
        {fr('Tout ce qui s’affiche ici est mesuré sur cette machine : rien n’est simulé.')}
      </PageHead>

      <Systems s={s} latency={latencyMs} />

      <div className="grille-2-1">
        <section className="carte carte-reflet">
          <div className="carte-tete">
            <Activity size={17} />
            <h2>Commandes sur 14 jours</h2>
            <span className="espace" />
            <a className="btn btn-nu btn-s" href={href({ page: 'terminal' })}>
              <SquareTerminal size={15} /> Terminal
            </a>
          </div>
          <div className="carte-corps pile">
            <div className="tuiles">
              <Tile label="Exécutées" value={num(ran)} {...(s.stats.failed > 0 ? { hint: `dont ${plural(s.stats.failed, 'en échec', 'en échec')}` } : {})} />
              <Tile label="Refusées par la politique" value={num(s.stats.refused)} />
              <Tile label="Audits lancés" value={num(s.stats.audits)} />
            </div>
            {ran + s.stats.refused === 0 ? (
              <Empty title="Aucune commande pour l’instant" action={<a className="btn btn-or btn-s" href={href({ page: 'terminal' })}>Ouvrir le terminal</a>}>
                Le graphique se remplira avec tes commandes et celles que le modèle propose.
              </Empty>
            ) : (
              <ActivityChart days={s.stats.days} />
            )}
          </div>
        </section>

        <section className="carte carte-reflet">
          <div className="carte-tete">
            <Gauge size={17} />
            <h2>Vitesse du modèle</h2>
          </div>
          <div className="carte-corps pile">
            {lastSpeed === undefined ? (
              <Empty title="Pas encore de réponse" action={<a className="btn btn-or btn-s" href={href({ page: 'brain' })}>Poser une question</a>}>
                La vitesse s’affiche dès la première réponse du modèle.
              </Empty>
            ) : (
              <>
                <div className="vitesse">
                  <b className="num">{num(lastSpeed)}</b>
                  <span>tokens par seconde, dernière réponse</span>
                </div>
                {s.stats.speeds.length >= 3 ? <Sparkline values={s.stats.speeds} unit="tokens/s" /> : null}
                <p className="t3">{plural(s.stats.aiReplies, 'réponse enregistrée', 'réponses enregistrées')} au journal.</p>
              </>
            )}
          </div>
        </section>
      </div>

      <div className="grille-1-1">
        <section className="carte carte-reflet">
          <div className="carte-tete">
            <CircleAlert size={17} />
            <h2>Alertes de sécurité</h2>
            <span className="espace" />
            {s.alerts.length > 0 ? <span className="badge badge-alerte num">{s.alerts.length}</span> : null}
          </div>
          <div className="carte-corps">
            <Alerts alerts={s.alerts} />
          </div>
        </section>

        <section className="carte carte-reflet">
          <div className="carte-tete">
            <Radar size={17} />
            <h2>État des audits</h2>
            <span className="espace" />
            <a className="btn btn-nu btn-s" href={href({ page: 'audits' })}>
              Tous les modules <ArrowRight size={15} />
            </a>
          </div>
          <div className="carte-corps pile">
            {totalFindings > 0 ? <SeverityBar counts={s.stats.findings} /> : <p className="t2">Aucun constat ouvert. {s.stats.audits === 0 ? 'Aucun audit n’a encore été lancé.' : ''}</p>}
            <ul className="audits-etat">
              {s.audits.map((a) => {
                const issues = a.last ? a.last.counts.critical + a.last.counts.high + a.last.counts.medium + a.last.counts.low : 0
                return (
                  <li key={a.module}>
                    <a href={href({ page: 'audit', module: a.module })}>
                      <Dot state={!a.last ? 'neutre' : a.last.status === 'error' ? 'ko' : issues > 0 ? 'attente' : 'ok'} />
                      <span>{a.title}</span>
                      <span className="t3 num">{!a.last ? 'jamais lancé' : `${a.last.status === 'error' ? 'échec' : issues === 0 ? 'rien à corriger' : plural(issues, 'point', 'points')} · ${ago(a.last.startedAt)}`}</span>
                    </a>
                  </li>
                )
              })}
            </ul>
          </div>
        </section>
      </div>

      <section className="carte carte-reflet">
        <div className="carte-tete">
          <ScrollText size={17} />
          <h2>Dernières opérations</h2>
          <span className="espace" />
          <a className="btn btn-nu btn-s" href={href({ page: 'journal' })}>
            Journal complet <ArrowRight size={15} />
          </a>
        </div>
        <div className="tableau-zone">
          <table className="tableau">
            <thead>
              <tr>
                <th>Quand</th>
                <th>Type</th>
                <th>Opération</th>
                <th>Résultat</th>
              </tr>
            </thead>
            <tbody>
              {s.recent.map((e) => (
                <tr key={e.id}>
                  <td className="t3 num" style={{ whiteSpace: 'nowrap' }}>{ago(e.at)}</td>
                  <td>{KIND[e.kind]}</td>
                  <td className="operation">
                    <span className={e.kind === 'command' || e.kind === 'refusal' ? 'mono' : undefined}>{e.title}</span>
                    {e.data?.origin === 'tui' ? <span className="badge badge-origine">TUI</span> : null}
                    {e.detail ? <small className="t3">{e.detail.split('\n')[0]}</small> : null}
                  </td>
                  <td>
                    <span className={`badge ${OUTCOME[e.outcome].tone}`}>{OUTCOME[e.outcome].label}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
