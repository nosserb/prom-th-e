/**
 * Barre de la présentation (ARB 3.1.1, RESP 6, UX 4.9) : la marque, les neuf sections, l'accès à la console.
 * Une seule liste de liens : en ligne à partir de 75 rem, sous le bouton « Sections » en dessous. « Sections » est un menu à
 * déploiement simple : aria-expanded, liste en `hidden` quand elle est fermée, Échap, clic au-dehors, focus rendu au bouton.
 * Le bouton de la console est en contour (U3) : le feu est dans le hero. En étroit son libellé visible devient « Console »
 * (« Installer » sur la page publiée), son nom accessible ne change pas, et la marque n'y garde que la flamme, le nom restant
 * lu (ossature.css) : à 320 px, la flamme, le nom, « Sections » et « Console » demandent 341 px pour 294 de place.
 */
import { ChevronDown } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FocusEvent } from 'react'
import { Flame } from '@/components/brand.tsx'
import { Button, ButtonLink } from '@/components/Button.tsx'
import { SEUILS_FENETRE_REM, useAuMoins } from '@/lib/seuils.ts'
import { useConnection, type ConnectionPhase } from '@/services/stores.tsx'

export interface SectionDeLaPresentation {
  id: string
  /** Ordinal grec en minuscule (ARB 2.6). */
  lettre: string
  /** Ce que lit un lecteur d'écran à la place de la lettre. */
  nom: string
  /** Le mot de la section : le même dans le menu et dans la marge de la section (UX 4.9). */
  mot: string
}

/** Les neuf sections, dans l'ordre de l'UX (4.9) repris par l'arbitrage (3.4). P8 et P9 prennent ici la lettre et le mot. */
export const SECTIONS: readonly SectionDeLaPresentation[] = [
  { id: 'plateforme', lettre: 'α', nom: 'section 1', mot: 'Console web' },
  { id: 'validation', lettre: 'β', nom: 'section 2', mot: 'Validation' },
  { id: 'demo', lettre: 'γ', nom: 'section 3', mot: 'Démo' },
  { id: 'fonctionnement', lettre: 'δ', nom: 'section 4', mot: 'Fonctionnement' },
  { id: 'modele', lettre: 'ε', nom: 'section 5', mot: 'Modèle' },
  { id: 'controles', lettre: 'ζ', nom: 'section 6', mot: 'Contrôles' },
  { id: 'fonctions', lettre: 'η', nom: 'section 7', mot: 'Modes' },
  { id: 'commandes', lettre: 'θ', nom: 'section 8', mot: 'Commandes' },
  { id: 'demarrer', lettre: 'ι', nom: 'section 9', mot: 'Démarrer' },
]

/** Section par son identifiant, pour la marge des sections (`<Section letter name word>`). */
export function section(id: string): SectionDeLaPresentation {
  const s = SECTIONS.find((x) => x.id === id)
  if (!s) throw new Error(`Section inconnue : ${id}`)
  return s
}

/**
 * Accès à la console depuis la barre et le pied. Page publiée seule : la console n'y est pas, le lien mène à son installation
 * (DEC 9, critère 28). Ailleurs, la console de l'application, qui dit elle-même si le serveur local répond.
 * `court` : le libellé visible de la barre en étroit, contenu dans le nom accessible (WCAG 2.5.3, C-libelles-P7 5).
 */
export function accesALaConsole(phase: ConnectionPhase): { href: string; libelle: string; court: string } {
  if (phase === 'statique') return { href: '#demarrer', libelle: 'Installer la console', court: 'Installer' }
  return { href: '#console', libelle: phase === 'online' ? 'Ouvrir la console' : 'La console', court: 'Console' }
}

function Sections({ courante }: { courante: string | null }) {
  // Fenêtre « ample » (75 rem et plus) : la liste est en ligne, le bouton « Sections » n'existe plus.
  const ample = useAuMoins(SEUILS_FENETRE_REM.large)
  const [ouvert, setOuvert] = useState(false)
  const zone = useRef<HTMLElement>(null)
  const bouton = useRef<HTMLButtonElement>(null)
  const liste = useId()
  const deplie = ouvert && !ample

  useEffect(() => {
    if (!deplie) return
    const touche = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      setOuvert(false)
      bouton.current?.focus({ preventScroll: true })
    }
    const appui = (e: PointerEvent): void => {
      if (!zone.current?.contains(e.target as Node)) setOuvert(false)
    }
    document.addEventListener('keydown', touche)
    document.addEventListener('pointerdown', appui)
    return () => {
      document.removeEventListener('keydown', touche)
      document.removeEventListener('pointerdown', appui)
    }
  }, [deplie])

  // Le focus qui sort du menu au clavier le referme : rien ne reste ouvert derrière lui.
  const sortie = (e: FocusEvent<HTMLElement>): void => {
    if (deplie && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOuvert(false)
  }

  return (
    <nav ref={zone} className="presentation-sections" aria-label="Sections de la présentation" onBlur={sortie}>
      <Button ref={bouton} variant="nu" className="presentation-sections-bouton" aria-expanded={deplie} aria-controls={liste} iconEnd={<ChevronDown aria-hidden="true" />} onClick={() => setOuvert((o) => !o)}>
        Sections
      </Button>
      <ul id={liste} className="presentation-sections-liste" hidden={!ample && !ouvert}>
        {SECTIONS.map((s) => (
          <li key={s.id}>
            <a className="presentation-sections-lien" href={`#${s.id}`} aria-current={courante === s.id ? 'true' : undefined} onClick={() => setOuvert(false)}>
              <span className="presentation-sections-lettre" aria-hidden="true">
                {s.lettre}
              </span>
              {s.mot}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export function Nav({ courante }: { courante: string | null }) {
  const { phase } = useConnection()
  const { href, libelle, court } = accesALaConsole(phase)
  return (
    <header className="vue presentation-barre" data-vue="presentation">
      <div className="vue-contenu presentation-barre-contenu">
        <a className="presentation-marque" href="#accueil">
          <Flame className="presentation-flamme" />
          <span className="presentation-marque-nom">Prométhée</span>
        </a>
        <Sections courante={courante} />
        <ButtonLink variant="contour" className="presentation-console" href={href} aria-label={libelle}>
          <span className="presentation-console-long">{libelle}</span>
          <span className="presentation-console-court" aria-hidden="true">
            {court}
          </span>
        </ButtonLink>
      </div>
    </header>
  )
}
