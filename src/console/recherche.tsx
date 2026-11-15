/**
 * La recherche web d'un tour du Cerveau (.equipe/recherche/CONTRAT.md, §4 et §5). Le serveur la porte sur un message de Prométhée
 * sans texte, juste avant la réponse : la requête envoyée à SearXNG, son état, les sources numérotées et, pour une question de
 * lieu, la carte. Les numéros sont ceux que la réponse cite entre crochets.
 * Un échec garde le message du serveur, qui dit quoi faire (« npm run searxng »), et mène aux réglages de la recherche.
 * La carte (Leaflet, Carte.tsx) est chargée à la demande : une conversation sans lieu ne la télécharge pas.
 * Plusieurs lieux (CONTRAT-LIEUX.md) : les points lus à part sur GET /api/map/places, puis la carte de tous les points, la phrase
 * qui dit combien et où, d'après OpenStreetMap, et la liste des lieux triée par nom, repliée : chaque nom choisit son point,
 * centre la carte et ouvre sa fiche. Le lieu seul a son bouton « Voir la fiche ». Le choix vit ici : un bouton pressé avant
 * que la carte ait fini de charger ouvre la fiche à son arrivée.
 * Le savoir local (shared/types.ts, PageRead et KnowledgeExtract) : sous les sources, les pages lues en entier après la recherche,
 * d'abord « Lecture de 3 pages… », puis, page par page, retenue, déjà dans le savoir ou non lue avec sa raison. Les pages retenues
 * lors d'une recherche précédente et relues pour celle-ci suivent les sources, avec leur numéro et leur date de lecture : la
 * réponse les cite comme les autres. Un tour sans recherche qui a relu le savoir porte le bloc « Relu dans le savoir de Prométhée »
 * (RappelDuSavoir), du même dessin.
 */
import { BookOpen, Globe, List, RotateCcw } from 'lucide-react'
import { lazy, memo, Suspense, useEffect, useId, useMemo, useState } from 'react'
import type { ChatMessage, KnowledgeExtract, MapPoint, PageRead, Place, PlaceSet, PlacesResult, Recall, WebSearch, WebSource } from '@shared/types.ts'
import { Button } from '@/components/Button.tsx'
import { Loading, Message } from '@/components/Message.tsx'
import { Issue, MarqueIssue } from '@/components/Status.tsx'
import { duration, fr, num, plural } from '@/lib/format.ts'
import { frProse } from '@/lib/litteraux.ts'
import { href } from '@/lib/router.ts'
import { ARRETEE_PAR_TOI, issueDeLaRecherche, type IssueKind } from '@/lib/tons.ts'
import { useSecondes } from '@/lib/useSecondes.ts'
import { adresseWeb, domaine } from '@/lib/web.ts'
import { api, errorMessage } from '@/services/api.ts'
import type { Choix } from './Carte.tsx'
import '@/styles/console/recherche.css'

/** Sans son module (le serveur a été reconstruit pendant que la page était ouverte), la carte le dit, et la page reste debout. */
function CarteIndisponible() {
  return <p className="phrase-note recherche-carte-absente">La carte n’a pas pu se charger. Recharge la page pour la voir.</p>
}
const Carte = lazy(() => import('./Carte.tsx').catch(() => ({ default: CarteIndisponible })))

/** Pas de point (lecture en cours ou en échec) : un tableau stable, pour ne pas refaire la liste triée à chaque rendu. */
const AUCUN_POINT: MapPoint[] = []

/** La date de publication d'une source, « 12 nov. 2026 », ou rien si SearXNG n'en donne pas de lisible. */
function datePubliee(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Les passages d'un même numéro n'en font qu'un, le premier dans l'ordre du serveur. Seuls ceux qui ont une adresse web. */
function unParNumero(extraits: readonly KnowledgeExtract[]): KnowledgeExtract[] {
  const vus = new Set<number>()
  const gardes: KnowledgeExtract[] = []
  for (const e of extraits) {
    if (vus.has(e.n) || !adresseWeb(e.url)) continue
    vus.add(e.n)
    gardes.push(e)
  }
  return gardes
}

/** Les pages retenues lors d'une recherche précédente et relues pour celle-ci : elles suivent les sources, avec leur numéro. */
export function pagesDeMemoire(search: WebSearch): KnowledgeExtract[] {
  const sources = new Set(search.sources.map((s) => s.n))
  return unParNumero((search.extracts ?? []).filter((e) => !e.fresh && !sources.has(e.n)))
}

const enSource = (e: KnowledgeExtract): WebSource => ({ n: e.n, title: e.title, url: e.url, snippet: e.text, engines: [], publishedDate: null })

const citables = new WeakMap<ChatMessage, readonly WebSource[]>()

/**
 * Ce que visent les renvois [n] des réponses d'un tour : les sources de sa recherche web, puis les pages du savoir relues, à la
 * suite des sources ou seules quand le tour n'a pas cherché. null : le message ne porte ni recherche ni savoir relu. Gardé par
 * message : les réponses déjà écrites reçoivent le même tableau et ne se redessinent pas à chaque mot de la suivante.
 */
export function sourcesCitables(m: ChatMessage): readonly WebSource[] | null {
  if (!m.search && !m.recall) return null
  const deja = citables.get(m)
  if (deja) return deja
  const extraits = [...(m.search?.extracts ?? []), ...(m.recall?.extracts ?? [])]
  let sources: readonly WebSource[] = m.search?.sources ?? []
  if (extraits.length > 0) {
    const numeros = new Set(sources.map((s) => s.n))
    sources = [...sources, ...unParNumero(extraits).filter((e) => !numeros.has(e.n)).map(enSource)]
  }
  citables.set(m, sources)
  return sources
}

/**
 * Une page du savoir dans une liste de sources : son numéro, son titre en lien vers la page d'origine, le site, quand Prométhée
 * l'a lue, le passage donné au modèle (trois lignes au plus, comme un extrait de SearXNG).
 */
function Passage({ extrait, lue }: { extrait: KnowledgeExtract; lue: 'lue le' | 'déjà lue le' }) {
  const date = datePubliee(extrait.learnedAt)
  return (
    <li value={extrait.n} className="recherche-source" data-savoir="">
      <span className="recherche-numero" aria-hidden="true">
        {extrait.n}
      </span>
      <div className="recherche-source-corps">
        <a className="recherche-source-titre" href={extrait.url} target="_blank" rel="noopener noreferrer">
          {extrait.title || domaine(extrait.url)}
        </a>
        <p className="recherche-source-meta">
          <span className="t-donnee">{extrait.host || domaine(extrait.url)}</span>
          {date ? <span>{`${lue} ${date}`}</span> : null}
        </p>
        {extrait.text ? <p className="recherche-extrait">{extrait.text}</p> : null}
      </div>
    </li>
  )
}

/**
 * Les sources, dans l'ordre de SearXNG : le numéro cité par la réponse, le titre en lien, le domaine, l'extrait. Puis les pages
 * du savoir relues pour cette recherche (`memoire`), numérotées à la suite.
 */
function Sources({ sources, memoire }: { sources: readonly WebSource[]; memoire: readonly KnowledgeExtract[] }) {
  return (
    <ol className="recherche-sources" aria-label="Sources">
      {sources.map((s) => {
        const date = datePubliee(s.publishedDate)
        return (
          <li key={s.n} value={s.n} className="recherche-source">
            <span className="recherche-numero" aria-hidden="true">
              {s.n}
            </span>
            <div className="recherche-source-corps">
              <a className="recherche-source-titre" href={s.url} target="_blank" rel="noopener noreferrer">
                {s.title}
              </a>
              <p className="recherche-source-meta">
                <span className="t-donnee">{domaine(s.url)}</span>
                {date ? <span>{date}</span> : null}
              </p>
              {s.snippet ? <p className="recherche-extrait">{s.snippet}</p> : null}
            </div>
          </li>
        )
      })}
      {memoire.map((e) => (
        <Passage key={`savoir-${e.n}`} extrait={e} lue="déjà lue le" />
      ))}
    </ol>
  )
}

const ISSUE_DE_LA_PAGE: Record<PageRead['state'], IssueKind> = { reading: 'en-cours', learned: 'reussie', known: 'neutre', failed: 'echec' }

/** Ce qu'il en est d'une page lue, en quelques mots. Une page non lue garde la raison du serveur. */
function issueDeLaPage(p: PageRead): string {
  switch (p.state) {
    case 'reading':
      return 'En lecture'
    case 'learned':
      return p.chars > 0 ? fr(`Retenue, ${num(p.chars)} caractères`) : 'Retenue'
    case 'known':
      return 'Déjà dans le savoir'
    case 'failed':
      return `${fr('Non lue :')} ${frProse(p.error ?? 'page illisible.')}`
  }
}

/**
 * Les pages lues pour le savoir, sous les sources. Pendant la lecture, une ligne : « Lecture de 3 pages… ». Ensuite, une rangée
 * par page : le numéro de sa source, le site, ce qu'il en est. Une lecture restée en cours hors de son tour a été coupée.
 */
function PagesLues({ pages, enFlux }: { pages: readonly PageRead[]; enFlux: boolean }) {
  const enLecture = pages.filter((p) => p.state === 'reading').length
  if (enLecture > 0) {
    return (
      <p className="recherche-pages-etat" role="status">
        <MarqueIssue kind={enFlux ? 'en-cours' : 'neutre'} />
        <span>{enFlux ? `Lecture de ${plural(enLecture, 'page', 'pages')}…` : 'Lecture des pages interrompue.'}</span>
      </p>
    )
  }
  return (
    <div className="recherche-pages">
      <p className="recherche-pages-titre">
        <span>Pages lues pour le savoir</span>
        <a className="recherche-lien" href={href({ page: 'savoir' })}>
          Voir le savoir
        </a>
      </p>
      <ul className="recherche-pages-liste" aria-label="Pages lues pour le savoir">
        {pages.map((p) => (
          <li key={`${p.n}-${p.url}`} className="recherche-page" data-etat={p.state}>
            <span className="recherche-numero" aria-hidden="true">
              {p.n}
            </span>
            <span className="recherche-page-corps">
              <span className="t-donnee recherche-page-site">{domaine(p.url)}</span>
              <span className="recherche-page-issue">
                <MarqueIssue kind={ISSUE_DE_LA_PAGE[p.state]} />
                <span>{issueDeLaPage(p)}</span>
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Un tour sans recherche web, quand le savoir local collait à la question : les passages que le modèle a relus avant de répondre,
 * numérotés comme des sources. La réponse qui suit les cite par ces numéros.
 */
export function RappelDuSavoir({ recall }: { recall: Recall }) {
  const titre = useId()
  const passages = useMemo(() => unParNumero(recall.extracts), [recall])
  return (
    <section className="recherche recherche-rappel" aria-labelledby={titre}>
      <h2 id={titre} className="t-interface recherche-titre">
        <BookOpen aria-hidden="true" />
        <span>Relu dans le savoir de Prométhée</span>
      </h2>
      <p className="recherche-etat">
        <span>{plural(passages.length, 'page relue', 'pages relues')}</span>
        <a className="recherche-lien" href={href({ page: 'savoir' })}>
          Voir le savoir
        </a>
      </p>
      {passages.length > 0 ? (
        <ol className="recherche-sources" aria-label="Pages relues">
          {passages.map((e) => (
            <Passage key={e.n} extrait={e} lue="lue le" />
          ))}
        </ol>
      ) : null}
    </section>
  )
}

/** Le lieu : la carte, puis son nom, son adresse si elle est connue, sa fiche, et le lien vers OpenStreetMap. */
function Lieu({ lieu }: { lieu: Place }) {
  const [choix, setChoix] = useState<Choix | null>(null)
  return (
    <figure className="recherche-lieu">
      <Suspense fallback={<div className="recherche-carte-attente" aria-hidden="true" />}>
        <Carte lieu={lieu} choix={choix} onChoisir={setChoix} />
      </Suspense>
      <figcaption className="recherche-legende">
        <span className="recherche-lieu-nom">{lieu.name}</span>
        {lieu.address ? <span className="recherche-lieu-adresse">{lieu.address}</span> : null}
        <Button variant="nu" size="s" className="recherche-voir-fiche" onClick={() => setChoix({ rang: 0, centrer: true })}>
          Voir la fiche
        </Button>
        {adresseWeb(lieu.osmUrl) ? (
          <a className="recherche-lien" href={lieu.osmUrl} target="_blank" rel="noopener noreferrer">
            Ouvrir dans OpenStreetMap
          </a>
        ) : null}
      </figcaption>
    </figure>
  )
}

/**
 * Le singulier d'une catégorie, pour « 1 hôtel » : le premier mot seulement (« bornes de recharge », « stations-service »),
 * « -eaux » en « -eau », « -aux » en « -al », sinon sans son s final.
 */
export function singulier(label: string): string {
  const m = /^([^\s-]+)(.*)$/u.exec(label)
  if (!m) return label
  const [, mot = '', reste = ''] = m
  const seul = mot.endsWith('eaux') ? mot.slice(0, -1) : mot.endsWith('aux') ? `${mot.slice(0, -3)}al` : mot.endsWith('s') ? mot.slice(0, -1) : mot
  return seul + reste
}

/** « dans Paris », ou « à moins de 1 000 m de Cathédrale Saint-Jean ». */
const ouSont = (e: Pick<PlaceSet, 'mode' | 'radius' | 'zone'>): string => (e.mode === 'around' && e.radius !== null ? `à moins de ${num(e.radius)} m de ${e.zone}` : `dans ${e.zone}`)

/** « 1 762 hôtels dans Paris, d’après OpenStreetMap », ou « 12 pharmacies à moins de 1 000 m de Cathédrale Saint-Jean, … ». */
export function phraseDesLieux(e: Pick<PlaceSet, 'label' | 'mode' | 'radius' | 'zone'>, total: number): string {
  return `${num(total)} ${total > 1 ? e.label : singulier(e.label)} ${ouSont(e)}, d’après OpenStreetMap`
}

/** GET /api/map/places, avec la demande que porte le message. */
export const cheminDesLieux = (e: PlaceSet): string => `/api/map/places?${new URLSearchParams({ category: e.request.category, where: JSON.stringify(e.request.where) })}`

type LectureDesLieux = { etat: 'attente'; depuis: number } | { etat: 'pret'; resultat: PlacesResult } | { etat: 'echec'; message: string }

/**
 * Plusieurs lieux. Le message porte la demande, les points arrivent à part (GET /api/map/places) : OpenStreetMap peut mettre
 * jusqu'à une minute. Pendant ce temps, la place de la carte dit ce qu'elle attend et depuis combien de secondes. Puis la carte de
 * tous les points, la phrase, et la liste repliée. Un échec garde le message du serveur, avec « Réessayer ». La lecture est
 * abandonnée si la recherche quitte la page.
 * Mémorisé : la réponse qui s'écrit dessous ne refait ni la lecture ni la liste à chaque mot.
 */
const Lieux = memo(function Lieux({ ensemble }: { ensemble: PlaceSet }) {
  const [choix, setChoix] = useState<Choix | null>(null)
  const [ouverte, setOuverte] = useState(false)
  const [essai, setEssai] = useState(0)
  const [lecture, setLecture] = useState<LectureDesLieux>(() => ({ etat: 'attente', depuis: Date.now() }))
  const liste = useId()
  const chemin = cheminDesLieux(ensemble)
  useEffect(() => {
    const lecteur = new AbortController()
    setLecture({ etat: 'attente', depuis: Date.now() })
    setChoix(null)
    api<PlacesResult>('GET', chemin, undefined, lecteur.signal)
      .then((resultat) => {
        if (!lecteur.signal.aborted) setLecture({ etat: 'pret', resultat })
      })
      .catch((err: unknown) => {
        if (!lecteur.signal.aborted) setLecture({ etat: 'echec', message: errorMessage(err) })
      })
    return () => lecteur.abort()
  }, [chemin, essai])
  const ecoule = useSecondes(lecture.etat === 'attente' ? lecture.depuis : null)
  const points = lecture.etat === 'pret' ? lecture.resultat.points : AUCUN_POINT
  const tries = useMemo(() => points.map((p, rang) => ({ p, rang })).sort((a, b) => a.p.name.localeCompare(b.p.name, 'fr')), [points])

  if (lecture.etat === 'attente') {
    return (
      <div className="recherche-lieux recherche-lieux-attente">
        <Loading label={`Recherche des ${ensemble.label} ${ouSont(ensemble)} sur OpenStreetMap`} />
        {ecoule !== null && ecoule >= 1 ? (
          <span className="recherche-lieux-secondes" aria-hidden="true">
            {`${ecoule} s`}
          </span>
        ) : null}
      </div>
    )
  }
  if (lecture.etat === 'echec') {
    return (
      <Message
        issue="echec"
        word="Échec"
        action={
          <Button size="s" icon={<RotateCcw aria-hidden="true" />} onClick={() => setEssai((n) => n + 1)}>
            Réessayer
          </Button>
        }
      >
        {frProse(lecture.message)}
      </Message>
    )
  }
  const { total } = lecture.resultat
  if (points.length === 0) return <p className="phrase-note">{frProse(`Aucun lieu trouvé pour « ${ensemble.label} » ${ouSont(ensemble)}.`)}</p>
  return (
    <figure className="recherche-lieu recherche-lieux">
      <Suspense fallback={<div className="recherche-carte-attente" aria-hidden="true" />}>
        <Carte ensemble={ensemble} points={points} choix={choix} onChoisir={setChoix} />
      </Suspense>
      <figcaption className="recherche-legende">
        <span className="recherche-lieu-nom">{frProse(phraseDesLieux(ensemble, total))}</span>
        {points.length < total ? <span>{`Seuls les ${num(points.length)} premiers sont sur la carte.`}</span> : null}
        <Button variant="nu" size="s" icon={<List aria-hidden="true" />} className="recherche-voir-liste" aria-expanded={ouverte} aria-controls={liste} onClick={() => setOuverte((o) => !o)}>
          {ouverte ? 'Masquer la liste' : points.length > 1 ? `Voir la liste des ${num(points.length)} ${ensemble.label}` : 'Voir la liste'}
        </Button>
      </figcaption>
      <ul id={liste} className="recherche-lieux-liste" aria-label={`Liste des ${ensemble.label}`} hidden={!ouverte}>
        {ouverte
          ? tries.map(({ p, rang }) => (
              <li key={`${p.osm}-${rang}`}>
                <button type="button" className="recherche-lieux-choix" aria-current={choix?.rang === rang ? 'true' : undefined} onClick={() => setChoix({ rang, centrer: true })}>
                  {p.name}
                </button>
                {p.address ? <span className="recherche-lieux-adresse">{p.address}</span> : null}
              </li>
            ))
          : null}
      </ul>
    </figure>
  )
})

/** `enFlux` : le tour qui porte la recherche est en cours. Hors de son tour, une recherche « running » a été coupée. */
export function RechercheWeb({ search, enFlux }: { search: WebSearch; enFlux: boolean }) {
  const titre = useId()
  const issue = issueDeLaRecherche(search, enFlux)
  const enCours = issue.kind === 'en-cours'
  const [debut, setDebut] = useState<number | null>(null)
  if (enCours && debut === null) setDebut(Date.now())
  const ecoule = useSecondes(enCours ? debut : null)
  const sources = search.sources.filter((s) => adresseWeb(s.url))
  const memoire = useMemo(() => pagesDeMemoire(search), [search])
  return (
    <section className="recherche" data-etat={search.state} aria-labelledby={titre} aria-busy={enCours ? true : undefined}>
      <h2 id={titre} className="t-interface recherche-titre">
        <Globe aria-hidden="true" />
        <span>
          Recherche web{' '}: <span className="recherche-requete">«{' '}{search.query}{' '}»</span>
        </span>
      </h2>
      {search.state === 'failed' ? (
        issue.mot === ARRETEE_PAR_TOI.mot ? (
          <Message issue={ARRETEE_PAR_TOI.kind} word={ARRETEE_PAR_TOI.mot}>
            Tu as arrêté la recherche.
          </Message>
        ) : (
          <Message
            issue="echec"
            word="Échec"
            action={
              <a className="recherche-lien" href={href({ page: 'settings', partie: 'recherche' })}>
                Voir les réglages
              </a>
            }
          >
            {frProse(search.error ?? 'La recherche n’a pas abouti.')}
          </Message>
        )
      ) : (
        <p className="recherche-etat">
          <Issue kind={issue.kind} mot={issue.mot} detail={enCours && ecoule !== null && ecoule >= 1 ? `${ecoule} s` : undefined} />
          {search.state === 'done' ? <span>{sources.length === 0 ? 'aucune source' : plural(sources.length, 'source', 'sources')}</span> : null}
          {search.state === 'done' && memoire.length > 0 ? <span>{plural(memoire.length, 'page relue dans le savoir', 'pages relues dans le savoir')}</span> : null}
          {search.state === 'done' && search.durationMs !== null ? <span>{duration(search.durationMs)}</span> : null}
        </p>
      )}
      {search.places ? (
        <Lieux ensemble={search.places} />
      ) : search.place ? (
        <Lieu lieu={search.place} />
      ) : search.placesNote && search.state !== 'running' ? (
        <p className="phrase-note">{frProse(search.placesNote)}</p>
      ) : search.state === 'done' && search.placeQuery ? (
        <p className="phrase-note">
          Lieu introuvable sur la carte{' '}: «{' '}<span className="recherche-requete">{search.placeQuery}</span>{' '}».
        </p>
      ) : null}
      {sources.length > 0 || memoire.length > 0 ? <Sources sources={sources} memoire={memoire} /> : null}
      {search.pages && search.pages.length > 0 ? <PagesLues pages={search.pages} enFlux={enFlux} /> : null}
    </section>
  )
}
