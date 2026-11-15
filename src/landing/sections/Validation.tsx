/**
 * β, la validation de chaque commande dans la TUI (P8 ; MVP 2 β ; UX 4.9 : avant la démo ; RESP 6). La démonstration, puis les
 * neuf règles. En étroit, les trois que la démonstration joue, et le reste replié (tout reste dans le DOM). La règle jouée est
 * marquée (aria-current), les huit autres restent lisibles. Aucune couleur : le niveau se lit dans la démo, en mots.
 * Le chapeau dit les deux garde-fous. Ce que Prométhée propose de lui-même est en tête de la première règle, qui le dit
 * (C-arbitrage-P4-P8 §1).
 */
import '@/styles/presentation/validation.css'
import { useState } from 'react'
import { Section } from '@/components/Section.tsx'
import { Repli } from '@/components/Text.tsx'
import { fr } from '@/lib/format.ts'
import { PermissionDemo, type PermKind } from '../widgets/PermissionDemo.tsx'
import { section } from './Nav.tsx'

/** Les neuf règles. `joue` : la commande de la démonstration qui la montre. */
const REGLES: readonly { titre: string; texte: string; joue?: PermKind }[] = [
  { titre: 'Commande en lecture', texte: 'Prométhée a pour consigne de n’en proposer aucune autre de lui-même. Affichée avec une phrase d’explication et son verdict. « Ne plus demander » vaut pour son nom, jusqu’à la fin de la session.', joue: 'safe' },
  { titre: 'Commande sensible', texte: 'Elle écrit, contacte le réseau ou vient de ta liste personnelle : redemandée à chaque fois, avec ce qu’elle écrit et qui elle contacte.', joue: 'write' },
  { titre: 'Commande qui modifie ou supprime', texte: 'Encadré rouge et avertissement. Une commande destructrice est refusée tant que tu ne l’as pas débloquée avec /permissions autoriser.', joue: 'refused' },
  { titre: 'Cible hors périmètre', texte: 'Un test de ports ou un scan n’est permis que sur cette machine et sur les cibles déclarées avec /perimetre, après attestation.' },
  { titre: 'Création ou modification de fichier', texte: 'Diff en couleur, puis Oui, Oui pour toutes les modifications de la session, ou Non.' },
  { titre: 'Fichier hors de ton dossier utilisateur', texte: 'Signalé en rouge, validation demandée à chaque fois.' },
  { titre: 'Lecture et recherche de fichiers', texte: 'Sans question : c’est de la lecture seule.' },
  { titre: 'Fichier relu ou exécuté plus tard', texte: 'Mémoire PROMETHEE.md, agents, profil PowerShell, dossiers cachés : montrés à chaque fois, même si tu as autorisé toutes les modifications de la session.' },
  { titre: '! commande', texte: 'Tu l’as tapée toi-même : une lecture part directement, une commande sensible demande une confirmation, un refus de la politique vaut aussi pour toi.' },
]

export function Validation() {
  const s = section('validation')
  const [joue, setJoue] = useState<PermKind>('safe')
  return (
    <Section
      id={s.id}
      letter={s.lettre}
      name={s.nom}
      word={s.mot}
      title="Tu valides chaque commande"
      lead={fr(
        'La politique refuse ce qui sort de la liste blanche ou du périmètre, sans te le proposer. Tu tranches ensuite sur la commande exacte.',
      )}
    >
      <div className="validation-grille">
        <PermissionDemo onKind={setJoue} />
        <Repli shown={3} label="règles" className="validation-regles">
          {REGLES.map((r) => (
            <li key={r.titre} className="validation-regle" aria-current={r.joue === joue ? 'true' : undefined}>
              <strong className="validation-regle-titre">{r.titre}</strong>
              <span>{fr(r.texte)}</span>
            </li>
          ))}
        </Repli>
      </div>
    </Section>
  )
}
