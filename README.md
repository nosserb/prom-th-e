# Prométhée

IA locale de cybersécurité. Le modèle tourne sur ta machine avec Ollama, propose des commandes PowerShell, et rien ne s'exécute sans ton accord.

Ce dépôt contient la **console web locale** (version 2) et sa page de présentation. La TUI `prmt` (Python, Textual) vit à part dans `ollama/promethee`. Les deux interfaces partagent le modèle, la liste blanche, le périmètre réseau et un journal que chacune sait lire : la politique est écrite une fois, ici, et la TUI l'interroge.

## Démarrer

Prérequis : Windows, Node.js 24 ou plus, [Ollama](https://ollama.com) avec au moins un modèle installé. PowerShell 5.1 est déjà dans Windows.

```powershell
npm install
npm run build
npm start
```

Ouvre ensuite `http://127.0.0.1:4317`. Le serveur n'écoute que sur la boucle locale : il est inaccessible depuis le réseau.

Pendant le développement, `npm run dev` lance le serveur (relancé à chaque modification) et Vite sur `http://127.0.0.1:5173`.

## Relier la TUI

À chaque démarrage, le serveur écrit `Documents\Promethee\plateforme.json` : la TUI y lit où trouver Node, le pont de politique et les données communes. `npm run lier` écrit ce fichier sans démarrer le serveur.

Le pont (`server/cli/pont.ts`) est un petit programme que la TUI lance elle-même. Il analyse une commande et rend un verdict, sans jamais l'exécuter. La console n'a donc pas besoin de tourner pour que la TUI applique la politique.

## Ce que fait la console

| Page | Contenu |
|---|---|
| Tableau de bord | État d'Ollama, modèle chargé, moteur PowerShell, politique, commandes sur 14 jours, alertes, état des audits, dernières opérations. Tout est mesuré, rien n'est simulé. |
| Terminal | PowerShell sous liste blanche : analyse, verdict (lecture, sensible, refusée), confirmation, exécution réelle, sortie en direct, annulation. |
| Cerveau | Conversation avec le modèle local. Il propose des commandes, tu les relis et tu décides. Les sessions de la TUI sont visibles en lecture seule. |
| Audits | Huit modules : surface d'attaque, ports, en-têtes HTTP, TLS, application web, fichiers exposés, configuration Windows, fichiers locaux. Les modules réseau refusent toute cible absente du périmètre déclaré. |
| Rapports | Constats ouverts par gravité, historique des audits, export Markdown. |
| Journal | Chaque commande exécutée ou refusée, audit, réponse du modèle, cible déclarée, changement de réglage. Les actions faites dans la TUI y figurent aussi, marquées TUI. Export JSONL. |
| Réglages | Modèle, adresse d'Ollama, délais, mode de langage contraint, dossiers autorisés, liste blanche. |

Sans serveur local, la console affiche qu'elle est déconnectée. Elle n'invente ni sortie ni statistique.

## Sécurité, en bref

- **Refus par défaut.** Une commande passe seulement si chaque élément de son arbre syntaxique est autorisé : commandes, appels de méthode, types, redirections, chemins écrits.
- **Analyse par PowerShell lui-même.** La commande est découpée par le parseur de PowerShell (sans être exécutée), pas par des expressions régulières.
- **Confirmation humaine côté serveur.** Un ticket à usage unique est délivré à la prévisualisation et exigé pour exécuter. Le modèle ne peut que proposer.
- **Périmètre.** Écritures limitées aux dossiers autorisés, tests de ports limités aux cibles déclarées avec attestation.
- **API fermée.** Boucle locale uniquement, contrôle de l'hôte et de l'origine, jeton de session.

Le détail, les limites connues et le modèle de menace sont dans [docs/SECURITE.md](docs/SECURITE.md).

## Tests

```powershell
npm test            # 199 tests : politique, pont de la TUI, moteur réel, audits, API, interface
npm run test:e2e    # 10 parcours dans Chrome, avec le vrai serveur et le vrai PowerShell
npm run verify      # types + tests + parcours
```

Les tests de la politique s'appuient sur de vraies analyses PowerShell enregistrées (`tests/server/fixtures`). Après avoir ajouté un cas dans `tests/server/cases.ts`, relance `node scripts/fixtures.ts` sous Windows.

Le parcours du cerveau n'est joué que si Ollama répond avec un modèle qui gère les outils.

## Organisation

```
shared/    contrats partagés : types, validation des entrées (zod)
server/    serveur local (Node, TypeScript exécuté tel quel)
  engine/    analyse, liste blanche, politique, exécution PowerShell
  cli/       pont de politique lancé par la TUI
  brain/     fournisseur de modèles (Ollama), conversations, propositions
  audits/    modules d'audit, périmètre, historique, rapports
  http/      routeur, garde de l'API, fichiers de l'interface
src/       interface (React, Vite)
  console/   pages de la console
  landing/   page de présentation
  components/ styles/ lib/ services/
tests/     server (Vitest), ui (Vitest + Testing Library), e2e (Playwright)
scripts/   dev, captures d'écran, jeux d'essai, essai de la politique
reference/ vitrine statique v1, conservée telle quelle
docs/      analyse et architecture, sécurité
```

## Outils

- `node scripts/essai-politique.ts "Get-Process | Stop-Process"` : affiche le verdict de la politique pour une commande, sans rien exécuter.
- `node scripts/captures.ts captures 1440` : capture chaque page dans Chrome et signale les erreurs de console et les débordements.
- `node scripts/fixtures.ts` : réenregistre les analyses PowerShell des cas de test.
- `node scripts/captures-demo.ts captures 390` : capture les démos de la page de présentation, sur un serveur et des données jetables.
- `npm run lier` : écrit le fichier de liaison de la TUI.

## Données et réglages

Les données restent dans `data/` (ignoré par git) : journal, réglages, périmètre, conversations, audits.

| Variable | Rôle | Défaut |
|---|---|---|
| `PROMETHEE_PORT` | port du serveur local | `4317` |
| `PROMETHEE_DATA` | dossier des données | `data/` |
| `PROMETHEE_TUI` | dossier de la TUI (sessions, journal, fichier de liaison) | `Documents\Promethee` |
| `OLLAMA_HOST` | adresse d'Ollama | `127.0.0.1:11434` |

## Cadre d'usage

Prométhée sert à apprendre, à se défendre et à s'entraîner en CTF, sur des machines et des sites que tu as le droit de tester.
