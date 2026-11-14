/**
 * Pied de la présentation (ARB 2.6) : la frise de 12 px (6 cellules, clés entières), la signature `ΠΡΟΜΗΘΕΥΣ` en mono 600
 * --trait-2, l'accès à la console, deux lignes de note. Styles dans ossature.css.
 */
import { Meander } from '@/components/brand.tsx'
import { fr } from '@/lib/format.ts'
import { useConnection } from '@/services/stores.tsx'
import { accesALaConsole } from './Nav.tsx'

export function Pied() {
  const { phase } = useConnection()
  const { href, libelle } = accesALaConsole(phase)
  return (
    <footer className="vue presentation-pied" data-vue="presentation">
      <div className="vue-contenu presentation-pied-contenu">
        <Meander className="presentation-pied-frise" />
        <div className="presentation-pied-tete">
          <p className="presentation-pied-signature" aria-hidden="true">
            ΠΡΟΜΗΘΕΥΣ
          </p>
          <a className="presentation-pied-lien" href={href}>
            {libelle}
          </a>
        </div>
        <p className="presentation-pied-note">{fr('Prométhée, « celui qui pense avant ». IA locale de cybersécurité.')}</p>
        <p className="presentation-pied-note">{fr('Console : TypeScript, React, Node.js · TUI : Python, Textual · Ollama')}</p>
      </div>
    </footer>
  )
}
