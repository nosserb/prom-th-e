# Prométhée

IA locale de cybersécurité. Le modèle tourne sur ta machine avec Ollama, propose des commandes PowerShell, et rien ne s'exécute sans ton accord.

Ce dépôt contient la **console web locale** (version 2) et sa page de présentation. La TUI `prmt` (Python, Textual) vit à part dans `ollama/promethee`. Les deux interfaces partagent le modèle, la liste blanche, le périmètre réseau et un journal que chacune sait lire : la politique est écrite une fois, ici, et la TUI l'interroge.

## Installer

Prométhée s'empaquette en un seul paquet npm qui porte la console **et** la TUI. Une commande, `prmt`, lance tout.

```powershell
npm install -g --install-links github:nosserb/prom-th-e
prmt run          # la console web : serveur + SearXNG, puis ouvre le navigateur
prmt              # la TUI dans le terminal, avec sa pile (liaison, SearXNG, serveur du moteur en fond)
prmt update       # mettre à jour : réinstalle la dernière version depuis GitHub
```

`--install-links` fait copier les fichiers du dépôt au lieu d'y laisser un lien vers le cache de npm (sans lui, sur certaines machines, l'install « réussit » mais `prmt` ne s'installe pas vraiment). `prmt update` l'utilise déjà.

C'est tout. L'installation ne tire qu'une dépendance (`zod`) : l'interface est déjà construite dans le dépôt, et le serveur y est en JavaScript compilé, donc rien n'est reconstruit sur la machine cible.

Chaque commande démarre ce dont elle a besoin. `prmt run` lance la console **et** SearXNG. `prmt` (la TUI) écrit d'abord le fichier de liaison, démarre SearXNG, puis lance le serveur du moteur en tâche de fond (arrêté quand tu quittes la TUI) avant d'ouvrir l'interface. SearXNG n'est lancé que si Docker tourne, sinon c'est ignoré en silence. Mets `prmt update` à jour quand tu veux ; dans la TUI, la commande `/update` fait la même chose.

Prérequis sur la machine :

- **Node.js 24 ou plus** et **Windows** (le moteur de commandes vise PowerShell 5.1).
- **[Ollama](https://ollama.com)** avec au moins un modèle, pour le cerveau.
- **Python 3.10 ou plus** pour la TUI : au premier `prmt`, un environnement Python est créé tout seul et `textual` y est installé (dans `~/.promethee/tui-venv`). La console (`prmt run`) n'a pas besoin de Python.
- **Docker** seulement si tu veux la recherche web (`prmt searxng`).

Les données vont dans `~/.promethee/data` (console) et `Documents\Promethee` (partagé avec la TUI), jamais dans le paquet. Mets `PROMETHEE_DATA` pour en changer.

Sans accès au registre, le paquet s'installe aussi depuis une archive : `npm pack` produit un `.tgz` que l'on installe par `npm install -g .\<fichier>.tgz`.

## Démarrer (développement)

Dans le dépôt, Node.js 24+, [Ollama](https://ollama.com) avec un modèle, PowerShell 5.1 (déjà dans Windows) :

```powershell
npm install
npm run build
npm start          # ou : prmt run
```

Ouvre ensuite `http://127.0.0.1:4317`. Le serveur n'écoute que sur la boucle locale : il est inaccessible depuis le réseau, sauf si tu ouvres l'accès téléphone.

Pendant le développement, `npm run dev` lance le serveur (relancé à chaque modification) et Vite sur `http://127.0.0.1:5173`. `prmt` depuis le dépôt marche aussi : il utilise la source TypeScript et copie la TUI au besoin.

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

### Le savoir local

Après chaque recherche, le serveur lit en entier les 3 premières pages lisibles des résultats et en range le texte dans `data/savoir.db` (SQLite, recherche plein texte). Avant de répondre, le modèle relit les passages utiles : ceux des pages qu'il vient de lire, et ceux des pages lues lors de recherches précédentes quand ils parlent du même sujet. Pour une question d'explication sans recherche, il relit aussi son savoir si des passages collent à la question. Il répond mieux à mesure que le savoir grandit, mais le modèle lui-même ne change pas : rien n'est réentraîné.

- La conversation montre les pages lues (retenue, déjà connue, illisible) et les passages donnés au modèle, avec leur source. La réponse les cite par leur numéro.
- La page Savoir de la console liste ce qui est retenu, montre le texte d'une page, et permet d'en oublier une ou tout.
- Une page lue il y a moins de 7 jours n'est pas relue. Au-delà de 15 millions de caractères, les pages les moins utilisées sont oubliées.
- Les sites des pages lues sont joints directement par le serveur, sans SearXNG : ils voient ton adresse IP. Le serveur refuse toute adresse de ton réseau ou de ce PC (détail dans [docs/SECURITE.md](docs/SECURITE.md#savoir-local)).
- Les pages dont le texte n'apparaît qu'avec JavaScript ne se lisent pas. Le rappel cherche par mots, pas par le sens.
- Le réglage « Apprendre des pages lues » coupe la lecture et le rappel. La TUI n'utilise pas encore le savoir.

## Depuis ton téléphone

Dans Réglages, Téléphone, ouvre l'accès : la console devient joignable depuis ton réseau Wi-Fi, en HTTPS, sur le port 4318. Scanne le QR code avec le téléphone (ou ouvre l'adresse affichée et tape le code). Le modèle reste sur le PC, le téléphone n'affiche que la console.

- Le PC et le téléphone doivent être sur le même Wi-Fi.
- À la première visite, le navigateur avertit que le certificat n'est signé par aucune autorité : c'est le PC qui l'a fabriqué. Compare le début de l'empreinte affichée sur le PC, puis continue.
- Seuls les appareils appairés accèdent à l'API. Depuis le téléphone, la politique ne peut pas être élargie (liste blanche, dossiers, langage contraint), et l'accès se gère sur le PC, où tu peux retirer un appareil.
- Le détail est dans [docs/SECURITE.md](docs/SECURITE.md).

### De l'extérieur, avec Tailscale

[Tailscale](https://tailscale.com) relie le PC et le téléphone par un réseau privé chiffré, sans rien ouvrir sur internet. La console le reconnaît seule.

1. Sur le PC, installe Tailscale (`winget install Tailscale.Tailscale`, Windows demande l'accord d'un administrateur) et connecte-toi.
2. Sur le téléphone, installe l'application Tailscale et connecte-toi avec le même compte.
3. Dans les 30 secondes, la console ajoute l'adresse Tailscale du PC (`100.x.y.z`) et la met en premier : c'est elle que porte le QR code. Le certificat change pour la couvrir, donc l'avertissement du navigateur revient une fois, avec une nouvelle empreinte.
4. Appaire le téléphone sur cette adresse. Pour son navigateur, chaque adresse est un site à part : un appairage fait sur l'adresse Wi-Fi ne vaut pas pour l'adresse Tailscale.

Si le téléphone n'atteint pas le port, c'est le pare-feu de Windows. Dans un PowerShell administrateur, cette règle ouvre le port 4318 aux seuls appareils Tailscale :

```powershell
New-NetFirewallRule -DisplayName "Prométhée, téléphone par Tailscale" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 4318 -RemoteAddress 100.64.0.0/10 -Program "C:\Program Files\nodejs\node.exe"
```

## Ce que fait la console

| Page | Contenu |
|---|---|
| Tableau de bord | État d'Ollama, modèle chargé, moteur PowerShell, politique, commandes sur 14 jours, alertes, état des audits, dernières opérations. Tout est mesuré, rien n'est simulé. |
| Terminal | PowerShell sous liste blanche : analyse, verdict (lecture, sensible, refusée), confirmation, exécution réelle, sortie en direct, annulation. |
| Cerveau | Conversation avec le modèle local. Il propose des commandes, tu les relis et tu décides. Il cherche sur le web quand la question le demande, sources et carte à l'appui, lit les meilleures pages et relit son savoir avant de répondre. Un texte trop long collé dans le champ devient une pièce jointe. Les sessions de la TUI sont visibles en lecture seule. |
| Savoir | Les pages lues et retenues après les recherches : titre, site, date, utilisations, texte. Oubli d'une page ou de tout. |
| Audits | Huit modules : surface d'attaque, ports, en-têtes HTTP, TLS, application web, fichiers exposés, configuration Windows, fichiers locaux. Les modules réseau refusent toute cible absente du périmètre déclaré. |
| Rapports | Constats ouverts par gravité, historique des audits, export Markdown. |
| Journal | Chaque commande exécutée ou refusée, audit, réponse du modèle, recherche web, cible déclarée, changement de réglage. Les actions faites dans la TUI y figurent aussi, marquées TUI. Export JSONL. |
| Réglages | Modèle, adresse d'Ollama, délais, mode de langage contraint, dossiers autorisés, liste blanche, politique souple, recherche web et apprentissage des pages lues. |

Sans serveur local, la console affiche qu'elle est déconnectée. Elle n'invente ni sortie ni statistique.

### Désactiver la liste blanche (politique souple)

Par défaut la politique est **stricte** : tout ce qui n'est pas dans la liste blanche est refusé. Un interrupteur dans Réglages › Liste blanche (PC seulement, coupé par défaut) la passe en **souple** : ce que la liste blanche refuserait d'ordinaire (commande hors liste, interpréteur, appel .NET, programme lancé par son chemin) devient *sensible* et demande ta validation au lieu d'être refusé. Les garde-fous durs tiennent dans les deux modes : destruction, cible hors périmètre, protections de Windows, chemins réseau, syntaxe. En mode auto, les commandes devenues sensibles s'enchaînent aussi toutes seules. C'est le même mode « stricte / souple » que la TUI (`/politique`).

## Sécurité, en bref

- **Refus par défaut.** Une commande passe seulement si chaque élément de son arbre syntaxique est autorisé : commandes, appels de méthode, types, redirections, chemins écrits.
- **Analyse par PowerShell lui-même.** La commande est découpée par le parseur de PowerShell (sans être exécutée), pas par des expressions régulières.
- **Confirmation humaine côté serveur.** Un ticket à usage unique est délivré à la prévisualisation et exigé pour exécuter. Le modèle ne peut que proposer.
- **Périmètre.** Écritures limitées aux dossiers autorisés, tests de ports limités aux cibles déclarées avec attestation.
- **API fermée.** Boucle locale uniquement, contrôle de l'hôte et de l'origine, jeton de session.

Le détail, les limites connues et le modèle de menace sont dans [docs/SECURITE.md](docs/SECURITE.md).

## Tests

```powershell
npm test            # 682 tests : politique, pont de la TUI, moteur réel, audits, recherche web, savoir local, API, interface
npm run test:e2e    # 46 parcours dans Chrome, avec le vrai serveur et le vrai PowerShell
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
  savoir/    lecture des pages, base du savoir (SQLite), passages relus par le modèle
  telephone/ accès depuis le téléphone : écoute HTTPS, certificat, appairage, QR code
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

Les données restent dans `data/` (ignoré par git) : journal, réglages, périmètre, conversations, audits, tuiles de carte, lieux, savoir (`savoir.db`), appareils appairés et certificat du téléphone.

| Variable | Rôle | Défaut |
|---|---|---|
| `PROMETHEE_PORT` | port du serveur local | `4317` |
| `PROMETHEE_DATA` | dossier des données | `data/` |
| `PROMETHEE_TUI` | dossier de la TUI (sessions, journal, fichier de liaison) | `Documents\Promethee` |
| `OLLAMA_HOST` | adresse d'Ollama | `127.0.0.1:11434` |
| `PROMETHEE_SEARCH` | `0` : recherche web coupée tant que les réglages ne disent pas autre chose | active |
| `PROMETHEE_PORT_TELEPHONE` | port de l'accès téléphone (HTTPS, réseau local) | `4318` |

## Cadre d'usage

Prométhée sert à apprendre, à se défendre et à s'entraîner en CTF, sur des machines et des sites que tu as le droit de tester.

Un réglage **Mode full cyber** (Réglages, Cerveau) débride les réponses du modèle sur l'offensif, pour un usage white hat autorisé. Il change ce que le modèle explique, jamais les protections d'exécution : la liste blanche, la confirmation de chaque commande et le périmètre réseau tiennent. Le détail et la responsabilité qui t'incombe sont dans [docs/SECURITE.md](docs/SECURITE.md#mode-full-cyber).

Sous full cyber, un **mode auto** (coupé par défaut) laisse Prométhée exécuter lui-même les commandes autorisées, à partir d'un but, jusqu'à l'atteindre ou 20 commandes. Il lève la confirmation par commande seulement pour ce que la politique permet déjà : une commande destructrice, interdite ou hors périmètre reste refusée, jamais lancée toute seule. « Arrêter » coupe la boucle. Détail dans [docs/SECURITE.md](docs/SECURITE.md#mode-auto).
