/**
 * ζ, les erreurs vues pendant les tests et les contrôles qui les rattrapent (P9 ; ARB V7 ; RESP 6). Immobile : l'argument est
 * une paire de chiffres, avant et après, et deux colonnes côte à côte se comparent mieux que deux images l'une après l'autre.
 *
 * Un tableau (Table), empilé en blocs sous 44 rem de conteneur : l'erreur et ce qui la rattrape, où elle a été vue, avant,
 * après. Une cellule sans mesure reste vide, et ne s'écrit pas en blocs. En étroit (fenêtre sous 37,5 rem, le seuil de Repli),
 * deux contrôles sur dix, les deux mesurés avant et après, puis « Tout afficher (10 contrôles) ». Rien n'est retiré du DOM.
 */
import '@/styles/presentation/controles.css'
import { useId, useState } from 'react'
import { Section } from '@/components/Section.tsx'
import { Table, type Colonne } from '@/components/Table.tsx'
import { fr } from '@/lib/format.ts'
import { SEUILS_FENETRE_REM, useAuMoins } from '@/lib/seuils.ts'
import { CONTROLS, type Control } from '../data.ts'
import { section } from './Nav.tsx'

/** Une mesure : sa valeur seule sous la rubrique du même nom, sinon précédée de son propre nom (« Mesuré »). */
const mesure = (m: Control['before'], rubrique: string) => (m ? <span className="controles-mesure">{m[0] === rubrique ? fr(m[1]) : fr(`${m[0]} : ${m[1]}`)}</span> : null)

const COLONNES: readonly Colonne<Control>[] = [
  {
    key: 'erreur',
    label: 'Erreur',
    render: (c) => (
      <>
        <strong className="controles-titre">{fr(c.title)}</strong>
        <span className="controles-texte">{fr(c.text)}</span>
        {c.sample ? <span className="t-donnee controles-exemple">{fr(c.sample)}</span> : null}
        {c.tag ? <span className="controles-garde">{c.tag}</span> : null}
      </>
    ),
  },
  { key: 'vue', label: 'Vue', render: (c) => c.seen },
  { key: 'avant', label: 'Avant', render: (c) => mesure(c.before, 'Avant') },
  { key: 'apres', label: 'Après', render: (c) => mesure(c.after, 'Après') },
]

export function Controles() {
  const s = section('controles')
  const id = useId()
  const large = useAuMoins(SEUILS_FENETRE_REM.etroit)
  const [ouvert, setOuvert] = useState(false)
  return (
    <Section
      id={s.id}
      letter={s.lettre}
      name={s.nom}
      word={s.mot}
      title="Les erreurs vues pendant les tests, et ce qui les rattrape"
      lead="Chaque contrôle ci-dessous part d’une erreur réelle du modèle dans la TUI. Quand elle a été mesurée, tu as le chiffre avant et après."
    >
      <div id={`${id}-releve`} className="controles-releve" data-plie={!large && !ouvert ? '' : undefined}>
        <Table caption="Les erreurs vues pendant les tests, et ce qui les rattrape" columns={COLONNES} rows={CONTROLS} rowKey={(c) => c.title} stack="44" className="controles-tableau" />
      </div>
      {large ? null : (
        <button type="button" className="controles-plier" aria-expanded={ouvert} aria-controls={`${id}-releve`} onClick={() => setOuvert((o) => !o)}>
          {ouvert ? 'Replier la liste' : `Tout afficher (${CONTROLS.length} contrôles)`}
        </button>
      )}
    </Section>
  )
}
