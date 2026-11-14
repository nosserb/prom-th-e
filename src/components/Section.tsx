/**
 * Partie d'une page de la présentation (B-plan F4 ; ARB T34, U5 et 2.6) : une bande pleine largeur (vue.css), son contenu
 * borné, l'ordinal grec et le mot de la partie, le titre, le chapeau, puis le contenu. L'ordinal et le mot passent en marge à
 * partir de 75 rem de fenêtre, au-dessus du titre en dessous (partie.css). Aucun surtitre : le mot en tient lieu.
 * Les sections de la présentation y passent en P7 à P9 ; d'ici là, elles gardent landing/Section.tsx.
 */
import { useId, type ReactNode } from 'react'
import { Ordinal } from './Text.tsx'

export interface SectionProps {
  id: string
  /** Ordinal grec en minuscule : α à ι pour les sections (ARB 2.6). */
  letter: string
  /** Ce que lit un lecteur d'écran à la place de la lettre (« section 2 »). */
  name: string
  /** Le mot de la partie, en marge avec l'ordinal (« Validation »). */
  word: string
  title: ReactNode
  lead?: ReactNode
  children?: ReactNode
}

export function Section({ id, letter, name, word, title, lead, children }: SectionProps) {
  const titre = useId()
  return (
    <section id={id} className="vue partie" data-vue="presentation" aria-labelledby={titre}>
      <div className="vue-contenu partie-grille">
        <p className="partie-marge">
          <Ordinal letter={letter} name={name} />
          <span className="partie-mot">{word}</span>
        </p>
        <div className="partie-corps">
          <h2 id={titre} className="partie-titre">
            {title}
          </h2>
          {lead ? <p className="partie-chapeau">{lead}</p> : null}
          {children}
        </div>
      </div>
    </section>
  )
}
