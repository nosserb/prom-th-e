/**
 * La recherche web d'un tour du Cerveau (.equipe/recherche/CONTRAT.md, §4 et §5). Le serveur la porte sur un message de Prométhée
 * sans texte, juste avant la réponse : la requête envoyée à SearXNG, son état, les sources numérotées et, pour une question de
 * lieu, la carte. Les numéros sont ceux que la réponse cite entre crochets.
 * Un échec garde le message du serveur, qui dit quoi faire (« npm run searxng »), et mène aux réglages de la recherche.
 * La carte (Leaflet, Carte.tsx) est chargée à la demande : une conversation sans lieu ne la télécharge pas.
 */
import { Globe } from 'lucide-react'
import { lazy, Suspense, useId, useState } from 'react'
import type { Place, WebSearch, WebSource } from '@shared/types.ts'
import { Message } from '@/components/Message.tsx'
import { Issue } from '@/components/Status.tsx'
import { duration, plural } from '@/lib/format.ts'
import { frProse } from '@/lib/litteraux.ts'
import { href } from '@/lib/router.ts'
import { ARRETEE_PAR_TOI, issueDeLaRecherche } from '@/lib/tons.ts'
import { useSecondes } from '@/lib/useSecondes.ts'
import { adresseWeb, domaine } from '@/lib/web.ts'
import '@/styles/console/recherche.css'

/** Sans son module (le serveur a été reconstruit pendant que la page était ouverte), la carte le dit, et la page reste debout. */
function CarteIndisponible() {
  return <p className="phrase-note recherche-carte-absente">La carte n’a pas pu se charger. Recharge la page pour la voir.</p>
}
const Carte = lazy(() => import('./Carte.tsx').catch(() => ({ default: CarteIndisponible })))

/** La date de publication d'une source, « 12 nov. 2026 », ou rien si SearXNG n'en donne pas de lisible. */
function datePubliee(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Les sources, dans l'ordre de SearXNG : le numéro cité par la réponse, le titre en lien, le domaine, l'extrait. */
function Sources({ sources }: { sources: readonly WebSource[] }) {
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
    </ol>
  )
}

/** Le lieu : la carte, puis son nom, son adresse si elle est connue, et le lien vers sa fiche OpenStreetMap. */
function Lieu({ lieu }: { lieu: Place }) {
  return (
    <figure className="recherche-lieu">
      <Suspense fallback={<div className="recherche-carte-attente" aria-hidden="true" />}>
        <Carte lieu={lieu} />
      </Suspense>
      <figcaption className="recherche-legende">
        <span className="recherche-lieu-nom">{lieu.name}</span>
        {lieu.address ? <span className="recherche-lieu-adresse">{lieu.address}</span> : null}
        {adresseWeb(lieu.osmUrl) ? (
          <a className="recherche-lien" href={lieu.osmUrl} target="_blank" rel="noopener noreferrer">
            Ouvrir dans OpenStreetMap
          </a>
        ) : null}
      </figcaption>
    </figure>
  )
}

/** `enFlux` : le tour qui porte la recherche est en cours. Hors de son tour, une recherche « running » a été coupée. */
export function RechercheWeb({ search, enFlux }: { search: WebSearch; enFlux: boolean }) {
  const titre = useId()
  const issue = issueDeLaRecherche(search, enFlux)
  const enCours = issue.kind === 'en-cours'
  const [debut, setDebut] = useState<number | null>(null)
  if (enCours && debut === null) setDebut(Date.now())
  const ecoule = useSecondes(enCours ? debut : null)
  const sources = search.sources.filter((s) => adresseWeb(s.url))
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
          {search.state === 'done' && search.durationMs !== null ? <span>{duration(search.durationMs)}</span> : null}
        </p>
      )}
      {search.place ? (
        <Lieu lieu={search.place} />
      ) : search.state === 'done' && search.placeQuery ? (
        <p className="phrase-note">
          Lieu introuvable sur la carte{' '}: «{' '}<span className="recherche-requete">{search.placeQuery}</span>{' '}».
        </p>
      ) : null}
      {sources.length > 0 ? <Sources sources={sources} /> : null}
    </section>
  )
}
