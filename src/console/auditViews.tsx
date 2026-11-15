/**
 * Vues partagées des audits (P5) : le résultat d'un passage, ses constats et ses vérifications, l'historique des passages,
 * la suppression d'un passage, le périmètre autorisé et la déclaration d'une cible.
 * Composition : ARB 2.1 (gravité en jauge et en mot, vérification en marque et en mot), ARB V6 (état vide en phrase), UX 4.5
 * et 4.6, DEC 6 (suppression confirmée), RESP 5.4 (historiques et vérifications en relevé, un seul DOM), RESP 5.5.
 */
import { Download, Eye, Plus, Trash2 } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { AuditCheck, AuditRun, AuditSummary, Finding, ScopeTarget } from '@shared/types.ts'
import { SeverityBar } from '@/components/charts.tsx'
import { Button, IconButton } from '@/components/Button.tsx'
import { Output } from '@/components/Code.tsx'
import { Checkbox, Field, Input } from '@/components/Field.tsx'
import { ErrorBlock, Message } from '@/components/Message.tsx'
import { ConfirmDialog, Modal } from '@/components/Overlay.tsx'
import { Band } from '@/components/Register.tsx'
import { Issue, MarqueIssue, SeverityGauge } from '@/components/Status.tsx'
import { Table, type Colonne } from '@/components/Table.tsx'
import { ago, dateTime, duration, fr } from '@/lib/format.ts'
import { frCadre } from '@/lib/litteraux.ts'
import { useFenetreBasse } from '@/lib/seuils.ts'
import { api, apiText, errorMessage, saveText } from '@/services/api.ts'
import { useLoad, useToast } from '@/services/stores.tsx'
import { actionable, CIBLE_LOCALE, cibleEnPhrase, countBySeverity, issueDuPassage, parGravite, resteACorriger, VERIFICATION, type ApresSuppression } from './auditUtils.ts'
import '@/styles/console/audits.css'

/** Ce qu'un passage a donné, en une ligne : l'issue, puis ce qu'il reste à corriger. */
export function ResultatCourt({ run }: { run: AuditSummary }) {
  const n = actionable(run.counts)
  return (
    <span className="audit-resultat">
      <Issue kind={issueDuPassage(run)} />
      {run.status === 'error' ? null : <span className="audit-reste">{resteACorriger(n)}</span>}
    </span>
  )
}

/** Télécharge le rapport Markdown d'un passage. Rend une fonction qui dit si le téléchargement a échoué. */
export function useExport(): (run: Pick<AuditSummary, 'id' | 'module' | 'startedAt'>) => Promise<void> {
  const toast = useToast()
  return async (run) => {
    try {
      saveText(`promethee-${run.module}-${run.startedAt.slice(0, 10)}.md`, await apiText(`/api/audits/${run.id}/report`), 'text/markdown')
    } catch (err) {
      toast('erreur', 'Export impossible', errorMessage(err))
    }
  }
}

/**
 * La cible d'un passage. Un hôte, une adresse ou un chemin est un littéral (mono). « Cette machine », que le serveur écrit pour
 * les modules sans cible, est un mot de l'interface : texte courant (critère 19), en minuscule au milieu d'une phrase.
 * Le littéral garde son corps mono dans une ligne secondaire : la classe de la ligne va sur une boîte autour de lui.
 */
export function Cible({ target, className, enPhrase = false }: { target: string; className?: string; enPhrase?: boolean }) {
  if (CIBLE_LOCALE(target)) return <span className={className}>{enPhrase ? cibleEnPhrase(target) : target}</span>
  const litteral = <span className="t-donnee">{target}</span>
  return className ? <span className={className}>{litteral}</span> : litteral
}

/**
 * Vérifications d'un passage : un relevé, blocs sous 28 rem (RESP 5.4). La valeur relevée est écrite par le module, tantôt un
 * littéral (une adresse, une empreinte), tantôt une phrase (« temps réel inactif ») : texte courant, qui revient à la ligne.
 */
export function Verifications({ checks }: { checks: readonly AuditCheck[] }) {
  const colonnes: Colonne<{ c: AuditCheck; i: number }>[] = [
    { key: 'libelle', label: 'Vérification', render: ({ c }) => fr(c.label) },
    {
      key: 'etat',
      label: 'État',
      render: ({ c }) => (
        <span className="audit-verif">
          <MarqueIssue kind={VERIFICATION[c.status].kind} />
          {VERIFICATION[c.status].mot}
        </span>
      ),
    },
    { key: 'valeur', label: 'Valeur relevée', render: ({ c }) => <span className="audit-valeur">{c.value}</span> },
  ]
  return <Table caption="Vérifications" showCaption columns={colonnes} rows={checks.map((c, i) => ({ c, i }))} rowKey={({ c, i }) => `${i}-${c.label}`} stack="28" />
}

/** Un constat : sa gravité (jauge et mot), d'où il vient, ce qu'il dit, sa preuve et sa correction. Pas de boîte : un filet. */
export function Constat({ finding, context }: { finding: Finding; context?: ReactNode }) {
  return (
    <article className="audit-constat">
      <p className="audit-constat-tete">
        <SeverityGauge severity={finding.severity} />
        {context ? <span className="audit-constat-origine">{context}</span> : null}
      </p>
      <h3 className="t-interface audit-constat-titre">{frCadre(finding.title)}</h3>
      <p className="audit-constat-detail">{fr(finding.detail)}</p>
      {finding.evidence ? (
        <Output label={`Preuve\u00a0: ${frCadre(finding.title)}`} className="audit-constat-preuve">
          {finding.evidence}
        </Output>
      ) : null}
      {finding.recommendation ? (
        <p className="audit-constat-correction">
          <span className="audit-constat-mot">Correction.</span> {fr(finding.recommendation)}
        </p>
      ) : null}
    </article>
  )
}

/**
 * Le résultat d'un passage : l'issue, la cible, la date et la durée, l'export, le résumé, les constats par gravité et les
 * vérifications. `titre` : le h2 de la page (« Dernier résultat »). Dans le dialogue « Voir », le titre du dialogue suffit (A6).
 */
export function ResultatDAudit({ run, titre, titreId }: { run: AuditRun; titre?: string; titreId?: string }) {
  const exporter = useExport()
  const [export_, setExport] = useState(false)
  const counts = countBySeverity(run.findings)
  const constats = parGravite(run.findings, (f) => f.severity)
  const tete = (
    <div className="audit-passage">
      {titre ? (
        <h2 id={titreId} className="t-titre-3">
          {titre}
        </h2>
      ) : null}
      <p className="audit-passage-ligne">
        <Issue kind={issueDuPassage(run)} />
        <Cible target={run.target} />
        <span className="num">{dateTime(run.startedAt)}</span>
        <span className="num">{duration(run.durationMs)}</span>
      </p>
    </div>
  )
  const exportBouton = (
    <Button
      size="s"
      icon={<Download aria-hidden="true" />}
      busy={export_}
      onClick={() => {
        setExport(true)
        void exporter(run).finally(() => setExport(false))
      }}
    >
      Rapport Markdown
    </Button>
  )
  return (
    <div className="audit-resultat-zone">
      <div className="audit-resultat-tete">
        {tete}
        {exportBouton}
      </div>
      {run.status === 'error' ? <ErrorBlock message={run.error ?? 'Le module n’a pas pu aller au bout.'} /> : <p className="audit-resume">{fr(run.summary)}</p>}
      {run.findings.length > 0 ? (
        <>
          <SeverityBar counts={counts} />
          <div className="audit-constats">
            {constats.map((f) => (
              <Constat key={f.id} finding={f} />
            ))}
          </div>
        </>
      ) : null}
      {run.checks.length > 0 ? <Verifications checks={run.checks} /> : null}
    </div>
  )
}

/** Historique de passages (RESP 5.4) : date, module, cible dessous, résultat, durée dessous, actions nommées avec leur objet. */
export function Historique({
  runs,
  titreDuModule,
  courant,
  onVoir,
  onSupprimer,
  caption,
}: {
  runs: readonly AuditSummary[]
  /** Donné quand l'historique mêle les modules (Rapports) : la colonne « Module » apparaît. */
  titreDuModule?: (id: string) => string
  courant?: string
  onVoir(run: AuditSummary): void
  onSupprimer(run: AuditSummary): void
  caption: string
}) {
  const exporter = useExport()
  // « Voir le passage du … » sur la page d'un module. Dans les Rapports, le titre entre comme un nom propre, entre guillemets.
  const objet = (r: AuditSummary): string => `${titreDuModule ? `« ${titreDuModule(r.module)} » ` : ''}du ${dateTime(r.startedAt)}`
  const colonnes: Colonne<AuditSummary>[] = [
    {
      key: 'date',
      label: 'Date',
      render: (r) => (
        <time className="num audit-date" dateTime={r.startedAt} title={dateTime(r.startedAt)}>
          {ago(r.startedAt)}
        </time>
      ),
    },
    ...(titreDuModule
      ? [
          {
            key: 'module',
            label: 'Module',
            render: (r: AuditSummary) => (
              <span className="audit-empile">
                <span>{titreDuModule(r.module)}</span>
                <Cible target={r.target} className="audit-second" />
              </span>
            ),
          },
        ]
      : [{ key: 'cible', label: 'Cible', render: (r: AuditSummary) => <Cible target={r.target} /> }]),
    {
      key: 'resultat',
      label: 'Résultat',
      render: (r) => (
        <span className="audit-empile">
          <ResultatCourt run={r} />
          <span className="num audit-second">{duration(r.durationMs)}</span>
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'fin',
      render: (r) => (
        <span className="audit-actions">
          <Button size="s" variant="nu" icon={<Eye aria-hidden="true" />} aria-label={`Voir le passage ${objet(r)}`} aria-current={r.id === courant ? 'true' : undefined} onClick={() => onVoir(r)}>
            Voir
          </Button>
          <IconButton size="s" label={`Télécharger le rapport ${objet(r)}`} icon={<Download aria-hidden="true" />} onClick={() => void exporter(r)} />
          <IconButton size="s" label={`Supprimer le passage ${objet(r)}`} icon={<Trash2 aria-hidden="true" />} onClick={() => onSupprimer(r)} />
        </span>
      ),
    },
  ]
  return <Table caption={caption} columns={colonnes} rows={runs} rowKey={(r) => r.id} stack="28" selected={courant ? (r) => r.id === courant : undefined} className="audit-historique" />
}

/**
 * Suppression d'un passage, confirmée (DEC 6, UX I1). L'objet d'abord, puis ce qui disparaît et ce qui reste. Le serveur efface
 * le fichier du passage, le journal garde sa ligne (module, cible, résumé, nombre de constats) : `server/audits/registry.ts`.
 * La suite dit ce que deviennent les rapports et le tableau de bord, qui lisent le même dernier passage réussi (`latest()`),
 * et seulement quand ils changent (C-arbitrage-P5-P1 §4, textes de C-libelles-P8 §8). La page la calcule par `apresSuppression`.
 */
export function SupprimerUnPassage({ run, titre, apres, onClose, onSupprime }: { run: AuditSummary; titre: string; apres: ApresSuppression; onClose(): void; onSupprime(id: string): void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const supprimer = async (): Promise<void> => {
    setBusy(true)
    try {
      await api('DELETE', `/api/audits/${run.id}`)
      toast('ok', 'Passage supprimé', `${titre}, ${dateTime(run.startedAt)}`)
      onSupprime(run.id)
    } catch (err) {
      toast('erreur', 'Suppression impossible', errorMessage(err))
      setBusy(false)
      onClose()
    }
  }
  return (
    <ConfirmDialog title="Supprimer ce passage ?" tone="danger" confirmLabel="Supprimer" confirmIcon={<Trash2 aria-hidden="true" />} busy={busy} onConfirm={() => void supprimer()} onCancel={onClose}>
      <p className="audit-objet">
        {titre} sur <Cible target={run.target} enPhrase />, {dateTime(run.startedAt)}.
      </p>
      <p>
        Ses constats et ses vérifications sont effacés du disque. Le journal garde la ligne de ce passage, avec son résumé.
        {apres.cas === 'relais'
          ? ` Les rapports et le tableau de bord reprendront les constats du passage du ${dateTime(apres.passage.startedAt)}.`
          : apres.cas === 'plus-rien'
            ? ' Les rapports et le tableau de bord n’auront plus aucun constat de ce module pour cette cible. Rien n’est corrigé pour autant.'
            : null}
      </p>
    </ConfirmDialog>
  )
}

/**
 * Périmètre autorisé : les seules cibles réseau que les audits peuvent viser. 127.0.0.1 toujours, puis les cibles déclarées,
 * chacune avec sa date d'attestation. Le refus du serveur renvoie ici (« Audits › Périmètre »).
 */
export function Perimetre({ titreId }: { titreId: string }) {
  const scope = useLoad<{ targets: ScopeTarget[] }>('/api/scope')
  const [ajout, setAjout] = useState(false)
  const [retrait, setRetrait] = useState<ScopeTarget | null>(null)
  const cibles = scope.data?.targets ?? []
  return (
    <Band
      labelledBy={titreId}
      className="audits-perimetre"
      head={
        <div className="audits-bande-titre">
          <h2 id={titreId} className="t-titre-3">
            Périmètre autorisé
          </h2>
          <p className="phrase-note">Hors de cette machine, un audit refuse toute cible qui n’est pas déclarée ici.</p>
        </div>
      }
      actions={
        <Button icon={<Plus aria-hidden="true" />} className="audits-declarer" onClick={() => setAjout(true)}>
          Déclarer une cible
        </Button>
      }
    >
      {scope.error ? <ErrorBlock message={scope.error} onRetry={scope.reload} /> : null}
      <ul className="audits-cibles">
        <li className="audits-cible">
          <span className="t-donnee">127.0.0.1</span>
          <span className="audits-cible-note">cette machine, toujours autorisée</span>
        </li>
        {cibles.map((t) => (
          <li key={t.id} className="audits-cible">
            <span className="t-donnee">
              {t.includeSubdomains ? '*.' : ''}
              {t.host}
            </span>
            <span className="audits-cible-note">
              {t.note ? `${t.note}, ` : ''}attestée {ago(t.attestedAt)}
            </span>
            <IconButton size="s" className="audits-cible-retirer" label={`Retirer ${t.host} du périmètre`} icon={<Trash2 aria-hidden="true" />} onClick={() => setRetrait(t)} />
          </li>
        ))}
      </ul>
      {scope.data && cibles.length === 0 ? <p className="phrase-note audits-perimetre-note">Aucune cible extérieure{'\u00a0'}: les audits ne peuvent viser que cette machine.</p> : null}
      {ajout ? (
        <DeclarerUneCible
          onClose={() => setAjout(false)}
          onAjoutee={() => {
            setAjout(false)
            scope.reload()
          }}
        />
      ) : null}
      {retrait ? (
        <RetirerUneCible
          cible={retrait}
          onClose={() => setRetrait(null)}
          onRetiree={() => {
            setRetrait(null)
            scope.reload()
          }}
        />
      ) : null}
    </Band>
  )
}

function RetirerUneCible({ cible, onClose, onRetiree }: { cible: ScopeTarget; onClose(): void; onRetiree(): void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const retirer = async (): Promise<void> => {
    setBusy(true)
    try {
      await api('DELETE', `/api/scope/${cible.id}`)
      toast('ok', 'Cible retirée', cible.host)
      onRetiree()
    } catch (err) {
      toast('erreur', 'Retrait impossible', errorMessage(err))
      setBusy(false)
      onClose()
    }
  }
  return (
    <ConfirmDialog title="Retirer cette cible ?" tone="contour" confirmLabel="Retirer du périmètre" confirmIcon={<Trash2 aria-hidden="true" />} busy={busy} onConfirm={() => void retirer()} onCancel={onClose}>
      <p className="audit-objet">
        <span className="t-donnee">{cible.host}</span>
      </p>
      <p>Les audits vers cette cible seront refusés. L’historique de ses audits est conservé.</p>
    </ConfirmDialog>
  )
}

/**
 * Déclarer une cible (UX C2 : le champ prend le focus, la croix en dernier). L'avertissement de la loi et l'attestation restent
 * au-dessus du bouton, « Ajouter au périmètre » reste éteint tant que la case est vide. Dialogue à champ : ancré en haut en étroit.
 *
 * Garantie de la loi (C-arbitrage-P5-P1 §2) : on ne voit pas la case « J'atteste » sans la loi entière au-dessus d'elle.
 * 1. La loi est juste avant la case, sans rien entre elles, dans le même conteneur qui défile (`audits-declaration-loi`).
 * 2. La loi, la case et tout ce qui suit tiennent dans la hauteur visible de ce conteneur. Dans la fenêtre basse, le pied en
 *    fait partie : ses deux boutons passent sur une rangée, à la taille s (`audits-declaration-pied`). Son remplissage
 *    (`data-pied-serre`, lu par calque.css) et l'écart entre la loi et la case se resserrent (§2 bis).
 * 3. La case porte `aria-describedby` vers la loi : le lecteur d'écran la lit quand le focus arrive sur la case.
 */
function DeclarerUneCible({ onClose, onAjoutee }: { onClose(): void; onAjoutee(): void }) {
  const toast = useToast()
  const loi = useId()
  const basse = useFenetreBasse()
  const ajouter = useRef<HTMLButtonElement>(null)
  const annuler = useRef<HTMLButtonElement>(null)
  const dernierFocus = useRef<'ajouter' | 'annuler' | null>(null)
  // Passer la ligne des 30 rem (un téléphone qu'on tourne) recrée les deux boutons du pied : celui qui avait le focus le reprend.
  useLayoutEffect(() => {
    if (document.activeElement === document.body && dernierFocus.current) (dernierFocus.current === 'ajouter' ? ajouter : annuler).current?.focus()
  }, [basse])
  const [host, setHost] = useState('')
  const [note, setNote] = useState('')
  const [sous, setSous] = useState(false)
  const [atteste, setAtteste] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!atteste || !host.trim() || busy) return
    setBusy(true)
    setErreur(null)
    try {
      const cible = await api<ScopeTarget>('POST', '/api/scope', { host: host.trim().replace(/^https?:\/\//i, '').replace(/[/:].*$/, ''), note, includeSubdomains: sous, attest: true })
      toast('ok', 'Cible ajoutée au périmètre', cible.host)
      onAjoutee()
    } catch (err) {
      setErreur(errorMessage(err))
      setBusy(false)
    }
  }
  const taille = basse ? 's' : 'm'
  const boutons = (
    <>
      <Button
        ref={ajouter}
        type="submit"
        form="form-cible"
        variant="feu"
        size={taille}
        icon={<Plus aria-hidden="true" />}
        busy={busy}
        disabled={!atteste || !host.trim()}
        onFocus={() => {
          dernierFocus.current = 'ajouter'
        }}
      >
        Ajouter au périmètre
      </Button>
      <Button
        ref={annuler}
        size={taille}
        onClick={onClose}
        onFocus={() => {
          dernierFocus.current = 'annuler'
        }}
      >
        Annuler
      </Button>
    </>
  )
  return (
    <Modal
      title="Déclarer une cible"
      subtitle="Un nom d’hôte ou une adresse IP que tu as le droit de tester."
      onClose={onClose}
      footer={
        basse ? (
          <div className="audits-declaration-pied" data-pied-serre="">
            {boutons}
          </div>
        ) : (
          boutons
        )
      }
    >
      <form id="form-cible" className="audits-declaration" onSubmit={(e) => void submit(e)}>
        <Field label="Nom d’hôte ou adresse IP" help="Une cible à la fois : ni plage d’adresses, ni masque." error={erreur}>
          <Input mono value={host} onChange={(e) => setHost(e.target.value)} placeholder="exemple.fr" data-autofocus="" autoComplete="off" spellCheck={false} />
        </Field>
        <Field label="Note" optional>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Mon site personnel, labo du cours, autorisation du 12/11…" maxLength={200} />
        </Field>
        <Checkbox label="Inclure aussi ses sous-domaines" checked={sous} onChange={setSous} />
        <div className="audits-declaration-loi">
          <Message id={loi} issue="a-toi" word="Attention" variant="securite">
            Accéder à un système sans autorisation est un délit (article 323-1 du Code pénal). Cette déclaration est écrite au journal.
          </Message>
          <Checkbox
            label={
              <>
                <span className="audits-atteste">J’atteste</span> que cette cible m’appartient, ou que j’ai une autorisation écrite de son propriétaire pour la tester.
              </>
            }
            checked={atteste}
            onChange={setAtteste}
            aria-describedby={loi}
          />
        </div>
      </form>
    </Modal>
  )
}
