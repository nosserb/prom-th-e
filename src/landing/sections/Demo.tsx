/** Démo reconstituée de la TUI. */
import { DemoTerminal } from '../DemoTerminal.tsx'
import { Section } from '../Section.tsx'

export function Demo() {
  return (
    <Section id="demo" band kicker="prmt" title="La TUI, telle qu’elle s’affiche" lead="Démo reconstituée du terminal : l’interface, les commandes proposées et les messages sont ceux de Prométhée, les sorties sont des exemples. La deuxième reprend un vrai exercice Rust fait avec lui.">
      <DemoTerminal />
    </Section>
  )
}
