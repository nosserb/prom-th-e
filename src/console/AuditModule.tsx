/**
 * Page d'un module d'audit (P5) : le lancer, relire son dernier passage, son historique, ce qu'il fait (ARB 3.4, UX 4.5,
 * RESP 5.3 ligne 5). Un seul DOM, dans l'ordre de lecture en étroit : lancer, résultat et historique, explication. À partir de
 * 44 rem de page : le résultat à gauche (3/2, puis 2/3 et 1/3 à partir de 56 rem), le lancement et l'explication à droite.
 * Confirmation (DEC 6) : la cible, ce que le module envoie ou lit, et la liste de ses commandes. Le refus d'une cible hors
 * périmètre : la raison du serveur sous le bouton, en message « Refusée », et le champ de la cible marqué en erreur.
 * Début et fin d'un passage annoncés dans une région `status` (UX C17).
 */
import { ArrowLeft, Play, Plus } from 'lucide-react'
import { Fragment, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { AuditEvent, AuditRun, AuditSummary, ModuleId, ModuleInfo, ScopeTarget } from '@shared/types.ts'
import { Button, ButtonLink } from '@/components/Button.tsx'
import { Ps } from '@/components/Code.tsx'
import { Field, Input } from '@/components/Field.tsx'
import { Empty, ErrorBlock, Loading, Message } from '@/components/Message.tsx'
import { ConfirmDialog } from '@/components/Overlay.tsx'
import { Band, DataList, Fact } from '@/components/Register.tsx'
import { Ordinal, PageHead } from '@/components/Text.tsx'
import { MeanderGauge } from '@/components/brand.tsx'
import { dateTime, fr, plural } from '@/lib/format.ts'
import { href } from '@/lib/router.ts'
import { SEUILS_FENETRE_REM, useAuMoins } from '@/lib/seuils.ts'
import { api, ApiError, apiStream, errorMessage } from '@/services/api.ts'
import { commencerActivite, useConnection, useLoad, useStatus, useToast } from '@/services/stores.tsx'
import { actionable, apresSuppression, champsManquants, countBySeverity, nomDuModule, resteACorriger, TYPE_DE_CIBLE, VISE_LE_RESEAU } from './auditUtils.ts'
import { Cible, Historique, ResultatDAudit, SupprimerUnPassage } from './auditViews.tsx'
import '@/styles/console/audits.css'

interface Progress {
  label: string
  done: number
  total: number
}

export default function AuditModulePage({ module }: { module: ModuleId }) {
  const modules = useLoad<{ modules: ModuleInfo[] }>('/api/audits/modules')
  const history = useLoad<{ runs: AuditSummary[] }>(`/api/audits/history?module=${module}`)
  const scope = useLoad<{ targets: ScopeTarget[] }>('/api/scope')
  const { refresh } = useStatus()
  const { report } = useConnection()
  const toast = useToast()
  // L'étiquette visible de la rangée de puces nomme leur groupe (C-arbitrage-P6-2 §2).
  const etiquetteDesPuces = useId()
  const info = modules.data?.modules.find((m) => m.id === module)
  const [input, setInput] = useState<Record<string, string>>({})
  const [confirming, setConfirming] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [run, setRun] = useState<AuditRun | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refus, setRefus] = useState<string | null>(null)
  const [annonce, setAnnonce] = useState('')
  const [suppression, setSuppression] = useState<AuditSummary | null>(null)
  // En étroit, la confirmation est une feuille dont le corps défile : la liste des commandes n'y fait pas un bloc dans le bloc (RESP 5.5).
  const listeEnBloc = useAuMoins(SEUILS_FENETRE_REM.etroit)
  const ids = { lancer: useId(), resultat: useId(), historique: useId(), explication: useId(), manque: useId(), commandes: useId(), refus: useId() }

  // Fin d'un passage. Pendant qu'il tournait, la jauge a remplacé « Lancer » : le focus, tombé sur la page, revient au bouton.
  // Un refus s'écrit sous le bouton : on l'amène dans la vue (à 1280 × 600, il naît sous la ligne de flottaison).
  const boutonLancer = useRef<HTMLButtonElement>(null)
  const [finDePassage, setFinDePassage] = useState(0)
  useEffect(() => {
    if (!finDePassage) return
    if (!document.activeElement || document.activeElement === document.body) boutonLancer.current?.focus()
    if (refus) document.getElementById(ids.refus)?.scrollIntoView({ block: 'nearest' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finDePassage])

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
      <div className="vue">
        <div className="vue-contenu audit-page">
          <PageHead title="Module d’audit" />
          {modules.error ? <ErrorBlock message={modules.error} onRetry={modules.reload} /> : <Loading label="Chargement du module" />}
        </div>
      </div>
    )
  }

  const reseau = VISE_LE_RESEAU(info.input)
  const premier = info.fields[0]
  const missing = info.fields.filter((f) => f.required && !(input[f.key] ?? '').trim())
  const cible = info.input === 'none' ? 'cette machine' : (input[premier?.key ?? ''] ?? '').trim()
  const hosts = scope.data?.targets ?? []
  const puces = reseau ? [info.input === 'url' ? 'http://127.0.0.1' : '127.0.0.1', ...hosts.map((t) => (info.input === 'url' ? `https://${t.host}` : t.host))] : []

  const launch = async (): Promise<void> => {
    setConfirming(false)
    setError(null)
    setRefus(null)
    // Le passage affiché reste en mémoire : un refus ou un échec le rend, un passage réussi le remplace.
    setProgress({ label: 'Démarrage', done: 0, total: 1 })
    setAnnonce(`Audit « ${info.title} » lancé sur ${cible}.`)
    const fin = commencerActivite()
    let resultat: AuditRun | null = null
    let echec: string | null = null
    try {
      await apiStream<AuditEvent>('/api/audits/run', { module, input, confirm: true }, (event) => {
        if (event.type === 'progress') setProgress({ label: event.label, done: event.done, total: event.total })
        else if (event.type === 'result') {
          resultat = event.run
          setRun(event.run)
        } else {
          echec = event.message
          setError(event.message)
        }
      })
    } catch (err) {
      report(err)
      if (err instanceof ApiError && err.code === 'target_out_of_scope') setRefus(err.message)
      else {
        echec = errorMessage(err)
        setError(echec)
      }
    } finally {
      fin()
      setProgress(null)
      setFinDePassage((n) => n + 1)
      history.reload()
      refresh()
    }
    const r = resultat as AuditRun | null
    if (r) setAnnonce(r.status === 'error' ? `Audit « ${info.title} » en échec : ${r.error ?? r.summary}` : `Audit « ${info.title} » terminé. ${resteACorriger(actionable(countBySeverity(r.findings)))}.`)
    else if (echec) setAnnonce(`Audit « ${info.title} » en échec : ${echec}`)
    else setAnnonce('')
  }

  const open = async (id: string): Promise<void> => {
    try {
      setRun(await api<AuditRun>('GET', `/api/audits/${id}`))
      setError(null)
    } catch (err) {
      toast('erreur', 'Passage illisible', errorMessage(err))
    }
  }

  const onSubmit = (e: FormEvent): void => {
    e.preventDefault()
    if (missing.length === 0 && !progress) setConfirming(true)
  }

  const titreDuResultat = run && run.id !== lastId ? `Passage du ${dateTime(run.startedAt)}` : 'Dernier résultat'
  const runs = history.data?.runs ?? []

  return (
    <div className="vue">
      <div className="vue-contenu audit-page">
        <PageHead
          title={info.title}
          actions={
            <ButtonLink size="s" variant="nu" href={href({ page: 'audits' })} icon={<ArrowLeft aria-hidden="true" />}>
              Tous les modules
            </ButtonLink>
          }
        >
          <Ordinal letter={info.letter} name={nomDuModule(info.letter)} /> {fr(info.objective)}
        </PageHead>
        <p className="sr" role="status">
          {annonce}
        </p>

        <div className="audit-grille">
          <Band
            labelledBy={ids.lancer}
            className="audit-lancer"
            head={
              <h2 id={ids.lancer} className="t-titre-3">
                Lancer
              </h2>
            }
          >
            <form className="audit-formulaire" onSubmit={onSubmit}>
              {info.fields.map((f, i) => (
                <Fragment key={f.key}>
                  <Field label={f.label} optional={!f.required} help={fr(f.help)} error={i === 0 && refus ? 'Hors de ton périmètre autorisé.' : undefined}>
                    <Input
                      mono
                      value={input[f.key] ?? ''}
                      onChange={(e) => {
                        setInput((v) => ({ ...v, [f.key]: e.target.value }))
                        if (i === 0) setRefus(null)
                      }}
                      placeholder={f.placeholder}
                      autoComplete="off"
                      spellCheck={false}
                      disabled={progress !== null}
                    />
                  </Field>
                  {i === 0 && puces.length > 0 ? (
                    <div className="audit-puces" role="group" aria-labelledby={etiquetteDesPuces}>
                      <span id={etiquetteDesPuces} className="audit-puces-etiquette">
                        {fr('Ton périmètre :')}
                      </span>
                      {puces.map((p) => (
                        <Button
                          key={p}
                          size="s"
                          variant="nu"
                          className="audit-puce"
                          aria-pressed={(input[premier?.key ?? ''] ?? '') === p}
                          disabled={progress !== null}
                          onClick={() => {
                            if (!premier) return
                            setInput((v) => ({ ...v, [premier.key]: p }))
                            setRefus(null)
                          }}
                        >
                          {p}
                        </Button>
                      ))}
                    </div>
                  ) : null}
                </Fragment>
              ))}
              {reseau ? (
                <p className="phrase-note">
                  Ce module envoie du trafic vers la cible. Le serveur refuse toute cible hors de ton périmètre autorisé
                  {/* « Que cette machine » seulement sur un périmètre lu et vide : ni pendant la lecture, ni après un échec. */}
                  {scope.data && hosts.length === 0 ? ', qui ne contient que cette machine.' : '.'}
                </p>
              ) : null}
              {info.input === 'none' ? (
                <p className="phrase-note">Ce module n’a rien à remplir{'\u00a0'}: il lit la configuration de cette machine. Sans les droits administrateur, certaines vérifications sont marquées «{'\u00a0'}Non vérifié{'\u00a0'}».</p>
              ) : null}
              {progress ? (
                <div className="audit-progression">
                  <MeanderGauge done={progress.done} total={progress.total} label={progress.label} />
                  <span className="audit-progression-etape">{progress.label}</span>
                </div>
              ) : (
                <div className="audit-envoi">
                  <Button ref={boutonLancer} type="submit" variant="feu" icon={<Play aria-hidden="true" />} disabled={missing.length > 0} aria-label={`Lancer le module ${info.title}`} aria-describedby={missing.length > 0 ? ids.manque : undefined}>
                    Lancer le module
                  </Button>
                  {missing.length > 0 ? (
                    <p id={ids.manque} className="phrase-note">
                      {champsManquants(missing)}
                    </p>
                  ) : null}
                </div>
              )}
              {refus ? (
                <Message
                  id={ids.refus}
                  className="audit-refus"
                  issue="refusee"
                  word="Refusée"
                  role="alert"
                  fresh
                  action={
                    <ButtonLink size="s" href={href({ page: 'audits' })} icon={<Plus aria-hidden="true" />}>
                      Déclarer une cible
                    </ButtonLink>
                  }
                >
                  {refus}
                </Message>
              ) : null}
              {error ? <ErrorBlock message={error} /> : null}
            </form>
          </Band>

          <div className="audit-principal">
            <Band labelledBy={ids.resultat} className="audit-dernier">
              {run && !progress ? (
                <ResultatDAudit run={run} titre={titreDuResultat} titreId={ids.resultat} />
              ) : (
                <>
                  <h2 id={ids.resultat} className="t-titre-3">
                    Dernier résultat
                  </h2>
                  {progress ? <p className="phrase-note">Le résultat s’affiche ici à la fin du passage.</p> : history.loading && !history.data ? <Loading label="Chargement du dernier passage" /> : runs.length === 0 ? <Empty>Pas encore de résultat. Lance le module pour voir ici ses constats et le détail de chaque vérification.</Empty> : null}
                </>
              )}
            </Band>

            {runs.length > 0 ? (
              <Band
                labelledBy={ids.historique}
                className="audit-historique-bande"
                head={
                  <h2 id={ids.historique} className="t-titre-3">
                    Historique de ce module <span className="audit-compte">{plural(runs.length, 'passage', 'passages')}</span>
                  </h2>
                }
              >
                <Historique caption={`Historique du module ${info.title}`} runs={runs} courant={progress ? undefined : run?.id} onVoir={(r) => void open(r.id)} onSupprimer={setSuppression} />
              </Band>
            ) : null}
          </div>

          <Band
            labelledBy={ids.explication}
            className="audit-explication"
            head={
              <h2 id={ids.explication} className="t-titre-3">
                Ce que fait ce module
              </h2>
            }
          >
            <DataList layout="pile">
              <Fact label="Cible">{TYPE_DE_CIBLE[info.input]}</Fact>
              <Fact label="Périmètre du test">{fr(info.perimeter)}</Fact>
              <Fact label="Résultats">{fr(info.results)}</Fact>
            </DataList>
            {info.commands ? (
              <details className="audit-details">
                <summary>Voir les {info.commands.length} commandes du module</summary>
                <ol className="audit-commandes-liste">
                  {info.commands.map((c) => (
                    <li key={c}>
                      <Ps code={c} as="bloc" />
                    </li>
                  ))}
                </ol>
              </details>
            ) : null}
          </Band>
        </div>

        {confirming ? (
          <ConfirmDialog
            title={`Lancer « ${info.title} » ?`}
            confirmLabel="Lancer"
            confirmIcon={<Play aria-hidden="true" />}
            initialFocus={reseau ? 'cancel' : 'confirm'}
            size="l"
            onConfirm={() => void launch()}
            onCancel={() => setConfirming(false)}
          >
            <p className="audit-objet">
              Cible{'\u00a0'}: <Cible target={cible} />
            </p>
            <p>{fr(info.perimeter)}</p>
            {info.commands ? (
              <div className="audit-commandes">
                <p id={ids.commandes} className="audit-commandes-titre">
                  Le module exécute {plural(info.commands.length, 'commande', 'commandes')}, dans cet ordre{'\u00a0'}:
                </p>
                <div className="audit-commandes-defile" data-bloc={listeEnBloc ? '' : undefined} {...(listeEnBloc ? { role: 'region', tabIndex: 0, 'aria-labelledby': ids.commandes } : {})}>
                  <ol className="audit-commandes-liste" aria-labelledby={ids.commandes}>
                    {info.commands.map((c) => (
                      <li key={c}>
                        <Ps code={c} as="bloc" />
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            ) : null}
            {reseau ? <p>Le serveur refuse toute cible hors de ton périmètre autorisé.</p> : <p>Lecture seule{'\u00a0'}: rien n’est modifié sur ta machine.</p>}
          </ConfirmDialog>
        ) : null}
        {suppression ? (
          <SupprimerUnPassage
            run={suppression}
            titre={info.title}
            apres={apresSuppression(suppression, runs)}
            onClose={() => setSuppression(null)}
            onSupprime={(id) => {
              setSuppression(null)
              if (run?.id === id) setRun(null)
              history.reload()
              refresh()
            }}
          />
        ) : null}
      </div>
    </div>
  )
}
