/**
 * Les demandes de plusieurs lieux : « tous les hôtels de Paris », « les restaurants de Lyon », « une pharmacie près de la
 * cathédrale ». Une liste fixe de catégories les repère dans le texte, sans toucher au classement mesuré du modèle
 * (SEARCH_ROUTER_SYSTEM). « la gare d'Amiens » ou « l'hôtel Lutetia » restent un lieu seul.
 * Contrat : .equipe/recherche/CONTRAT-LIEUX.md.
 */
import type { Place, ZoneSpec } from '../../shared/types.ts'

export interface Category {
  /** Au pluriel, pour la légende : « 1 762 hôtels dans Paris ». */
  label: string
  /** La phrase quand rien n'est trouvé : « Aucun hôtel trouvé ». */
  none: string
  /** Formes au singulier et au pluriel, sans accents ni majuscules, mots séparés par une espace. */
  singular: string[]
  plural: string[]
  /** Le filtre Overpass des objets OpenStreetMap de la catégorie. */
  filter: string
  /** Mots qui, juste après, changent le sens (« parc informatique »). */
  notBefore?: string[]
}

const c = (label: string, none: string, singular: string[], plural: string[], filter: string, notBefore?: string[]): Category => ({ label, none, singular, plural, filter, ...(notBefore ? { notBefore } : {}) })

export const categoryByLabel = (label: string): Category | null => CATEGORIES.find((k) => k.label === label) ?? null

export const CATEGORIES: readonly Category[] = [
  c('hôtels', 'Aucun hôtel trouvé', ['hotel'], ['hotels'], '["tourism"="hotel"]'),
  c('auberges de jeunesse', 'Aucune auberge de jeunesse trouvée', ['auberge de jeunesse'], ['auberges de jeunesse'], '["tourism"="hostel"]'),
  c('campings', 'Aucun camping trouvé', ['camping'], ['campings'], '["tourism"="camp_site"]'),
  c('restaurants', 'Aucun restaurant trouvé', ['restaurant', 'resto'], ['restaurants', 'restos'], '["amenity"="restaurant"]'),
  c('bars', 'Aucun bar trouvé', ['bar', 'pub'], ['bars', 'pubs'], '["amenity"~"^(bar|pub)$"]'),
  c('cafés', 'Aucun café trouvé', ['cafe'], ['cafes'], '["amenity"="cafe"]'),
  c('boulangeries', 'Aucune boulangerie trouvée', ['boulangerie'], ['boulangeries'], '["shop"="bakery"]'),
  c('supermarchés', 'Aucun supermarché trouvé', ['supermarche'], ['supermarches'], '["shop"="supermarket"]'),
  c('pharmacies', 'Aucune pharmacie trouvée', ['pharmacie'], ['pharmacies'], '["amenity"="pharmacy"]'),
  c('hôpitaux', 'Aucun hôpital trouvé', ['hopital'], ['hopitaux'], '["amenity"="hospital"]'),
  c('cliniques', 'Aucune clinique trouvée', ['clinique'], ['cliniques'], '["amenity"="clinic"]'),
  c('médecins', 'Aucun médecin trouvé', ['medecin'], ['medecins'], '["amenity"="doctors"]'),
  c('dentistes', 'Aucun dentiste trouvé', ['dentiste'], ['dentistes'], '["amenity"="dentist"]'),
  c('banques', 'Aucune banque trouvée', ['banque'], ['banques'], '["amenity"="bank"]'),
  c('distributeurs de billets', 'Aucun distributeur de billets trouvé', ['distributeur de billets', 'distributeur'], ['distributeurs de billets', 'distributeurs'], '["amenity"="atm"]'),
  c('stations-service', 'Aucune station-service trouvée', ['station service', 'station essence'], ['stations service', 'stations essence'], '["amenity"="fuel"]'),
  c('bornes de recharge', 'Aucune borne de recharge trouvée', ['borne de recharge'], ['bornes de recharge'], '["amenity"="charging_station"]'),
  c('parkings', 'Aucun parking trouvé', ['parking'], ['parkings'], '["amenity"="parking"]'),
  c('gares', 'Aucune gare trouvée', ['gare'], ['gares'], '["railway"="station"]'),
  c('musées', 'Aucun musée trouvé', ['musee'], ['musees'], '["tourism"="museum"]'),
  c('cinémas', 'Aucun cinéma trouvé', ['cinema'], ['cinemas'], '["amenity"="cinema"]'),
  c('théâtres', 'Aucun théâtre trouvé', ['theatre'], ['theatres'], '["amenity"="theatre"]'),
  c('bibliothèques', 'Aucune bibliothèque trouvée', ['bibliotheque'], ['bibliotheques'], '["amenity"="library"]'),
  c('écoles', 'Aucune école trouvée', ['ecole'], ['ecoles'], '["amenity"="school"]'),
  c('universités', 'Aucune université trouvée', ['universite'], ['universites'], '["amenity"="university"]'),
  c('parcs', 'Aucun parc trouvé', ['parc'], ['parcs'], '["leisure"="park"]', ['informatique', 'informatiques', 'de machines', 'de serveurs', 'de postes', 'reseau', 'materiel']),
  c('salles de sport', 'Aucune salle de sport trouvée', ['salle de sport'], ['salles de sport'], '["leisure"="fitness_centre"]'),
  c('commissariats', 'Aucun commissariat trouvé', ['commissariat', 'gendarmerie'], ['commissariats', 'gendarmeries'], '["amenity"="police"]'),
  c('bureaux de poste', 'Aucun bureau de poste trouvé', ['bureau de poste'], ['bureaux de poste'], '["amenity"="post_office"]'),
  c('mairies', 'Aucune mairie trouvée', ['mairie'], ['mairies'], '["amenity"="townhall"]'),
  c('églises', 'Aucune église trouvée', ['eglise'], ['eglises'], '["amenity"="place_of_worship"]["religion"="christian"]'),
  c('laveries', 'Aucune laverie trouvée', ['laverie'], ['laveries'], '["shop"="laundry"]'),
]

/** Sans accents ni majuscules, apostrophes et tirets changés en espaces : « l'hôtel » donne « l hotel ». */
const norm = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const tokens = (s: string): string[] => (norm(s) ? norm(s).split(' ') : [])

const DEFINITE = new Set(['le', 'la', 'l'])

interface Found {
  category: Category
  plural: boolean
  /** Index du premier mot de la forme trouvée, et du mot qui la suit. */
  start: number
  end: number
}

function find(words: readonly string[]): Found | null {
  for (let i = 0; i < words.length; i++) {
    for (const category of CATEGORIES) {
      // Les formes longues d'abord : « distributeurs de billets » avant « distributeurs »
      const forms = [...category.plural.map((f) => ({ f, plural: true })), ...category.singular.map((f) => ({ f, plural: false }))].sort((a, b) => b.f.length - a.f.length)
      for (const { f, plural } of forms) {
        const parts = f.split(' ')
        if (parts.every((p, k) => words[i + k] === p)) {
          const end = i + parts.length
          const next = words.slice(end, end + 2).join(' ')
          if (category.notBefore?.some((n) => next === n || next.startsWith(`${n} `))) continue
          return { category, plural, start: i, end }
        }
      }
    }
  }
  return null
}

/** Le mot qui suit la catégorie dans le texte d'origine commence par une majuscule : un nom propre (« hôtel Lutetia »). */
function namedAfter(text: string, found: Found): boolean {
  const original = text.replace(/[’']/g, ' ').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const next = original[found.end]
  return next !== undefined && /^\p{Lu}/u.test(next)
}

/**
 * La catégorie d'une demande de plusieurs lieux, ou null pour un lieu seul ou une demande sans lieu.
 * `text` : la demande de l'utilisateur. `query` : la requête du classement, qui porte la catégorie dans une relance
 * (« et à Lyon ? » après « tous les hôtels de Paris » donne « hôtels Lyon »).
 */
export function detectMany(text: string, query: string): Category | null {
  const words = tokens(text)
  const inText = find(words)
  if (inText) {
    if (inText.plural) return inText.category
    // « la gare d'Amiens », « l'hôtel Lutetia » : un lieu précis. « hôtel Lutetia » aussi.
    if (inText.start > 0 && DEFINITE.has(words[inText.start - 1] ?? '')) return null
    if (namedAfter(text, inText)) return null
    return inText.category
  }
  const inQuery = find(tokens(query))
  return inQuery?.plural ? inQuery.category : null
}

/** Mots qui disent ce qu'on veut de la zone, pas la zone elle-même. */
const ANCHOR_NOISE = new Set([
  ...['adresse', 'adresses', 'carte', 'plan', 'itineraire', 'localisation', 'emplacement', 'coordonnees', 'gps', 'trouver', 'situe', 'situes', 'ou', 'acces'],
  ...['tous', 'toutes', 'tout', 'liste', 'quel', 'quels', 'quelle', 'quelles', 'meilleur', 'meilleurs', 'meilleure', 'meilleures', 'top'],
  ...['bon', 'bons', 'bonne', 'bonnes', 'pas', 'cher', 'chers', 'chere', 'cheres', 'ouvert', 'ouverts', 'ouverte', 'ouvertes', 'garde'],
  ...['proche', 'proches', 'pres', 'autour', 'cote', 'alentours', 'proximite', 'loin', 'non', 'avis', 'prix', 'luxe', 'etoiles', 'sympa', 'sympas'],
])

/**
 * Un mot de la catégorie ou de service. « stations-service » compte, mot par mot. Les mots courts des formes (« de »
 * dans « distributeur de billets ») ne comptent pas : « Saint-Jean de Lyon » les garde.
 */
function serviceWord(word: string, category: Category): boolean {
  const forms = new Set([...category.singular, ...category.plural].flatMap((f) => f.split(' ')).filter((p) => p.length > 2))
  const parts = tokens(word)
  return parts.length > 0 && parts.every((p) => forms.has(p) || ANCHOR_NOISE.has(p))
}

/** Mots de liaison retirés aux bords d'une zone : « de la Tour Eiffel » donne « Tour Eiffel ». */
const EDGE = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'a', 'au', 'aux', 'en', 'dans', 'sur', 'pour', 'et', 'vers'])

/** Ce qui reste d'un texte sans la catégorie, les mots de service ni les mots de liaison des bords. */
function withoutCategory(text: string, category: Category): string {
  const kept = text
    .replace(/[’']/g, "' ")
    .split(/\s+/)
    .filter((w) => norm(w) !== '' && !serviceWord(w, category))
  while (kept.length > 0 && EDGE.has(norm(kept[0] ?? ''))) kept.shift()
  while (kept.length > 0 && EDGE.has(norm(kept.at(-1) ?? ''))) kept.pop()
  // La ponctuation n'est retirée qu'aux bords : la virgule de « Saint-Jean de Lyon, Lyon » sert à toPlace
  return kept
    .join(' ')
    .replace(/' /g, "'")
    .replace(/^[\s,.;:!?«»"()]+|[\s,.;:!?«»"()]+$/g, '')
}

/**
 * Où chercher la zone, dans l'ordre : la requête sans la catégorie, le lieu du classement, puis les noms propres de la
 * requête. Une zone sans majuscule n'est retenue que si Photon y trouve une zone administrative (anchorAccepted).
 */
export function anchorCandidates(query: string, place: string | null, category: Category): string[] {
  const proper = query
    .replace(/[’']/g, ' ')
    .split(/\s+/)
    .filter((w) => /^\p{Lu}/u.test(w) && !serviceWord(w, category))
    .join(' ')
  const seen = new Set<string>()
  return [withoutCategory(query, category), place ? withoutCategory(place, category) : '', proper].filter((q) => {
    const key = norm(q)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * La zone trouvée pour un candidat est-elle crédible ? Un nom propre suffit (« Tour Eiffel », « Lyon »). Sans majuscule
 * (le modèle écrit parfois « musées de paris »), il faut une relation OpenStreetMap, une ville ou un quartier :
 * « meilleures écoles de cybersécurité » ne doit pas devenir une carte autour d'un lieu nommé « cybersécurité ».
 */
export function anchorAccepted(candidate: string, found: Place): boolean {
  return /\p{Lu}/u.test(candidate) || (found.osm ?? '').startsWith('relation/')
}

/** Rayon autour d'un lieu sans surface (un bâtiment, une station) : 1 km. */
export const AROUND_RADIUS = 1000
/** Au-delà de cette diagonale, la zone est trop grande pour y lister des lieux (une région, un pays). */
export const MAX_ZONE_KM = 100
/** En dessous, un lieu avec une surface (un parc, un site) se traite comme un point. */
const MIN_AREA_KM = 1.5

/** Diagonale d'une boîte [sud, nord, ouest, est], en kilomètres. */
export function diagonalKm([south, north, west, east]: readonly [number, number, number, number]): number {
  const rad = Math.PI / 180
  const a = Math.sin(((north - south) * rad) / 2) ** 2 + Math.cos(south * rad) * Math.cos(north * rad) * Math.sin(((east - west) * rad) / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)))
}

/**
 * La zone d'un lieu trouvé par Photon : une ville (relation OpenStreetMap) se cherche dans ses limites, un grand chemin
 * fermé dans sa boîte, un bâtiment ou un point dans un rayon de 1 km. null : trop grand (plus de 100 km de diagonale).
 */
export function zoneOf(place: Place): ZoneSpec | null {
  const size = place.bbox ? diagonalKm(place.bbox) : 0
  if (size > MAX_ZONE_KM) return null
  const [type, id] = (place.osm ?? '').split('/')
  if (size >= MIN_AREA_KM && type === 'relation' && id) return { kind: 'area', id: 3_600_000_000 + Number(id), bbox: place.bbox }
  if (size >= MIN_AREA_KM && place.bbox) return { kind: 'bbox', bbox: place.bbox }
  return { kind: 'around', lat: place.lat, lon: place.lon, radius: AROUND_RADIUS }
}
