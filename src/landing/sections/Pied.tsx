/** Pied de la présentation. */
import { Meander } from '@/components/brand.tsx'
import { fr } from '@/lib/format.ts'

export function Pied() {
  return (
    <footer className="pied">
      <div className="colonne">
        <p className="pied-grec" aria-hidden="true">
          Προμηθεύς
        </p>
        <Meander className="pied-frise" />
        <div className="pied-ligne">
          <span>{fr('Prométhée, « celui qui pense avant ». IA locale de cybersécurité.')}</span>
          <span>Console : TypeScript, React, Node.js · TUI : Python, Textual · Ollama</span>
          <a href="#console">Ouvrir la console</a>
        </div>
      </div>
    </footer>
  )
}
