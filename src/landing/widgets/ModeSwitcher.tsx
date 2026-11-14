/**
 * η, les modes de la zone de saisie de la TUI (P8 ; MVP 2 η ; critère 18 ; ARB 5 : plus de rotation des modes).
 * Le premier caractère choisit le mode, et la démonstration le joue une fois, à l'entrée : la zone attend en « Demande »,
 * `!` est tapé (4 pas), elle passe à « Commande directe » (2 pas), puis l'exemple est tapé en 5 pas. Un clic sur un mode :
 * invite, couleur, ligne d'aide et texte d'un coup, puis l'exemple tapé en 5 pas. Sous `reduce` ou sans
 * IntersectionObserver : « Demande » et son exemple, et un clic montre le mode choisi entier.
 * Les couleurs des modes restent dans le cadre de la TUI : le glyphe de l'invite et la ligne d'aide, en mono, sur son fond.
 * Les choix de mode sont des contrôles de la page, sans couleur. Le texte du mode est en aria-live après un geste seulement.
 */
import '@/styles/presentation/tui.css'
import '@/styles/presentation/tui-detail.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Segmented } from '@/components/Tabs.tsx'
import { fr } from '@/lib/format.ts'
import { MODE_DE_LA_TOUCHE, type ModeTui } from '@/lib/modesTui.ts'
import { PAS_FEU, useReducedMotion } from '@/lib/mouvement.ts'
import { useEntree } from '@/lib/useEntree.ts'
import { useSequence } from '@/lib/useSequence.ts'
import { MODES } from '../data.ts'

/**
 * La ligne d'aide sous la zone de saisie, telle que la TUI l'écrit pour chaque mode (promethee/app/ecran.py, set_hints), et sa
 * couleur. L'agent n'a pas de ligne à lui : la TUI garde l'aide ordinaire.
 */
const AIDES: Record<ModeTui, { texte: string; mode?: ModeTui }> = {
  demande: { texte: '/aide · Shift+Tab plan · Esc interrompre · Ctrl+C ×2 quitter' },
  direct: { texte: '! mode commande : une lecture part directement, le reste te demande une confirmation', mode: 'direct' },
  memoire: { texte: '# mode mémoire : Entrée enregistre cette note (mémoire globale ou du dossier)', mode: 'memoire' },
  plan: { texte: '⏸ mode plan : Prométhée propose un plan sans rien exécuter · Shift+Tab pour quitter', mode: 'plan' },
  agent: { texte: '/aide · Shift+Tab plan · Esc interrompre · Ctrl+C ×2 quitter' },
  code: { texte: '/aide · Shift+Tab plan · Esc interrompre · Ctrl+C ×2 quitter' },
}

const DIRECT = Math.max(0, MODES.findIndex((m) => MODE_DE_LA_TOUCHE[m.key] === 'direct'))

interface Image {
  /** Le mode montré (indice dans MODES). */
  i: number
  texte: string
}

/** L'exemple d'un mode tapé en 5 pas. */
function frappe(i: number): Image[] {
  const exemple = MODES[i]?.example ?? ''
  return [1, 2, 3, 4, 5].map((k) => ({ i, texte: exemple.slice(0, Math.ceil((exemple.length * k) / 5)) }))
}
/** L'entrée : « Demande » vide 4 pas, « Commande directe » vide 2 pas, puis son exemple. */
const ENTREE: readonly Image[] = [{ i: 0, texte: '' }, { i: DIRECT, texte: '' }, ...frappe(DIRECT)]
const PAS_ENTREE = [4 * PAS_FEU, 2 * PAS_FEU, PAS_FEU, PAS_FEU, PAS_FEU, PAS_FEU, 0]
/** Un clic : le mode d'un coup, vide un pas, puis l'exemple. */
const PAS_GESTE = [PAS_FEU, PAS_FEU, PAS_FEU, PAS_FEU, PAS_FEU, 0]

export function ModeSwitcher() {
  const [choisi, setChoisi] = useState(0)
  const [jeu, setJeu] = useState<'entree' | 'geste'>('entree')
  const [parGeste, setParGeste] = useState(false)
  const racine = useRef<HTMLDivElement>(null)
  const reduce = useReducedMotion()
  const anime = !reduce && typeof IntersectionObserver === 'function'

  const images = useMemo(() => (jeu === 'entree' ? ENTREE : [{ i: choisi, texte: '' }, ...frappe(choisi)]), [jeu, choisi])
  const { index, etat, jouer } = useSequence(jeu === 'entree' ? PAS_ENTREE : PAS_GESTE, racine)
  const entree = useEntree(racine, 'modes')
  useEffect(() => {
    if (entree && etat === 'avant' && jeu === 'entree') {
      setChoisi(DIRECT)
      jouer()
    }
  }, [entree, etat, jeu, jouer])

  // Avant l'entrée : « Demande », zone vide. Pendant : l'image du moment. Ensuite, ou sans mouvement : le mode choisi, entier.
  const fin: Image = { i: choisi, texte: MODES[choisi]?.example ?? '' }
  const image: Image = !anime ? fin : etat === 'avant' ? (ENTREE[0] ?? fin) : etat === 'joue' ? (images[index] ?? fin) : fin
  const m = MODES[image.i] ?? MODES[0]
  const mode = (m && MODE_DE_LA_TOUCHE[m.key]) ?? 'demande'
  const aide = AIDES[mode]
  if (!m) return null

  const choisir = (valeur: string): void => {
    const i = MODES.findIndex((x) => MODE_DE_LA_TOUCHE[x.key] === valeur)
    if (i < 0) return
    setParGeste(true)
    setJeu('geste')
    setChoisi(i)
    if (anime) jouer()
  }

  return (
    <div className="modes-demo" ref={racine}>
      <Segmented
        label="Modes de la zone de saisie"
        value={mode}
        onChange={choisir}
        options={MODES.map((x) => ({ value: MODE_DE_LA_TOUCHE[x.key] ?? 'demande', label: x.label }))}
        className="modes-choix"
      />
      <div className="tui-cadre modes-cadre" data-cadre="tui">
        <div className="tui-boite">
          {/* Le mode plan garde l'invite orange de la TUI : seule sa ligne d'aide change de couleur (promethee/textes.py). */}
          <b className="tui-car" data-mode={mode === 'plan' ? 'demande' : mode}>
            {m.char}
          </b>
          <span>
            {image.texte}
            <span className="tui-curseur" />
          </span>
        </div>
        <p className="tui-aide" data-mode={aide.mode}>
          {aide.texte}
        </p>
      </div>
      {/* Les cinq textes dans la même case : le plus haut fixe la hauteur, le changement de mode ne pousse pas la page. Les
          textes cachés le sont aussi pour un lecteur d'écran (visibility). Après un geste, le nom du mode est annoncé. */}
      <div className="modes-textes">
        {MODES.map((x, i) => (
          <p key={x.key} className="modes-texte" data-etat={i === image.i ? 'montre' : undefined}>
            {fr(x.text)}
          </p>
        ))}
      </div>
      <p className="sr" aria-live="polite">
        {parGeste ? m.label : ''}
      </p>
    </div>
  )
}
