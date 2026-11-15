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

## Recherche web et carte

Quand une question demande une information récente ou précise, ou un lieu, le modèle cherche sur internet avant de répondre. La recherche passe par [SearXNG](https://docs.searxng.org), installé sur ta machine dans Docker (Docker Desktop doit tourner) :

```powershell
npm run searxng              # installe au premier lancement, sinon redémarre le conteneur
npm run searxng -- arreter   # arrête le conteneur
```

Le conteneur n'écoute que sur `127.0.0.1:8888`. Il interroge Google, Bing, DuckDuckGo et Brave, et Photon (OpenStreetMap) pour les lieux. Ses réglages sont copiés dans `Documents\Promethee\searxng\`, où tu peux les modifier.

- Un classificateur court, à part du routeur action/explication qui n'a pas changé, décide s'il faut chercher. Mesuré sur `promethee:latest` : 66 demandes bien classées sur 68, aucune question sur ce PC envoyée sur internet.
- La requête et les sources numérotées s'affichent dans la conversation. La réponse les cite par leur numéro. Chaque recherche est notée au journal.
- Après une recherche, le modèle répond sans l'outil de commande : un texte venu d'internet ne peut pas lui faire proposer une commande dans ce tour.
- Pour un lieu, la console affiche une carte OpenStreetMap. Les tuiles passent par le serveur local, qui les garde 7 jours dans `data/tuiles/`. La TUI donne l'adresse, les coordonnées et un lien.
- Pour plusieurs lieux (« tous les hôtels de Paris », « une pharmacie près de la cathédrale de Lyon »), la carte montre tous les points, cadrés pour tenir dans la vue, avec leur liste. Une liste fixe de 32 catégories repère ces demandes (`server/search/categories.ts`), la zone vient de Photon, les points d'[Overpass](https://wiki.openstreetmap.org/wiki/Overpass_API) (2 000 au plus). Overpass met de quelques secondes à une minute selon sa charge : la réponse n'attend pas, la carte arrive quand les points sont là, et ils restent 7 jours dans `data/lieux/`.
- Un clic sur un point ouvre sa fiche : l'article Wikipédia du lieu s'il en a un, sinon l'extrait et l'image trouvés par SearXNG, chacun avec sa source. Les images passent aussi par le serveur local.
- Un interrupteur dans les Réglages coupe la recherche, la carte et les fiches. Dans la TUI : `/recherche on` ou `/recherche off`.

## Ce que fait la console

| Page | Contenu |
|---|---|
| Tableau de bord | État d'Ollama, modèle chargé, moteur PowerShell, politique, commandes sur 14 jours, alertes, état des audits, dernières opérations. Tout est mesuré, rien n'est simulé. |
| Terminal | PowerShell sous liste blanche : analyse, verdict (lecture, sensible, refusée), confirmation, exécution réelle, sortie en direct, annulation. |
| Cerveau | Conversation avec le modèle local. Il propose des commandes, tu les relis et tu décides. Il cherche sur le web quand la question le demande, sources et carte à l'appui. Les sessions de la TUI sont visibles en lecture seule. |
| Audits | Huit modules : surface d'attaque, ports, en-têtes HTTP, TLS, application web, fichiers exposés, configuration Windows, fichiers locaux. Les modules réseau refusent toute cible absente du périmètre déclaré. |
| Rapports | Constats ouverts par gravité, historique des audits, export Markdown. |
| Journal | Chaque commande exécutée ou refusée, audit, réponse du modèle, recherche web, cible déclarée, changement de réglage. Les actions faites dans la TUI y figurent aussi, marquées TUI. Export JSONL. |
| Réglages | Modèle, adresse d'Ollama, délais, mode de langage contraint, dossiers autorisés, liste blanche, recherche web. |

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
npm test            # 591 tests : politique, pont de la TUI, moteur réel, audits, recherche web, API, interface
npm run test:e2e    # 44 parcours dans Chrome, avec le vrai serveur et le vrai PowerShell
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
  search/    client SearXNG, tuiles de carte, lieux (Overpass), fiches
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
- `npm run searxng` : installe ou redémarre SearXNG, le moteur de la recherche web.

## Données et réglages

Les données restent dans `data/` (ignoré par git) : journal, réglages, périmètre, conversations, audits, tuiles de carte, lieux.

| Variable | Rôle | Défaut |
|---|---|---|
| `PROMETHEE_PORT` | port du serveur local | `4317` |
| `PROMETHEE_DATA` | dossier des données | `data/` |
| `PROMETHEE_TUI` | dossier de la TUI (sessions, journal, fichier de liaison) | `Documents\Promethee` |
| `OLLAMA_HOST` | adresse d'Ollama | `127.0.0.1:11434` |
| `PROMETHEE_SEARCH` | `0` : recherche web coupée tant que les réglages ne disent pas autre chose | active |

## Cadre d'usage

Prométhée sert à apprendre, à se défendre et à s'entraîner en CTF, sur des machines et des sites que tu as le droit de tester.
