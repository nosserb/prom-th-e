/**
 * Une personne a-t-elle déjà agi dans ce document : une touche, ou un appui de la souris, du doigt ou du stylet ? La console ne
 * déplace le focus sur le titre d'une page qu'après un geste (MVT 11). Au premier chargement, il reste au début du document.
 *
 * navigator.userActivation ne suffit pas : un outil d'automatisation l'active sans aucune entrée. Chaque évaluation de
 * Playwright passe pour un geste (userGesture de CDP). Les relevés montraient alors, à la connexion, le focus posé sur le h1
 * avec son anneau, sans qu'aucune touche n'ait été pressée (Visuel, P2 §10). Ce que voit une personne et ce que mesure un
 * script divergeaient.
 *
 * Les écouteurs sont posés à l'import, par App.tsx, avant que la console chargée à la demande n'existe : le clic qui mène de la
 * présentation à la console compte. isTrusted n'est pas lu, car l'application ne fabrique aucun de ces évènements, et jsdom
 * n'en produit pas d'autres.
 */
const TYPES = ['keydown', 'pointerdown'] as const
let vu = false
const noter = (): void => {
  vu = true
}
if (typeof window !== 'undefined') for (const type of TYPES) window.addEventListener(type, noter, { capture: true, passive: true })

/** Un geste a eu lieu dans ce document. */
export const gesteVu = (): boolean => vu

/** Pour les tests : le document repart sans geste. */
export function oublierLeGeste(): void {
  vu = false
}
