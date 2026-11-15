/**
 * γ, la TUI en démo (P8 ; MVP 2 γ). Le chapeau dit, au-dessus du cadre, que la démo est reconstituée, que rien ne s'exécute
 * et que ses sorties sont des exemples (texte de l'UX, C-libelles-P8 §2). La phrase sur l'exercice Rust est sous son onglet.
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
      lead={fr('Démo reconstituée : rien ne s’exécute, les sorties sont des exemples.')}
    >
      <DemoTerminal />
    </Section>
  )
}
