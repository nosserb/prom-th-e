/** La TUI en détail : modes de saisie, outils, toutes les commandes et les raccourcis. */
import type { CSSProperties } from 'react'
import { fr } from '@/lib/format.ts'
import { Section } from '../Section.tsx'
import { CommandPalette } from '../widgets/CommandPalette.tsx'
import { ModeSwitcher } from '../widgets/ModeSwitcher.tsx'

export function TuiDetail() {
  return (
    <>
      <Section id="fonctions" kicker="❯" title="Dans la TUI, le premier caractère choisit le mode" lead="La bordure de la zone de saisie prend la couleur du mode.">
        <ModeSwitcher />
        <div className="outils">
          {(
            [
              ['#5fafff', 'PROMETHEE.md · /init · /memoire', 'Une mémoire qu’il relit à chaque message', 'L’équivalent de CLAUDE.md pour Claude Code. Il y a une mémoire globale et une par dossier. /init explore le dossier courant et écrit sa mémoire, que tu valides avant l’écriture.'],
              ['#af87ff', '/agents · @agent-nom', 'Des agents qui travaillent à part', 'Deux sont intégrés. explorateur fouille les fichiers en lecture seule, analyste-logs repère force brute, scans et connexions suspectes et rend un rapport chiffré. Pour en créer un, tu le décris et Prométhée écrit sa définition.'],
              ['#ff9900', '/commandes · $ARGUMENTS', 'Tes propres commandes', 'Un fichier nom.md devient la commande /nom, et $ARGUMENTS y est remplacé par ce que tu tapes après. /rust-cours explique une notion à partir du livre Rust en français. /rust-erreur lance rustc --explain et cherche dans le même livre.'],
              ['#5fd787', '/code', 'Une IA de code qui vérifie avant de conclure', 'Pour écrire, corriger ou expliquer du code, qwen3.5:9b prend la main le temps d’une réponse. Il écrit le code dans un fichier, le compile, le lance, et ne dit pas que ça marche sans l’avoir vu dans une sortie.'],
              ['#5fd7d7', '/reprendre · /compact · Esc Esc', 'Des conversations qu’on reprend', 'Elles sont enregistrées dans Documents\\Promethee\\sessions, et la console web les affiche en lecture seule. prmt -c reprend la dernière. /compact résume la conversation, automatiquement à 80 % du contexte.'],
            ] as const
          ).map(([color, key, title, text]) => (
            <article key={title} className="carte outil revele" style={{ '--c': color } as CSSProperties}>
              <span className="mono">{key}</span>
              <h3>{title}</h3>
              <p>{fr(text)}</p>
            </article>
          ))}
        </div>
      </Section>

      <Section id="commandes" band kicker="/" title="Toutes les commandes de la TUI" lead="Dans le terminal, taper / affiche la liste. Ici aussi : filtre-la au clavier, par nom ou par alias anglais.">
        <div className="commandes">
          <CommandPalette />
          <div className="carte carte-pad touches revele">
            <h3>Raccourcis</h3>
            <ul>
              {(
                [
                  [['Entrée'], 'envoyer'],
                  [['Ctrl', 'J'], 'nouvelle ligne'],
                  [['↑', '↓'], 'historique de tes messages'],
                  [['Shift', 'Tab'], 'mode plan'],
                  [['Esc'], 'interrompre la réponse ou la commande'],
                  [['Esc', 'Esc'], 'revenir à un message précédent'],
                  [['Ctrl', 'O'], 'détail du travail des agents'],
                  [['Ctrl', 'C'], 'copier la sélection, sinon interrompre, deux fois pour quitter'],
                ] as const
              ).map(([keys, text]) => (
                <li key={text}>
                  <span>
                    {keys.map((k, i) => (
                      <kbd key={i}>{k}</kbd>
                    ))}
                  </span>
                  <span>{text}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Section>
    </>
  )
}
