/**
 * α, la console web (ARB V7, MVP 2 α) : ses quatre espaces en quatre lignes de registre, chacune une porte vers la console,
 * puis trois garanties. Immobile : le survol des lignes suffit.
 */
import '@/styles/presentation/plateforme.css'
import { ArrowRight } from 'lucide-react'
import { Cell, Register } from '@/components/Register.tsx'
import { Section } from '@/components/Section.tsx'
import { fr } from '@/lib/format.ts'
import { section } from './Nav.tsx'

const ESPACES: readonly { nom: string; texte: string; lien: string; action: string }[] = [
  { nom: 'Tableau de bord', texte: 'L’état d’Ollama, le modèle chargé, le moteur PowerShell, les dernières opérations et les alertes. Tout est mesuré sur la machine.', lien: '#console', action: 'Voir l’état' },
  { nom: 'Terminal', texte: 'PowerShell sous liste blanche. Chaque commande est analysée par le parseur de PowerShell et classée lecture, sensible ou refusée. Ce qui n’est pas refusé s’exécute après ton accord, avec la sortie en direct.', lien: '#console-terminal', action: 'Taper une commande' },
  { nom: 'Cerveau', texte: 'Une conversation avec le modèle local. Quand il veut agir, il propose une commande que tu relis avant de l’exécuter.', lien: '#console-ia', action: 'Poser une question' },
  { nom: 'Audits', texte: 'Huit modules : surface d’attaque, ports autorisés, en-têtes HTTP, TLS, sécurité web, mauvaises configurations, configuration de la machine, analyse de fichiers. Sur cette machine ou une cible que tu as déclarée.', lien: '#console-audits', action: 'Choisir un module' },
]

const GARANTIES: readonly [string, string][] = [
  ['Refus par défaut.', 'Une commande passe seulement si chaque élément est autorisé : commandes, appels de méthode, chemins écrits, cibles réseau.'],
  ['Rien n’est simulé.', 'Sans serveur local, la console affiche qu’elle est déconnectée. Elle n’invente ni sortie ni statistique.'],
  ['Un journal en ajout seul.', 'Les commandes exécutées ou refusées, les audits, les cibles déclarées ou retirées et les changements de réglages y sont écrits.'],
]

export function Plateforme() {
  const s = section('plateforme')
  return (
    <Section
      id={s.id}
      letter={s.lettre}
      name={s.nom}
      word={s.mot}
      title="La console web locale"
      lead={
        <>
          Depuis la version 2, Prométhée a une console dans le navigateur. Elle tourne sur ta machine et, par défaut, n’écoute que sur <span className="t-donnee">127.0.0.1</span>. Comme dans la TUI, le modèle propose, tu valides.
        </>
      }
    >
      <Register columns={1} className="plateforme-espaces">
        {ESPACES.map((e) => (
          <Cell key={e.nom} className="plateforme-espace">
            <h3 className="t-titre-3 plateforme-nom">{e.nom}</h3>
            <p className="plateforme-texte">{fr(e.texte)}</p>
            {/* Le lien couvre la ligne entière (::after) : toute la ligne est la porte, un seul arrêt au clavier. */}
            <a className="plateforme-lien" href={e.lien}>
              {e.action}
              <ArrowRight aria-hidden="true" />
            </a>
          </Cell>
        ))}
      </Register>
      <ul className="plateforme-garanties">
        {GARANTIES.map(([titre, texte]) => (
          <li key={titre} className="plateforme-garantie">
            <strong className="plateforme-garantie-titre">{titre}</strong> {fr(texte)}
          </li>
        ))}
      </ul>
    </Section>
  )
}
