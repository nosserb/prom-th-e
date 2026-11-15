/**
 * La carte d'un lieu trouvé par la recherche web (.equipe/recherche/CONTRAT.md §5). Leaflet, chargé à la demande par recherche.tsx.
 *
 * Les tuiles d'OpenStreetMap passent par le serveur local, GET /api/map/tile/z/x/y, qui demande le jeton de session comme toute
 * l'API : une balise <img src> ne peut pas le joindre. Chaque tuile est lue par fetch (apiBlob), posée en URL blob: (la CSP admet
 * img-src blob:), et l'URL est rendue quand Leaflet décharge la tuile. Une lecture en vol est abandonnée avec elle.
 * Le repère est un carré d'or dessiné en CSS (divIcon, carte.css) : les icônes PNG de Leaflet ne passent ni par Vite ni par la CSP.
 * Cadrage : la boîte du lieu [sud, nord, ouest, est] quand elle a une surface, sinon le point au zoom 16.
 * La molette ne zoome qu'une fois la carte activée (un clic, un appui ou le focus dans la carte) : avant, elle fait défiler le
 * fil. Au doigt, un doigt fait défiler la page et deux déplacent et zooment, jusqu'à un appui dans la carte. Au clavier : Tab
 * jusqu'à la carte, les flèches la déplacent, + et - zooment, comme les deux boutons.
 * L'attribution d'OpenStreetMap est obligatoire : elle reste visible dans le coin de la carte, avec le lien vers ses droits.
 */
import { Control, GridLayer, Map as CarteLeaflet, Marker, DivIcon, LatLngBounds, type Coords, type DoneCallback, type GridLayerOptions, type TileEvent } from 'leaflet'
import { useEffect, useId, useRef, useState } from 'react'
import type { Place } from '@shared/types.ts'
import { Message } from '@/components/Message.tsx'
import { frProse } from '@/lib/litteraux.ts'
import { apiBlob, errorMessage } from '@/services/api.ts'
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

const estAbandon = (err: unknown): boolean => err instanceof DOMException && err.name === 'AbortError'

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

export default function Carte({ lieu }: { lieu: Place }) {
  const cadre = useRef<HTMLDivElement>(null)
  const aide = useId()
  const [erreur, setErreur] = useState<string | null>(null)
  const { lat, lon, bbox } = lieu
  const [sud, nord, ouest, est] = bbox ?? [lat, lat, lon, lon]

  useEffect(() => {
    const el = cadre.current
    if (!el) return
    const doigt = window.matchMedia('(pointer: coarse)').matches
    const carte = new CarteLeaflet(el, { attributionControl: false, zoomControl: false, scrollWheelZoom: false, dragging: !doigt, maxZoom: ZOOM_MAX, keyboard: true })
    new Control.Zoom({ zoomInTitle: 'Zoomer', zoomOutTitle: 'Dézoomer' }).addTo(carte)
    new TuilesLocales((message) => setErreur((avant) => avant ?? message), { maxZoom: ZOOM_MAX }).addTo(carte)
    new Marker([lat, lon], { icon: new DivIcon({ className: 'carte-repere', html: '', iconSize: [16, 16], iconAnchor: [8, 8] }), interactive: false, keyboard: false }).addTo(carte)

    // Le cadrage demande la taille de la carte. Sans elle (pas encore mise en page), le point au zoom 16, puis le cadrage dès
    // qu'elle en a une. Avec elle, la carte s'ouvre cadrée : aucune tuile du zoom 16 n'est demandée pour rien.
    let aCadrer = nord > sud && est > ouest
    const cadrer = (): boolean => {
      const taille = carte.getSize()
      if (!aCadrer || taille.x === 0 || taille.y === 0) return false
      carte.fitBounds(new LatLngBounds([sud, ouest], [nord, est]), { maxZoom: ZOOM_MAX_DU_CADRAGE, padding: [24, 24], animate: false })
      aCadrer = false
      return true
    }
    if (!cadrer()) carte.setView([lat, lon], ZOOM_DU_POINT, { animate: false })

    // Active : la molette zoome et, au doigt, un doigt déplace. Le focus qui quitte la carte (et ses boutons) la rend à la page.
    const activer = (): void => {
      carte.scrollWheelZoom.enable()
      carte.dragging.enable()
    }
    const desactiver = (e: FocusEvent): void => {
      if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return
      carte.scrollWheelZoom.disable()
      if (doigt) carte.dragging.disable()
    }
    el.addEventListener('focusin', activer)
    el.addEventListener('focusout', desactiver)
    carte.on('click', activer)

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
      // remove() retire chaque couche : chaque tuile est déchargée, son URL blob: rendue et sa lecture abandonnée.
      carte.remove()
    }
  }, [lat, lon, sud, nord, ouest, est])

  return (
    <div className="carte">
      <div className="carte-cadre">
        <div ref={cadre} className="carte-leaflet" role="region" aria-label={`Carte : ${lieu.name}`} aria-describedby={aide} />
        <p className="carte-attribution">
          ©{' '}
          <a href={ATTRIBUTION_OSM} target="_blank" rel="noopener noreferrer">
            les contributeurs d’OpenStreetMap
          </a>
        </p>
      </div>
      <p id={aide} className="sr">
        Flèches pour déplacer la carte, plus et moins pour zoomer. La molette zoome après un clic dans la carte.
      </p>
      {erreur ? (
        <Message issue="echec" word="Échec">
          {frProse(`La carte n’a pas pu se charger. ${erreur}`)}
        </Message>
      ) : null}
    </div>
  )
}
