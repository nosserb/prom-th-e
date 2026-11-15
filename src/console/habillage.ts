/**
 * Ce qui reste au-dessus du contenu de la console, quoi qu'il arrive : la barre haute en étroit (0 en large), puis la réserve des
 * erreurs de la pile, marge comprise (--ossature-pile, la marge haute du contenu, ossature.css). Les passagères n'en sont pas :
 * elles passent par-dessus le contenu sans rien réserver (CD, arbitrage P6-2 §1).
 * Le budget de ce qui colle le lit (Journal, Réglages) au lieu de la marge de défilement de la racine, qui compte toute la pile :
 * une passagère qui arrive ne fait ni coller ni décoller une barre, et rien ne bouge.
 * Lu dans la mise en page : la hauteur de la barre et la marge calculée du contenu, en px.
 */
export function hauteurDeLHabillage(): number {
  const barre = document.querySelector<HTMLElement>('.ossature-barre')?.getBoundingClientRect().height ?? 0
  const contenu = document.querySelector<HTMLElement>('.ossature-contenu')
  const reserve = contenu ? Number.parseFloat(getComputedStyle(contenu).paddingBlockStart) || 0 : 0
  return barre + reserve
}

/** Les attributs de la racine qui changent ce qui est au-dessus : un observateur de la racine les suit (Toasts, Overlay.tsx). */
export const ATTRIBUTS_DE_L_HABILLAGE = ['data-notifications-erreurs', 'style'] as const
