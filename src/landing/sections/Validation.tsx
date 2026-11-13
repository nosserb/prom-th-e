/** La validation de chaque commande dans la TUI, et ses règles. */
import { fr } from '@/lib/format.ts'
import { Section } from '../Section.tsx'
import { PermissionDemo } from '../widgets/PermissionDemo.tsx'

export function Validation() {
  return (
    <Section id="validation" band kicker="executer_commande" title="Tu valides chaque commande" lead="Deux garde-fous se suivent. La politique d’abord : chaque commande est analysée sans être exécutée, et ce qui sort de la liste blanche ou du périmètre est refusé sans t’être proposé. Ta validation ensuite : Prométhée ne te demande pas de confirmation par écrit, il propose la commande exacte et c’est toi qui tranches. De sa propre initiative, il s’en tient aux commandes en lecture seule.">
      <div className="validation">
        <PermissionDemo />
        <ul className="regles revele">
          {(
            [
              ['var(--ok)', 'Commande en lecture', 'Affichée avec une phrase d’explication et son verdict. « Ne plus demander » vaut pour son nom, jusqu’à la fin de la session.'],
              ['var(--alerte)', 'Commande sensible', 'Elle écrit, contacte le réseau ou vient de ta liste personnelle : redemandée à chaque fois, avec ce qu’elle écrit et qui elle contacte.'],
              ['var(--danger)', 'Commande qui modifie ou supprime', 'Encadré rouge et avertissement. Une commande destructrice est refusée tant que tu ne l’as pas débloquée avec /permissions autoriser.'],
              ['var(--danger)', 'Cible hors périmètre', 'Un test de ports ou un scan n’est permis que sur cette machine et sur les cibles déclarées avec /perimetre, après attestation.'],
              ['var(--ambre)', 'Création ou modification de fichier', 'Diff en couleur, puis Oui, Oui pour toute la session, ou Non.'],
              ['var(--danger)', 'Fichier hors de ton dossier utilisateur', 'Signalé en rouge, validation demandée à chaque fois.'],
              ['var(--ok)', 'Lecture et recherche de fichiers', 'Sans question : c’est de la lecture seule.'],
              ['var(--danger)', 'Fichier relu ou exécuté plus tard', 'Mémoire PROMETHEE.md, agents, profil PowerShell, dossiers cachés : montrés à chaque fois, même après « Oui pour toute la session ».'],
              ['#ff5fd7', '! commande', 'Tu l’as tapée toi-même : une lecture part directement, une commande sensible demande une confirmation, un refus de la politique vaut aussi pour toi.'],
            ] as const
          ).map(([color, title, text]) => (
            <li key={title}>
              <i style={{ background: color }} />
              <div>
                <b>{title}</b>
                <span>{fr(text)}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  )
}
