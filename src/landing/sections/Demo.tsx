/**
 * γ, la TUI en démo (P8 ; MVP 2 γ). Le chapeau dit, au-dessus du cadre, que la démo est reconstituée et que ses sorties sont
 * des exemples : rien ne s'exécute dans la page.
 */
import { Section } from '@/components/Section.tsx'
import { fr } from '@/lib/format.ts'
import { DemoTerminal } from '../DemoTerminal.tsx'
import { section } from './Nav.tsx'

export function Demo() {
  const s = section('demo')
  return (
    <Section
      id={s.id}
      letter={s.lettre}
      name={s.nom}
      word={s.mot}
      title="La TUI, telle qu’elle s’affiche"
      lead={fr('Démo reconstituée du terminal : l’interface, les commandes proposées et les messages sont ceux de Prométhée, les sorties sont des exemples. La deuxième reprend un vrai exercice Rust fait avec lui.')}
    >
      <DemoTerminal />
    </Section>
  )
}
