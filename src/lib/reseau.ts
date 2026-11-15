/**
 * L'adresse d'écoute du serveur, telle qu'il la donne dans son état (`server.listen`, status.ts : `${host}:${port}`).
 * Le serveur n'écoute que sur la boucle locale : c'est écrit dans sa configuration (server/config.ts), et relu ici dans l'adresse
 * qu'il donne. Le tableau de bord et les Réglages lisent la même réponse (C-arbitrage-P2-P9 §3).
 */

/**
 * Une adresse de boucle locale, avec ou sans port : 127.x.x.x, localhost, ::1 ou [::1], et 127.x.x.x vu en IPv6 (::ffff:).
 * L'hôte entier est lu, pas son début : « localhost.exemple.fr » ou « 127.exemple.fr » ne sont pas cette machine. Dans le doute,
 * la réponse est non, et la page dit le serveur exposé.
 */
const BOUCLE_LOCALE = /^(?:127(?:\.\d{1,3}){3}|localhost|::1|\[::1\]|::ffff:127(?:\.\d{1,3}){3}|\[::ffff:127(?:\.\d{1,3}){3}\])(?::\d+)?$/i

/** Vrai si le serveur n'écoute que sur cette machine. Faux pour 0.0.0.0, une adresse du réseau local ou un nom d'hôte. */
export function enLocal(listen: string): boolean {
  return BOUCLE_LOCALE.test(listen.trim())
}

/**
 * Les mots de l'écoute dans le pied de l'ossature (UX, B-decisions §34). Ce sont ceux du tableau de bord pour le même état : le
 * mot de sa bande pour l'écoute locale, le titre de sa ligne « À traiter » pour l'écoute exposée. Pas d'adresse dans le mot
 * local : « 127.0.0.1 » serait faux pour [::1] ou localhost.
 */
export const ECOUTE_LOCALE = 'Cette machine seulement'
/** « au réseau » lié par une espace insécable : à 320, « réseau » ne finit pas seul la ligne du pied (recette de clôture du QA). */
export const ECOUTE_EXPOSEE = 'Console ouverte au\u00a0réseau'

/**
 * L'accès depuis le téléphone ouvert (Réglages, Téléphone) : la console reste sur 127.0.0.1 pour ce PC, et répond aussi aux
 * appareils appairés, sur le réseau local, en HTTPS. Un état voulu : pas de marque « à toi ». Le pied de l'ossature et le tableau
 * de bord disent les mêmes mots.
 */
export const ECOUTE_TELEPHONE = 'Ouverte aussi au\u00a0téléphone'

/** « https://192.168.1.19:4318 » devient « 192.168.1.19:4318 » : l'adresse tient dans le pied de l'ossature. */
export const sansSchema = (url: string): string => url.replace(/^https?:\/\//i, '').replace(/\/$/, '')
