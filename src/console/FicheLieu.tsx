/**
 * La fiche d'un lieu (.equipe/recherche/CONTRAT-LIEUX.md), ouverte d'un clic sur son point, d'un choix dans la liste des lieux ou
 * du bouton « Voir la fiche ». Le serveur l'assemble : l'article Wikipédia du lieu s'il en a un, sinon l'extrait et l'image que
 * SearXNG a trouvés. Chaque morceau dit sa source, en petit.
 * L'image passe par le serveur local, GET /api/map/image/:id, avec le jeton de session : elle est posée en URL blob: (la CSP
 * admet img-src blob:), rendue quand la fiche se ferme ou change de lieu. Une lecture en vol est abandonnée avec la fiche. Une
 * image perdue (404 après un redémarrage du serveur, 502) laisse la fiche sans image, le reste tient.
 * À l'ouverture, la fiche prend le focus sur son titre. Fermée (croix ou Échap), elle le rend à ce qui l'avait : le bouton de la
 * liste, « Voir la fiche » ou la carte.
 */
import { X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import type { CardSource, PlaceCard } from '@shared/types.ts'
import { IconButton } from '@/components/Button.tsx'
import { Loading, Message } from '@/components/Message.tsx'
import { frProse } from '@/lib/litteraux.ts'
import { adresseWeb, domaine } from '@/lib/web.ts'
import { api, apiBlob, errorMessage } from '@/services/api.ts'

/** Ce qu'il faut pour demander la fiche d'un lieu et l'afficher avant qu'elle arrive. */
export interface DemandeDeFiche {
  name: string
  /** La ville ou la zone, pour la recherche du serveur. Vide si inconnue. */
  zone: string
  /** L'objet OpenStreetMap, « node/123 », ou null s'il n'est pas connu (recherche ancienne). */
  osm: string | null
  address: string | null
  osmUrl: string
}

/** GET /api/map/card avec name, zone et osm (les deux derniers omis quand ils manquent). */
export function cheminDeLaFiche(d: Pick<DemandeDeFiche, 'name' | 'zone' | 'osm'>): string {
  const q = new URLSearchParams({ name: d.name })
  if (d.zone) q.set('zone', d.zone)
  if (d.osm) q.set('osm', d.osm)
  return `/api/map/card?${q}`
}

type Lecture = { etat: 'attente' } | { etat: 'prete'; fiche: PlaceCard } | { etat: 'echec'; message: string }
type Image = { etat: 'aucune' } | { etat: 'attente' } | { etat: 'prete'; url: string }

/** « Image : hotel-tolbiac.com · Bing », le nom en lien vers la page d'où vient le morceau. */
function Source({ quoi, source }: { quoi: string; source: CardSource }) {
  return (
    <p className="fiche-lieu-source">
      {quoi}
      {' '}:{' '}
      {adresseWeb(source.url) ? (
        <a href={source.url} target="_blank" rel="noopener noreferrer">
          {source.label}
        </a>
      ) : (
        <span>{source.label}</span>
      )}
      {source.via ? <span className="fiche-lieu-via"> · {source.via}</span> : null}
    </p>
  )
}

export function FicheLieu({ demande, onFermer, retour }: { demande: DemandeDeFiche; onFermer(): void; retour?: () => HTMLElement | null }) {
  const titre = useId()
  const tete = useRef<HTMLHeadingElement>(null)
  const avant = useRef<Element | null>(null)
  const [lecture, setLecture] = useState<Lecture>({ etat: 'attente' })
  const [image, setImage] = useState<Image>({ etat: 'aucune' })
  const chemin = cheminDeLaFiche(demande)

  // Le focus : noté avant d'ouvrir, posé sur le titre.
  useEffect(() => {
    avant.current = document.activeElement
    tete.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const lecteur = new AbortController()
    setLecture({ etat: 'attente' })
    api<{ card: PlaceCard }>('GET', chemin, undefined, lecteur.signal)
      .then(({ card }) => {
        if (!lecteur.signal.aborted) setLecture({ etat: 'prete', fiche: card })
      })
      .catch((err: unknown) => {
        if (!lecteur.signal.aborted) setLecture({ etat: 'echec', message: errorMessage(err) })
      })
    return () => lecteur.abort()
  }, [chemin])

  const idImage = lecture.etat === 'prete' ? (lecture.fiche.image?.id ?? null) : null
  useEffect(() => {
    if (!idImage) {
      setImage({ etat: 'aucune' })
      return
    }
    const lecteur = new AbortController()
    let url: string | null = null
    setImage({ etat: 'attente' })
    apiBlob(`/api/map/image/${encodeURIComponent(idImage)}`, lecteur.signal)
      .then((blob) => {
        if (lecteur.signal.aborted) return
        url = URL.createObjectURL(blob)
        setImage({ etat: 'prete', url })
      })
      .catch(() => {
        // Image perdue ou injoignable : la fiche reste, sans image.
        if (!lecteur.signal.aborted) setImage({ etat: 'aucune' })
      })
    return () => {
      lecteur.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [idImage])

  const fermer = (): void => {
    const cible = avant.current instanceof HTMLElement && avant.current.isConnected ? avant.current : (retour?.() ?? null)
    onFermer()
    cible?.focus({ preventScroll: true })
  }
  const touche = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    e.preventDefault()
    e.stopPropagation()
    fermer()
  }

  const fiche = lecture.etat === 'prete' ? lecture.fiche : null
  const site = fiche?.website && adresseWeb(fiche.website) ? fiche.website : null
  return (
    <section className="fiche-lieu" aria-labelledby={titre} aria-busy={lecture.etat === 'attente' ? true : undefined} onKeyDown={touche}>
      <div className="fiche-lieu-tete">
        <h3 id={titre} ref={tete} tabIndex={-1} className="t-interface fiche-lieu-nom">
          {demande.name}
        </h3>
        <IconButton className="fiche-lieu-fermer" label="Fermer la fiche" icon={<X aria-hidden="true" />} size="s" onClick={fermer} />
      </div>

      {lecture.etat === 'attente' ? <Loading label="Recherche de la fiche" /> : null}
      {lecture.etat === 'echec' ? (
        <Message issue="echec" word="Échec">
          {frProse(lecture.message)}
        </Message>
      ) : null}

      {fiche?.image && image.etat === 'attente' ? <div className="fiche-lieu-image-attente" aria-hidden="true" /> : null}
      {fiche?.image && image.etat === 'prete' ? (
        <figure className="fiche-lieu-image">
          <img src={image.url} alt={`Image trouvée pour ${demande.name}`} />
          <figcaption>
            <Source quoi="Image" source={fiche.image.source} />
          </figcaption>
        </figure>
      ) : null}

      {fiche ? (
        fiche.description ? (
          <div className="fiche-lieu-description">
            <p>{fiche.description}</p>
            {fiche.descriptionSource ? <Source quoi="Description" source={fiche.descriptionSource} /> : null}
          </div>
        ) : (
          <p className="phrase-note fiche-lieu-vide">Pas de description trouvée pour ce lieu.</p>
        )
      ) : null}
      {fiche?.note ? <p className="phrase-note fiche-lieu-note">{frProse(fiche.note)}</p> : null}

      {demande.address ? <p className="fiche-lieu-adresse">{demande.address}</p> : null}
      <p className="fiche-lieu-liens">
        {site ? (
          <a className="recherche-lien" href={site} target="_blank" rel="noopener noreferrer">
            {domaine(site)}
          </a>
        ) : null}
        {adresseWeb(demande.osmUrl) ? (
          <a className="recherche-lien" href={demande.osmUrl} target="_blank" rel="noopener noreferrer">
            Ouvrir dans OpenStreetMap
          </a>
        ) : null}
      </p>
    </section>
  )
}
