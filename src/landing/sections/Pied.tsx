/** Pied de la présentation. */
import { Meander } from '@/components/brand.tsx'
import { fr } from '@/lib/format.ts'
import { statique } from '@/services/api.ts'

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
          {/* Page publiée seule : la console n'y est pas, le lien mène à son installation (B-plan 1.6). */}
          {statique() ? <a href="#demarrer">Installer la console</a> : <a href="#console">Ouvrir la console</a>}
        </div>
      </div>
    </footer>
  )
}
