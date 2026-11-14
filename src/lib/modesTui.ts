/**
 * Les modes de la TUI, nommés par leur rôle (CD : C-jetons-tui). Les données ne portent aucune couleur : un élément pose
 * `data-mode` avec ce nom, et la feuille de la TUI le traduit en jeton, dans un cadre (`data-cadre="tui"`) : `demande` en
 * --tui-accent, les autres en --tui-<mode>.
 */
export type ModeTui = 'demande' | 'direct' | 'memoire' | 'plan' | 'agent' | 'code'

/** Le mode d'une entrée de MODES (landing/data.ts), par sa touche, son identifiant. */
export const MODE_DE_LA_TOUCHE: Readonly<Record<string, ModeTui>> = {
  '❯': 'demande',
  '!': 'direct',
  '#': 'memoire',
  '⇧⇥': 'plan',
  '@': 'agent',
}
