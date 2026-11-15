/**
 * Adresses venues de la recherche web (sources de SearXNG, fiche OpenStreetMap d'un lieu). Le serveur ne garde que http et https
 * (server/search/searxng.ts) : l'interface le revérifie avant d'en faire un lien.
 */

/** Une adresse qu'un lien peut ouvrir : http ou https, sans blanc. */
export const adresseWeb = (url: string): boolean => /^https?:\/\/\S+$/i.test(url)

/** Le domaine lisible d'une adresse, sans « www. » : « lemonde.fr ». L'adresse telle quelle si elle ne se lit pas. */
export function domaine(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '') || url
  } catch {
    return url
  }
}
