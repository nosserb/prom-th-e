/**
 * La carte d'une recherche web (.equipe/recherche/CONTRAT.md §5 et CONTRAT-LIEUX.md). Leaflet, chargé à la demande par
 * recherche.tsx. Deux formes : un lieu seul (`lieu`), ou les lieux d'une catégorie dans une zone (`ensemble` et ses `points`,
 * « tous les hôtels de Paris », lus par recherche.tsx sur GET /api/map/places).
 *
 * Les tuiles d'OpenStreetMap passent par le serveur local, GET /api/map/tile/z/x/y, qui demande le jeton de session comme toute
 * l'API : une balise <img src> ne peut pas le joindre. Chaque tuile est lue par fetch (apiBlob), posée en URL blob: (la CSP admet
 * img-src blob:), et l'URL est rendue quand Leaflet décharge la tuile. Une lecture en vol est abandonnée avec elle.
 * Le lieu seul : un carré d'or dessiné en CSS (divIcon, carte.css), les icônes PNG de Leaflet ne passant ni par Vite ni par la
 * CSP. Cadrage : la boîte du lieu [sud, nord, ouest, est] quand elle a une surface, sinon le point au zoom 16.
 * Plusieurs lieux : un rond par lieu, dessinés sur un canvas (des milliers de points restent fluides), aux couleurs des jetons
 * --or et --fond lues à l'exécution. Cadrage : tous les points dans la vue, marge de 24 px, zoom 16 au plus. Le point choisi
 * grossit et passe en --feu.
 * Un clic sur un point (ou sur le repère du lieu seul) ouvre sa fiche (FicheLieu.tsx) dans le cadre de la carte. Un clic ailleurs
 * dans la carte la ferme. Les points du canvas ne prennent pas le focus : au clavier, la liste des lieux et le bouton « Voir la
 * fiche » (recherche.tsx) y mènent. Un choix venu de la liste centre la carte sur le point, sans animation sous mouvement réduit.
 * La molette ne zoome qu'une fois la carte activée (un clic, un appui ou le focus dans la carte) : avant, elle fait défiler le
 * fil. Au doigt, un doigt fait défiler la page et deux déplacent et zooment, jusqu'à un appui dans la carte. Au clavier : Tab
 * jusqu'à la carte, les flèches la déplacent, + et - zooment, comme les deux boutons.
 * L'attribution d'OpenStreetMap est obligatoire : elle reste visible dans le coin de la carte, avec le lien vers ses droits.
 */
import { Canvas, CircleMarker, Control, GridLayer, Map as CarteLeaflet, Marker, DivIcon, LatLngBounds, type Coords, type DoneCallback, type GridLayerOptions, type LeafletMouseEvent, type PathOptions, type TileEvent } from 'leaflet'
import { useEffect, useId, useRef, useState } from 'react'
import type { MapPoint, Place, PlaceSet } from '@shared/types.ts'
import { Message } from '@/components/Message.tsx'
import { frProse } from '@/lib/litteraux.ts'
import { reduit } from '@/lib/mouvement.ts'
import { apiBlob, errorMessage } from '@/services/api.ts'
import { FicheLieu, type DemandeDeFiche } from './FicheLieu.tsx'
import '@/styles/console/carte.css'

export const ATTRIBUTION_OSM = 'https://www.openstreetmap.org/copyright'
/** Le zoom d'un lieu sans surface (un point), et le plus fort que le serveur sert (server/search/tiles.ts, MAX_ZOOM). */
export const ZOOM_DU_POINT = 16
const ZOOM_MAX = 19
/**
 * Le cadrage sur une boîte s'arrête là, comme pour un point : au-delà, un bâtiment remplit la carte sans ses rues
 * (essai réel : la Tour Eiffel au zoom 18 ne montrait que son parvis).
 */
const ZOOM_MAX_DU_CADRAGE = ZOOM_DU_POINT
/** Plusieurs lieux, avant que la carte ait une taille (pas encore mise en page) : le centre de leur boîte à ce zoom. */
const ZOOM_D_ATTENTE = 13
/**
 * Les ronds des lieux, en px : au repos selon leur nombre, choisi. Essai réel : les 1 744 hôtels de Paris en ronds de 5 px
 * faisaient une tache qui cachait la ville. La tolérance du canvas garde une zone de clic assez large pour les petits.
 */
export const rayonDesLieux = (n: number): number => (n <= 100 ? 5 : n <= 500 ? 4 : 3)
const RAYON_CHOISI = 8
const TOLERANCE = 6

/** Le lieu dont la fiche est ouverte : son rang dans ensemble.points (0 pour le lieu seul). centrer : la carte vient sur lui. */
export interface Choix {
  rang: number
  centrer: boolean
}

const estAbandon = (err: unknown): boolean => err instanceof DOMException && err.name === 'AbortError'

/** « node/123 », « way/45 » ou « relation/6 » : ce que le serveur rend, revérifié avant d'en faire une adresse. */
const OBJET_OSM = /^(?:node|way|relation)\/\d{1,12}$/

/** La fiche OpenStreetMap d'un point : son objet s'il est connu, sinon ses coordonnées. */
export const lienOsm = (p: Pick<MapPoint, 'osm' | 'lat' | 'lon'>): string =>
  OBJET_OSM.test(p.osm) ? `https://www.openstreetmap.org/${p.osm}` : `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=17/${p.lat}/${p.lon}`

/** « dans Paris », ou « à moins de 1 000 m de Tour Eiffel ». */
export function ouSontLesLieux(e: Pick<PlaceSet, 'mode' | 'radius' | 'zone'>): string {
  return e.mode === 'around' && e.radius !== null ? `à moins de ${new Intl.NumberFormat('fr-FR').format(e.radius)} m de ${e.zone}` : `dans ${e.zone}`
}

/** Le nom de la région de la carte, lu par les lecteurs d'écran. */
export const nomDeLaCarte = (lieu: Place | undefined, ensemble: PlaceSet | undefined): string =>
  ensemble ? `Carte : ${ensemble.label} ${ouSontLesLieux(ensemble)}` : `Carte : ${lieu?.name ?? ''}`

/**
 * Les tuiles du serveur local, lues avec le jeton de session. `surErreur` reçoit le message du serveur à la première tuile
 * refusée (recherche désactivée, OpenStreetMap injoignable).
 */
export class TuilesLocales extends GridLayer {
  private readonly lectures = new WeakMap<HTMLElement, AbortController>()
  private readonly surErreur: (message: string) => void

  constructor(surErreur: (message: string) => void, options?: GridLayerOptions) {
    super(options)
    this.surErreur = surErreur
    this.on('tileunload', (e) => {
      const tuile = (e as TileEvent).tile
      this.lectures.get(tuile)?.abort()
      this.lectures.delete(tuile)
      if (tuile.src.startsWith('blob:')) URL.revokeObjectURL(tuile.src)
    })
  }

  override createTile(coords: Coords, done: DoneCallback): HTMLElement {
    const tuile = document.createElement('img')
    tuile.alt = ''
    tuile.setAttribute('role', 'presentation')
    tuile.decoding = 'async'
    const lecture = new AbortController()
    this.lectures.set(tuile, lecture)
    apiBlob(`/api/map/tile/${coords.z}/${coords.x}/${coords.y}`, lecture.signal)
      .then((image) => {
        if (lecture.signal.aborted) return
        tuile.addEventListener('load', () => done(undefined, tuile), { once: true })
        tuile.addEventListener('error', () => done(new Error('Tuile illisible.'), tuile), { once: true })
        tuile.src = URL.createObjectURL(image)
      })
      .catch((err: unknown) => {
        if (lecture.signal.aborted || estAbandon(err)) return
        this.surErreur(errorMessage(err))
        done(err instanceof Error ? err : new Error(String(err)), tuile)
      })
    return tuile
  }
}

/** Les couleurs des ronds, prises aux jetons de la console sur l'élément de la carte (aucune couleur écrite dans le code). */
function couleursDesLieux(el: HTMLElement): { repos: PathOptions; choisi: PathOptions } {
  const style = getComputedStyle(el)
  const jeton = (nom: string): string => style.getPropertyValue(nom).trim() || style.color
  const commun: PathOptions = { color: jeton('--fond'), opacity: 1, fillOpacity: 1 }
  return { repos: { ...commun, weight: 1.5, fillColor: jeton('--or') }, choisi: { ...commun, weight: 2, fillColor: jeton('--feu') } }
}

interface Props {
  /** Le lieu seul. */
  lieu?: Place
  /** Ou les lieux d'une catégorie dans une zone, avec leurs points. */
  ensemble?: PlaceSet
  points?: MapPoint[]
  choix: Choix | null
  onChoisir(choix: Choix | null): void
}

interface Etat {
  carte: CarteLeaflet
  ronds: CircleMarker[]
  repere: Marker | null
  couleurs: { repos: PathOptions; choisi: PathOptions }
  rayon: number
  /** Le rond mis en avant, pour le rendre au repos au choix suivant. */
  avant: number | null
  /** Le dernier choix sur lequel la carte s'est centrée : un nouveau rendu ne la recentre pas. */
  centre: Choix | null
}

export default function Carte({ lieu, ensemble, points, choix, onChoisir }: Props) {
  const cadre = useRef<HTMLDivElement>(null)
  const leaflet = useRef<HTMLDivElement>(null)
  const etat = useRef<Etat | null>(null)
  const choisir = useRef(onChoisir)
  choisir.current = onChoisir
  const aide = useId()
  const [erreur, setErreur] = useState<string | null>(null)
  const lat = lieu?.lat ?? 0
  const lon = lieu?.lon ?? 0
  const [sud, nord, ouest, est] = lieu?.bbox ?? [lat, lat, lon, lon]

  useEffect(() => {
    const el = leaflet.current
    if (!el) return
    const doigt = window.matchMedia('(pointer: coarse)').matches
    const carte = new CarteLeaflet(el, { attributionControl: false, zoomControl: false, scrollWheelZoom: false, dragging: !doigt, maxZoom: ZOOM_MAX, keyboard: true })
    new Control.Zoom({ zoomInTitle: 'Zoomer', zoomOutTitle: 'Dézoomer' }).addTo(carte)
    new TuilesLocales((message) => setErreur((avant) => avant ?? message), { maxZoom: ZOOM_MAX }).addTo(carte)

    // Active : la molette zoome et, au doigt, un doigt déplace. Le focus qui quitte la carte la rend à la page, sauf s'il reste
    // dans son cadre (ses boutons, la fiche ouverte).
    const activer = (): void => {
      carte.scrollWheelZoom.enable()
      carte.dragging.enable()
    }
    const desactiver = (e: FocusEvent): void => {
      if (e.relatedTarget instanceof Node && (cadre.current ?? el).contains(e.relatedTarget)) return
      carte.scrollWheelZoom.disable()
      if (doigt) carte.dragging.disable()
    }
    el.addEventListener('focusin', activer)
    el.addEventListener('focusout', desactiver)
    // Un clic dans la carte, hors d'un point : elle s'active, et la fiche ouverte se ferme. Le clic d'un point peut remonter
    // jusqu'à la carte (canvas) : il est noté pour ne pas refermer la fiche qu'il vient d'ouvrir.
    let clicDUnPoint: Event | null = null
    const ouvrir = (ev: LeafletMouseEvent, rang: number): void => {
      clicDUnPoint = ev.originalEvent
      activer()
      choisir.current({ rang, centrer: false })
    }
    carte.on('click', (ev: LeafletMouseEvent) => {
      activer()
      if (ev.originalEvent !== clicDUnPoint) choisir.current(null)
    })

    const couleurs = couleursDesLieux(el)
    let ronds: CircleMarker[] = []
    let repere: Marker | null = null
    let boite: LatLngBounds
    if (points) {
      const rendu = new Canvas({ padding: 0.5, tolerance: TOLERANCE })
      ronds = points.map((p, rang) =>
        new CircleMarker([p.lat, p.lon], { ...couleurs.repos, renderer: rendu, radius: rayonDesLieux(points.length), bubblingMouseEvents: false })
          .on('click', (ev: LeafletMouseEvent) => ouvrir(ev, rang))
          .addTo(carte),
      )
      boite = new LatLngBounds(points.map((p) => [p.lat, p.lon] as [number, number]))
    } else {
      repere = new Marker([lat, lon], { icon: new DivIcon({ className: 'carte-repere', html: '', iconSize: [16, 16], iconAnchor: [8, 8] }), keyboard: false, bubblingMouseEvents: false })
        .on('click', (ev: LeafletMouseEvent) => ouvrir(ev, 0))
        .addTo(carte)
      boite = new LatLngBounds([sud, ouest], [nord, est])
    }
    etat.current = { carte, ronds, repere, couleurs, rayon: rayonDesLieux(points?.length ?? 0), avant: null, centre: null }

    // Le cadrage demande la taille de la carte. Sans elle (pas encore mise en page), une vue d'attente, puis le cadrage dès
    // qu'elle en a une. Avec elle, la carte s'ouvre cadrée : aucune tuile n'est demandée pour rien.
    const aSurface = boite.isValid() && (boite.getNorth() > boite.getSouth() || boite.getEast() > boite.getWest())
    let aCadrer = aSurface
    const cadrer = (): boolean => {
      const taille = carte.getSize()
      if (!aCadrer || taille.x === 0 || taille.y === 0) return false
      carte.fitBounds(boite, { maxZoom: ZOOM_MAX_DU_CADRAGE, padding: [24, 24], animate: false })
      aCadrer = false
      return true
    }
    if (!cadrer()) {
      if (points && points.length > 0) carte.setView(boite.getCenter(), aSurface ? ZOOM_D_ATTENTE : ZOOM_DU_POINT, { animate: false })
      else carte.setView([lat, lon], ZOOM_DU_POINT, { animate: false })
    }

    const observateur =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            carte.invalidateSize({ animate: false })
            cadrer()
          })
    observateur?.observe(el)

    return () => {
      observateur?.disconnect()
      el.removeEventListener('focusin', activer)
      el.removeEventListener('focusout', desactiver)
      etat.current = null
      // remove() retire chaque couche : chaque tuile est déchargée, son URL blob: rendue et sa lecture abandonnée.
      carte.remove()
    }
  }, [lat, lon, sud, nord, ouest, est, points])

  // Le point choisi : mis en avant, et la carte centrée sur lui quand le choix vient de la liste ou de « Voir la fiche ».
  useEffect(() => {
    const e = etat.current
    if (!e) return
    const rang = choix?.rang ?? null
    if (e.avant !== null && e.avant !== rang) e.ronds[e.avant]?.setStyle({ ...e.couleurs.repos, radius: e.rayon } as PathOptions)
    if (rang !== null) e.ronds[rang]?.setStyle({ ...e.couleurs.choisi, radius: RAYON_CHOISI } as PathOptions).bringToFront()
    e.avant = rang
    const el = e.repere?.getElement()
    if (el) el.toggleAttribute('data-choisi', rang !== null)
    if (!choix?.centrer || e.centre === choix) return
    e.centre = choix
    const p = points ? points[choix.rang] : lieu
    if (!p) return
    const zoom = points ? Math.max(e.carte.getZoom(), ZOOM_DU_POINT) : e.carte.getZoom()
    e.carte.setView([p.lat, p.lon], zoom, { animate: !reduit() })
  }, [choix, points, lieu])

  let demande: DemandeDeFiche | null = null
  if (choix && ensemble && points) {
    const p = points[choix.rang]
    if (p) demande = { name: p.name, zone: ensemble.zone, osm: OBJET_OSM.test(p.osm) ? p.osm : null, address: p.address, osmUrl: lienOsm(p) }
  } else if (choix && lieu) {
    demande = { name: lieu.name, zone: lieu.city ?? '', osm: lieu.osm && OBJET_OSM.test(lieu.osm) ? lieu.osm : null, address: lieu.address, osmUrl: lieu.osmUrl }
  }

  return (
    <div className="carte">
      <div ref={cadre} className="carte-cadre">
        <div ref={leaflet} className="carte-leaflet" role="region" aria-label={nomDeLaCarte(lieu, ensemble)} aria-describedby={aide} />
        {demande ? <FicheLieu key={`${demande.osm ?? ''}|${demande.name}|${choix?.rang ?? 0}`} demande={demande} onFermer={() => onChoisir(null)} retour={() => leaflet.current} /> : null}
        <p className="carte-attribution">
          ©{' '}
          <a href={ATTRIBUTION_OSM} target="_blank" rel="noopener noreferrer">
            les contributeurs d’OpenStreetMap
          </a>
        </p>
      </div>
      <p id={aide} className="sr">
        {ensemble
          ? 'Flèches pour déplacer la carte, plus et moins pour zoomer. La molette zoome après un clic dans la carte. Un clic sur un point ouvre sa fiche, la liste sous la carte y mène au clavier.'
          : 'Flèches pour déplacer la carte, plus et moins pour zoomer. La molette zoome après un clic dans la carte.'}
      </p>
      {erreur ? (
        <Message issue="echec" word="Échec">
          {frProse(`La carte n’a pas pu se charger. ${erreur}`)}
        </Message>
      ) : null}
    </div>
  )
}
