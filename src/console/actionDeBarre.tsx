/**
 * La place d'action de la barre haute de l'ossature (P1, RESP 5.1), en forme étroite seulement. Une page y pose son action :
 *
 *   const dansLaBarre = useActionDeBarre()
 *   …
 *   <ActionDeBarre><Button variant="contour" onClick={ouvrirExemples}>Exemples</Button></ActionDeBarre>
 *   {dansLaBarre ? null : <Button …>Exemples</Button>}   // sa place à elle, en large
 *
 * Le bouton est rendu dans le DOM de la barre (portail) mais reste dans l'arbre React de la page : son état, ses gestes et le
 * volet qu'il ouvre sont à elle, et il part avec elle quand la page change. Au clavier, il vient après « Ouvrir le menu » et
 * avant le contenu. En large, et hors de l'ossature (tests, atelier), ActionDeBarre ne rend rien.
 * Une action à la fois : la barre garde le nom de la page, l'action est un bouton court (une icône et un mot au plus).
 */
import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Posée par l'ossature : l'élément de la place d'action, ou null (large, ou barre pas encore montée). */
export const CibleDeLaBarre = createContext<HTMLElement | null>(null)

/** Vrai quand la barre haute offre sa place : la page y met son action et retire la sienne. */
export function useActionDeBarre(): boolean {
  return useContext(CibleDeLaBarre) !== null
}

export function ActionDeBarre({ children }: { children: ReactNode }) {
  const cible = useContext(CibleDeLaBarre)
  return cible ? createPortal(children, cible) : null
}
