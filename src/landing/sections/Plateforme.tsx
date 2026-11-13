/** La console web locale : ses quatre espaces et ses trois garanties. */
import { ArrowRight, Brain, LayoutDashboard, Radar, SquareTerminal } from 'lucide-react'
import type { CSSProperties } from 'react'
import { glow } from '@/components/ui.tsx'
import { fr } from '@/lib/format.ts'
import { Section } from '../Section.tsx'

const PLATFORM: readonly { Icon: typeof Brain; title: string; text: string; link: string; cta: string }[] = [
  { Icon: LayoutDashboard, title: 'Tableau de bord', text: 'L’état d’Ollama, le modèle chargé, le moteur PowerShell, les dernières opérations et les alertes. Tout est mesuré sur la machine.', link: '#console', cta: 'Voir l’état' },
  { Icon: SquareTerminal, title: 'Terminal', text: 'PowerShell sous liste blanche. Chaque commande est analysée par le parseur de PowerShell, classée lecture, sensible ou refusée, puis exécutée après ton accord, avec la sortie en direct.', link: '#console-terminal', cta: 'Taper une commande' },
  { Icon: Brain, title: 'Cerveau', text: 'Une conversation avec le modèle local. Quand il veut agir, il propose une commande que tu relis avant de l’exécuter.', link: '#console-ia', cta: 'Poser une question' },
  { Icon: Radar, title: 'Audits', text: 'Huit modules : surface d’attaque, ports, en-têtes HTTP, TLS, application web, fichiers exposés, configuration Windows, fichiers locaux. Uniquement sur des cibles que tu as déclarées.', link: '#console-audits', cta: 'Choisir un module' },
]

export function Plateforme() {
  return (
    <Section id="plateforme" kicker="npm start" title="La console web locale" lead="Depuis la version 2, Prométhée a une console dans le navigateur. Elle tourne sur ta machine, n’écoute que sur 127.0.0.1, et suit le même principe que la TUI : le modèle propose, tu valides. Les deux interfaces partagent la même liste blanche, le même périmètre et un journal commun.">
      <div className="atouts">
        {PLATFORM.map((p, i) => (
          <a key={p.title} className="carte carte-reflet carte-survol lueur atout revele" href={p.link} onPointerMove={glow} style={{ '--i': i } as CSSProperties}>
            <span className="atout-ico">
              <p.Icon size={20} />
            </span>
            <h3>{p.title}</h3>
            <p>{fr(p.text)}</p>
            <span className="atout-lien">
              {p.cta} <ArrowRight size={15} />
            </span>
          </a>
        ))}
      </div>
      <ul className="garanties revele">
        <li>
          <b>Refus par défaut.</b> {fr('Une commande passe seulement si chaque élément est dans la liste blanche : commandes, appels de méthode, chemins écrits.')}
        </li>
        <li>
          <b>Rien n’est simulé.</b> {fr('Sans serveur local, la console affiche qu’elle est déconnectée. Elle n’invente ni sortie ni statistique.')}
        </li>
        <li>
          <b>Tout est tracé.</b> {fr('Commandes exécutées ou refusées, audits, cibles déclarées : chaque action est écrite dans un journal en ajout seul.')}
        </li>
      </ul>
    </Section>
  )
}
