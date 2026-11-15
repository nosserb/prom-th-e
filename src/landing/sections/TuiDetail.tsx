/**
 * η et θ, la TUI en détail (P8 ; MVP 2 η et θ ; critère 18 ; RESP 6). Ancres `fonctions` et `commandes` conservées.
 * η, « Modes » : le premier caractère choisit le mode (ModeSwitcher), puis les raccourcis du clavier.
 * θ, « Commandes » : les cinq outils de la TUI, puis la palette de ses commandes (CommandPalette).
 * Aucune couleur de mode hors du cadre de la TUI : plus de liseré ni de clé colorée sur les outils. Les listes longues se
 * replient en étroit (CD, C-arbitrage-P8) : deux raccourcis et un outil montrés, « Tout afficher » juste dessous. Tout reste
 * dans le DOM.
 */
import '@/styles/presentation/tui-detail.css'
import { Kbd } from '@/components/Code.tsx'
import { Section } from '@/components/Section.tsx'
import { Repli } from '@/components/Text.tsx'
import { fr } from '@/lib/format.ts'
import { CommandPalette } from '../widgets/CommandPalette.tsx'
import { ModeSwitcher } from '../widgets/ModeSwitcher.tsx'
import { section } from './Nav.tsx'

const RACCOURCIS: readonly (readonly [readonly string[], string])[] = [
  [['Entrée'], 'envoyer'],
  [['Ctrl', 'J'], 'nouvelle ligne'],
  [['↑', '↓'], 'historique de tes messages'],
  [['Shift', 'Tab'], 'mode plan'],
  [['Esc'], 'interrompre la réponse ou la commande'],
  [['Esc', 'Esc'], 'revenir à un message précédent'],
  [['Ctrl', 'O'], 'détail du travail des agents'],
  [['Ctrl', 'C'], 'copier la sélection, sinon interrompre, deux fois pour quitter'],
]

/** Les outils de la TUI : ce qu'on tape, ce que c'est, ce que ça fait. */
const OUTILS: readonly (readonly [string, string, string])[] = [
  ['PROMETHEE.md · /init · /memoire', 'Une mémoire qu’il relit à chaque message', 'L’équivalent de CLAUDE.md pour Claude Code. Il y a une mémoire globale et une par dossier. /init explore le dossier courant et écrit sa mémoire, que tu valides avant l’écriture.'],
  ['/agents · @agent-nom', 'Des agents qui travaillent à part', 'Deux sont intégrés. explorateur fouille les fichiers en lecture seule, analyste-logs repère la force brute, les scans et les connexions suspectes, et rend un rapport chiffré. Pour en créer un, tu le décris et Prométhée écrit sa définition.'],
  ['/commandes · $ARGUMENTS', 'Tes propres commandes', 'Un fichier nom.md devient la commande /nom, et $ARGUMENTS y est remplacé par ce que tu tapes après. /rust-cours explique une notion à partir du livre Rust en français. /rust-erreur lance rustc --explain et cherche dans le même livre.'],
  ['/code', 'Une IA de code qui vérifie avant de conclure', 'Pour écrire, corriger ou expliquer du code, qwen3.5:9b prend la main le temps d’une réponse. Il écrit le code dans un fichier, le compile et le lance. Un succès annoncé après un échec lui est renvoyé, puis signalé.'],
  ['/reprendre · /compact · Esc Esc', 'Des conversations qu’on reprend', 'Elles sont enregistrées dans Documents\\Promethee\\sessions, et la console web les affiche en lecture seule. prmt -c reprend la dernière. /compact résume la conversation, automatiquement à 80 % du contexte.'],
]

export function TuiDetail() {
  const modes = section('fonctions')
  const commandes = section('commandes')
  return (
    <>
      <Section id={modes.id} letter={modes.lettre} name={modes.nom} word={modes.mot} title="Dans la TUI, le premier caractère choisit le mode">
        <div className="modes-section">
          <ModeSwitcher />
          <div className="modes-raccourcis">
            <h3 className="t-titre-3 modes-raccourcis-titre">Raccourcis</h3>
            <Repli shown={2} label="raccourcis" className="modes-raccourcis-liste">
              {RACCOURCIS.map(([touches, texte]) => (
                <li key={texte} className="modes-raccourci">
                  <span className="modes-raccourci-ligne">
                    <span className="modes-touches">
                      {touches.map((t, i) => (
                        <Kbd key={i}>{t}</Kbd>
                      ))}
                    </span>
                    <span>{texte}</span>
                  </span>
                </li>
              ))}
            </Repli>
          </div>
        </div>
      </Section>

      <Section id={commandes.id} letter={commandes.lettre} name={commandes.nom} word={commandes.mot} title="Toutes les commandes de la TUI" lead={fr('Dans le terminal, taper / affiche la liste. Ici aussi : filtre-la au clavier, par nom ou par alias anglais.')}>
        <Repli shown={1} label="outils" className="commandes-outils">
          {OUTILS.map(([cles, titre, texte]) => (
            <li key={titre} className="commandes-outil">
              <h3 className="t-titre-3 commandes-outil-titre">{titre}</h3>
              <p className="t-donnee commandes-outil-cles">{cles}</p>
              <p className="commandes-outil-texte">{fr(texte)}</p>
            </li>
          ))}
        </Repli>
        <CommandPalette />
      </Section>
    </>
  )
}
