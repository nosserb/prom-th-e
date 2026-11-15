/**
 * Journal (P6 : ARB 3.4, UX 4.7, RESP 5.3 et 5.4 ligne 1, MVT 20, critères 14, 15, 19, 23). La trace de chaque commande, refus,
 * audit, réponse du modèle et changement de réglage.
 *
 * Un seul tableau, aux rôles écrits : journal.css change son `display` selon la place (blocs sous 28 rem de page, colonnes
 * prioritaires jusqu'à 44 rem, tableau à largeurs fixes au-delà). Les jours sont des séparateurs, l'heure seule est dans la
 * colonne. Le bouton de chaque ligne est dans la cellule de l'opération, son texte est l'opération, et sa zone d'appui couvre
 * la ligne. Le détail s'ouvre dessous, dans la largeur de la page : le refus y est le même message qu'au terminal (critère 15),
 * puis une fiche de faits en français, puis les données brutes, repliées.
 * La barre de filtres colle à la page tant qu'elle tient dans le budget du Responsive (20 % de la hauteur, barre haute comprise).
 */
import { ArrowDown, ChevronRight, Download, X } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import type { CatalogLevel, JournalEntry, JournalKind, JournalOutcome } from '@shared/types.ts'
import { Button } from '@/components/Button.tsx'
import { Output, Ps } from '@/components/Code.tsx'
import { Field, SearchField, Select } from '@/components/Field.tsx'
import { Empty, ErrorBlock, Loading, Message } from '@/components/Message.tsx'
import { DataList, Fact } from '@/components/Register.tsx'
import { Issue, Level } from '@/components/Status.tsx'
import { Segmented } from '@/components/Tabs.tsx'
import { PageHead } from '@/components/Text.tsx'
import { duration, fr, num, plural } from '@/lib/format.ts'
import { detailDuJournal, titreDuJournal } from '@/lib/litteraux.ts'
import { pxParRem, SEUIL_HAUTEUR_REM } from '@/lib/seuils.ts'
import { issueDuJournal } from '@/lib/tons.ts'
import { domaine } from '@/lib/web.ts'
import { api, apiText, errorMessage, saveText } from '@/services/api.ts'
import { useConnection, useToast } from '@/services/stores.tsx'
import { ActionDeBarre, useActionDeBarre } from './actionDeBarre.tsx'
import { lienQuiLeve, lieuCommun, lieuDeLaRaison, type LieuQuiLeve } from './command.tsx'
import { ATTRIBUTS_DE_L_HABILLAGE, hauteurDeLHabillage } from './habillage.ts'
import '@/styles/console/journal.css'

type Type = JournalKind | 'all'
type Resultat = JournalOutcome | 'all'

/** Les types, sans compte : le serveur ne les donne pas, et « Refus » reste le nom exact du bouton (parcours e2e). */
const TYPES: readonly { value: Type; label: string }[] = [
  { value: 'all', label: 'Tout' },
  { value: 'command', label: 'Commandes' },
  { value: 'refusal', label: 'Refus' },
  { value: 'audit', label: 'Audits' },
  { value: 'ai', label: 'Cerveau' },
  { value: 'search', label: 'Recherche' },
  { value: 'scope', label: 'Périmètre' },
  { value: 'settings', label: 'Réglages' },
  { value: 'security', label: 'Garde' },
  { value: 'system', label: 'Système' },
]
const TYPE: Record<JournalKind, string> = { command: 'Commande', refusal: 'Refus', audit: 'Audit', ai: 'Cerveau', search: 'Recherche', scope: 'Périmètre', settings: 'Réglages', security: 'Garde', system: 'Système' }
/** Les mots des issues (tons.ts). `refused` couvre aussi tes refus d'une proposition du modèle, « Écartée par toi ». */
const RESULTATS: readonly { value: Resultat; label: string }[] = [
  { value: 'all', label: 'Tous les résultats' },
  { value: 'ok', label: 'Réussie' },
  { value: 'error', label: 'Échec' },
  { value: 'refused', label: 'Refusée ou écartée' },
  { value: 'cancelled', label: 'Annulée' },
  { value: 'info', label: 'Information' },
]
const ORIGINE: Record<string, string> = { terminal: 'Terminal', ai: 'Proposée par le modèle', audit: 'Audit', tui: 'TUI prmt', console: 'Console' }
const CONFIRMATION: Record<string, string> = { human: 'Par toi', auto: 'Sans dialogue' }
const NIVEAUX: readonly CatalogLevel[] = ['read', 'sensitive', 'destructive', 'forbidden']
const PAGE = 60

const texte = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const nombre = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const deux = (n: number): string => String(n).padStart(2, '0')
const cleDuJour = (d: Date): string => `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`
const heure = (iso: string): string => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

/** Nom d'un jour de séparateur : « Aujourd’hui », « Hier », sinon « Jeudi 12 novembre » (l'année si ce n'est pas la courante). */
function nomDuJour(cle: string, maintenant = new Date()): string {
  if (cle === cleDuJour(maintenant)) return 'Aujourd’hui'
  const hier = new Date(maintenant)
  hier.setDate(hier.getDate() - 1)
  if (cle === cleDuJour(hier)) return 'Hier'
  const jour = new Date(`${cle}T12:00:00`)
  const nom = jour.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: jour.getFullYear() === maintenant.getFullYear() ? undefined : 'numeric' })
  return nom.charAt(0).toUpperCase() + nom.slice(1)
}

/** Les entrées, dans leur ordre (de la plus récente à la plus ancienne), regroupées par jour local. */
function parJour(entrees: readonly JournalEntry[]): { cle: string; entrees: JournalEntry[] }[] {
  const jours: { cle: string; entrees: JournalEntry[] }[] = []
  for (const e of entrees) {
    const cle = cleDuJour(new Date(e.at))
    const dernier = jours.at(-1)
    if (dernier?.cle === cle) dernier.entrees.push(e)
    else jours.push({ cle, entrees: [e] })
  }
  return jours
}

/**
 * Barre collante dans le budget du Responsive (RESP 5.3, mesure 10) : rien ne colle sous 30 rem de haut, et ce qui est déjà
 * au-dessus (habillage.ts : la barre haute de l'ossature, les erreurs de la pile et leur marge) plus celle-ci font 20 % de la
 * hauteur de la fenêtre au plus. Les passagères n'y sont pas : elles passent par-dessus (CD, arbitrage P6-2 §1). Relue quand
 * les erreurs arrivent, changent de taille ou partent : Toasts pose alors data-notifications-erreurs et
 * --notifications-erreurs-bas sur la racine (Overlay.tsx).
 * Rend aussi la hauteur de la barre : les lignes s'en servent comme marge de défilement, pour qu'un arrêt du clavier n'y passe
 * pas dessous.
 */
const PART_COLLANTE = 0.2
function useCollante(barre: RefObject<HTMLElement | null>): { collante: boolean; hauteur: number } {
  const [etat, setEtat] = useState({ collante: false, hauteur: 0 })
  useEffect(() => {
    const el = barre.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const mesurer = (): void => {
      const haut = window.innerHeight
      const habillage = hauteurDeLHabillage()
      const hauteur = Math.ceil(el.getBoundingClientRect().height)
      const collante = haut >= SEUIL_HAUTEUR_REM * pxParRem() && habillage + hauteur <= haut * PART_COLLANTE
      setEtat((e) => (e.collante === collante && e.hauteur === hauteur ? e : { collante, hauteur }))
    }
    mesurer()
    const obs = new ResizeObserver(mesurer)
    obs.observe(el)
    const pile = new MutationObserver(mesurer)
    pile.observe(document.documentElement, { attributes: true, attributeFilter: [...ATTRIBUTS_DE_L_HABILLAGE] })
    window.addEventListener('resize', mesurer)
    return () => {
      obs.disconnect()
      pile.disconnect()
      window.removeEventListener('resize', mesurer)
    }
  }, [barre])
  return etat
}

/** Les faits d'une entrée, en français, pour ce que ses données contiennent. Le reste est dans les données brutes. */
function Faits({ entry }: { entry: JournalEntry }) {
  const d = entry.data ?? {}
  const cwd = texte(d.cwd)
  const origine = texte(d.origin)
  // Une action faite depuis un téléphone appairé (Réglages, Téléphone) : le serveur note l'appareil.
  const depuis = d.via === 'telephone' ? (texte(d.appareil) ? `Téléphone, ${texte(d.appareil)}` : 'Téléphone') : null
  const niveau = NIVEAUX.find((n) => n === d.level)
  const confirmation = texte(d.confirmation)
  const code = nombre(d.exitCode)
  const ms = nombre(d.durationMs) ?? nombre(d.totalMs)
  const modele = texte(d.model)
  const hote = texte(d.host)
  // La garde écrit la requête refusée dans le détail. Une recherche web la garde dans ses données, avec le lieu et les adresses.
  const requete = entry.kind === 'security' ? texte(entry.detail) : entry.kind === 'search' ? texte(d.query) : null
  const lieu = entry.kind === 'search' ? texte(d.place) : null
  const sources = entry.kind === 'search' && Array.isArray(d.sources) ? d.sources.filter((s): s is string => typeof s === 'string') : []
  const codes = Array.isArray(d.codes) ? d.codes.filter((c): c is string => typeof c === 'string') : texte(d.code) ? [texte(d.code) as string] : []
  const faits: ReactNode[] = [
    cwd ? (
      <Fact key="cwd" label="Dossier" literal>
        {cwd}
      </Fact>
    ) : null,
    origine ? (
      <Fact key="origine" label="Origine">
        {ORIGINE[origine] ?? origine}
      </Fact>
    ) : null,
    depuis ? (
      <Fact key="depuis" label="Depuis">
        {depuis}
      </Fact>
    ) : null,
    niveau ? (
      <Fact key="niveau" label="Niveau">
        <Level level={niveau} />
      </Fact>
    ) : null,
    confirmation ? (
      <Fact key="confirmation" label="Confirmation">
        {CONFIRMATION[confirmation] ?? confirmation}
      </Fact>
    ) : null,
    code !== null ? (
      <Fact key="code" label="Code de sortie" literal>
        {code}
      </Fact>
    ) : null,
    ms !== null ? (
      <Fact key="duree" label="Durée" literal>
        {duration(ms)}
      </Fact>
    ) : null,
    d.timedOut === true ? (
      <Fact key="delai" label="Délai">
        Dépassé
      </Fact>
    ) : null,
    modele ? (
      <Fact key="modele" label="Modèle" literal>
        {modele}
      </Fact>
    ) : null,
    typeof d.proposed === 'boolean' ? (
      <Fact key="proposee" label="Commande proposée">
        {d.proposed ? 'Oui' : 'Non'}
      </Fact>
    ) : null,
    requete ? (
      <Fact key="requete" label="Requête" literal>
        {requete}
      </Fact>
    ) : null,
    lieu ? (
      <Fact key="lieu" label="Lieu" literal>
        {lieu}
      </Fact>
    ) : null,
    sources.length > 0 ? (
      <Fact key="sources" label="Sources" literal>
        {sources.map(domaine).join(', ')}
      </Fact>
    ) : null,
    hote ? (
      <Fact key="hote" label="Hôte" literal>
        {hote}
      </Fact>
    ) : null,
    codes.length > 0 ? (
      <Fact key="codes" label={codes.length > 1 ? 'Codes' : 'Code'} literal>
        {codes.join(', ')}
      </Fact>
    ) : null,
  ].filter(Boolean)
  return faits.length > 0 ? <DataList className="journal-faits">{faits}</DataList> : null
}

/**
 * Le lieu qui lève un refus écrit au journal, par la règle du terminal (lieuQuiLeve, CD C-arbitrage-P4-P8 §3) appliquée à ce que
 * le journal garde. Un refus de commande ne garde que les codes de ses raisons bloquantes, sans leur sujet : `not-allowlisted` n'y
 * a donc jamais de lieu, `destructive` mène à la liste blanche. Un audit refusé hors périmètre (sans commande, avec son module et
 * son hôte) mène au périmètre. La garde, qui écrit aussi un hôte, n'a pas de lieu.
 */
export function lieuDuRefusAuJournal(entry: JournalEntry): LieuQuiLeve | null {
  if (entry.kind !== 'refusal') return null
  const d = entry.data ?? {}
  if (texte(d.command)) return lieuCommun(Array.isArray(d.codes) ? d.codes.map((c) => (typeof c === 'string' ? lieuDeLaRaison(c, false) : null)) : [])
  return texte(d.module) && texte(d.host) ? 'perimetre' : null
}

/**
 * Le détail d'une entrée. Un refus de la politique ou de la garde s'ouvre sur le message du refus : bouclier rouge, « Refusée. »,
 * la raison en texte principal, puis le lien vers le lieu qui le lève s'il y en a un, comme au terminal (critère 15). La raison
 * est la phrase du serveur ; sans phrase (garde, audit hors périmètre), c'est le titre de l'entrée, qui la porte.
 */
function Detail({ entry, id }: { entry: JournalEntry; id: string }) {
  const d = entry.data ?? {}
  const commande = texte(d.command)
  const sortie = texte(d.tail)
  const refus = issueDuJournal(entry)?.kind === 'refusee'
  const phrase = entry.kind === 'security' ? null : detailDuJournal(entry)
  return (
    <div className="journal-fiche" id={id}>
      {refus ? (
        <Message
          issue="refusee"
          word="Refusée"
          className="journal-refus"
          action={lienQuiLeve(lieuDuRefusAuJournal(entry), 'journal-lien')}
        >
          {phrase ?? titreDuJournal(entry)}
        </Message>
      ) : phrase ? (
        <p className="journal-phrase">{phrase}</p>
      ) : null}
      {commande && commande !== entry.title ? <Ps code={commande} as="bloc" /> : null}
      <Faits entry={entry} />
      {sortie ? <Output label={d.truncated === true ? 'Fin de la sortie, coupée' : 'Fin de la sortie'}>{sortie}</Output> : null}
      {Object.keys(d).length > 0 ? (
        <details className="journal-brut">
          <summary>Données brutes</summary>
          <pre>{JSON.stringify(d, null, 2)}</pre>
        </details>
      ) : null}
    </div>
  )
}

interface LigneProps {
  entry: JournalEntry
  ouverte: boolean
  onBascule(id: string): void
}

/** Une ligne et, ouverte, son détail. Mémorisée : ouvrir une ligne ou charger la page suivante ne redessine pas les autres. */
const Ligne = memo(function Ligne({ entry, ouverte, onBascule }: LigneProps) {
  const commande = texte(entry.data?.command)
  const issue = issueDuJournal(entry)
  const detail = `journal-detail-${entry.id}`
  return (
    <>
      <tr role="row" className="journal-ligne" data-ouverte={ouverte ? '' : undefined}>
        <td role="cell" className="journal-heure">
          <time dateTime={entry.at}>{heure(entry.at)}</time>
        </td>
        <td role="cell" className="journal-type">
          {TYPE[entry.kind]}
        </td>
        <td role="cell" className="journal-operation">
          <button type="button" id={`journal-op-${entry.id}`} className="journal-ouvrir" aria-expanded={ouverte} aria-controls={ouverte ? detail : undefined} onClick={() => onBascule(entry.id)}>
            {commande === entry.title ? <Ps code={entry.title} /> : titreDuJournal(entry)}
          </button>
          {entry.data?.origin === 'tui' ? <span className="journal-tui">TUI</span> : null}
          {entry.data?.via === 'telephone' ? <span className="journal-tui">Téléphone</span> : null}
        </td>
        <td role="cell" className="journal-issue">
          {issue ? <Issue {...issue} /> : null}
          <ChevronRight className="journal-chevron" aria-hidden="true" />
        </td>
      </tr>
      {ouverte ? (
        <tr role="row" className="journal-detail">
          <td role="cell" colSpan={4}>
            <Detail entry={entry} id={detail} />
          </td>
        </tr>
      ) : null}
    </>
  )
})

export default function JournalPage() {
  const { report } = useConnection()
  const toast = useToast()
  const dansLaBarre = useActionDeBarre()
  const [kind, setKind] = useState<Type>('all')
  const [outcome, setOutcome] = useState<Resultat>('all')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [entries, setEntries] = useState<JournalEntry[] | null>(null)
  const [total, setTotal] = useState<number | null>(null)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [ouvertes, setOuvertes] = useState<ReadonlySet<string>>(() => new Set())
  const [aSuivre, setASuivre] = useState<string | null>(null)
  const barre = useRef<HTMLDivElement>(null)
  const { collante, hauteur } = useCollante(barre)
  const filtre = kind !== 'all' || outcome !== 'all' || search !== ''

  // La recherche part 300 ms après la dernière frappe.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300)
    return () => clearTimeout(timer)
  }, [query])

  const load = async (before?: string): Promise<void> => {
    setLoading(true)
    setError(null)
    const params = new URLSearchParams({ limit: String(PAGE) })
    if (kind !== 'all') params.set('kind', kind)
    if (outcome !== 'all') params.set('outcome', outcome)
    if (search) params.set('q', search)
    if (before) params.set('before', before)
    try {
      const res = await api<{ entries: JournalEntry[]; total: number }>('GET', `/api/journal?${params.toString()}`)
      setEntries((old) => (before && old ? [...old, ...res.entries] : res.entries))
      setTotal(res.total)
      setMore(res.entries.length === PAGE)
      // Après « Charger les entrées plus anciennes », le focus va sur la première arrivée : le bouton peut disparaître.
      if (before) setASuivre(res.entries[0]?.id ?? null)
    } catch (err) {
      report(err)
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, outcome, search])

  useEffect(() => {
    if (!aSuivre) return
    document.getElementById(`journal-op-${aSuivre}`)?.focus()
    setASuivre(null)
  }, [aSuivre])

  const basculer = useCallback((id: string) => {
    setOuvertes((avant) => {
      const apres = new Set(avant)
      if (!apres.delete(id)) apres.add(id)
      return apres
    })
  }, [])

  const effacer = (): void => {
    setKind('all')
    setOutcome('all')
    setQuery('')
    setSearch('')
  }

  const exportAll = async (): Promise<void> => {
    setExporting(true)
    try {
      saveText(`promethee-journal-${new Date().toISOString().slice(0, 10)}.jsonl`, await apiText('/api/journal/export'), 'application/x-ndjson')
    } catch (err) {
      toast('erreur', 'Export impossible', errorMessage(err))
    } finally {
      setExporting(false)
    }
  }

  const jours = useMemo(() => parJour(entries ?? []), [entries])
  const last = entries?.at(-1)
  const n = entries?.length ?? 0
  const compte = !entries ? null : filtre ? (more ? `${num(n)} premières entrées trouvées` : plural(n, 'entrée trouvée', 'entrées trouvées')) : plural(total ?? 0, 'entrée', 'entrées')
  const exporter = (court: boolean) => (
    <Button icon={<Download aria-hidden="true" />} busy={exporting} disabled={!total} onClick={() => void exportAll()} aria-label={court ? 'Exporter en JSONL' : undefined}>
      {court ? 'Exporter' : 'Exporter en JSONL'}
    </Button>
  )

  return (
    <div className="vue">
      <div className="vue-contenu journal-page" style={{ '--journal-collant': collante ? `${hauteur}px` : '0px' } as CSSProperties}>
        <PageHead title="Journal" actions={dansLaBarre ? null : exporter(false)}>
          {fr(
            `Commandes exécutées ou refusées, audits, réponses du modèle, recherches web, cibles déclarées et actions de la TUI, marquées TUI. ${total === null ? 'Les entrées sont conservées' : `${plural(total, 'entrée', 'entrées')}, ${total > 1 ? 'conservées' : 'conservée'}`} en ajout seul.`,
          )}
        </PageHead>
        <ActionDeBarre>{exporter(true)}</ActionDeBarre>

        <div className="journal-releve">
          <div ref={barre} className="journal-filtres" data-collante={collante ? '' : undefined}>
            <Segmented label="Type d’entrée" value={kind} onChange={(v) => setKind(v as Type)} options={TYPES} collapse />
            <div className="journal-outils">
              <Field label="Résultat" hideLabel className="journal-resultat">
                <Select value={outcome} onChange={(e) => setOutcome(e.target.value as Resultat)}>
                  {RESULTATS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Rechercher dans le journal" hideLabel className="journal-recherche">
                <SearchField value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Commande, cible…" />
              </Field>
              <p className="journal-compte" role="status">
                {compte}
              </p>
              {/* Quand rien ne correspond, le seul « Effacer les filtres » est celui de l'état vide, dessous. */}
              {filtre && n > 0 ? (
                <Button variant="nu" size="s" icon={<X aria-hidden="true" />} onClick={effacer}>
                  Effacer les filtres
                </Button>
              ) : null}
            </div>
          </div>

          {error ? <ErrorBlock message={error} onRetry={() => void load()} /> : null}
          {entries === null ? (
            loading ? (
              <Loading label="Lecture du journal" />
            ) : null
          ) : entries.length === 0 ? (
            <Empty action={filtre ? { label: 'Effacer les filtres', onClick: effacer, icon: <X aria-hidden="true" /> } : undefined}>
              {filtre ? 'Aucune entrée ne correspond à ces filtres.' : 'Le journal se remplit dès la première action.'}
            </Empty>
          ) : (
            <table role="table" className="journal-table" aria-busy={loading || undefined}>
              <caption className="sr">Entrées du journal, de la plus récente à la plus ancienne</caption>
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" scope="col" className="t-etiquette journal-heure">
                    Heure
                  </th>
                  <th role="columnheader" scope="col" className="t-etiquette journal-type">
                    Type
                  </th>
                  <th role="columnheader" scope="col" className="t-etiquette journal-operation">
                    Opération
                  </th>
                  <th role="columnheader" scope="col" className="t-etiquette journal-issue">
                    Résultat
                  </th>
                </tr>
              </thead>
              {jours.map((jour) => (
                <tbody role="rowgroup" key={jour.cle}>
                  <tr role="row" className="journal-jour">
                    <th role="rowheader" scope="rowgroup" colSpan={4}>
                      {nomDuJour(jour.cle)}
                    </th>
                  </tr>
                  {jour.entrees.map((e) => (
                    <Ligne key={e.id} entry={e} ouverte={ouvertes.has(e.id)} onBascule={basculer} />
                  ))}
                </tbody>
              ))}
            </table>
          )}
          {more && last ? (
            <div className="journal-suite">
              <Button icon={<ArrowDown aria-hidden="true" />} busy={loading} onClick={() => void load(last.id)}>
                Charger les entrées plus anciennes
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
