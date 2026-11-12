# Analyse, architecture et design

Ce document suit la méthode de `prompt.md` : l'existant, ses défauts, l'architecture retenue, le système de design, et ce qui a été vérifié.

## 1. L'existant

| Élément | Emplacement | État |
|---|---|---|
| TUI `prmt` | `ollama/promethee` (Python, Textual). Un fichier de 5 270 lignes au départ, un paquet de 40 modules après sa refonte | Fonctionnelle : outils, validation des commandes, agents, mémoire, contrôles automatiques. Son analyse et sa refonte sont décrites dans `ollama/promethee/docs/ANALYSE.md`. |
| Modèle | `ollama/promethee/Modelfile` (RedSage-Qwen3-8B, Q4_K_M) | Choisi sur le banc d'essai `ollama/eval`. |
| Vitrine v1 | un seul fichier HTML (conservé dans `reference/vitrine-v1.html`) | Statique. |

## 2. Défauts relevés

- **Aucune plateforme.** La vitrine décrivait la TUI mais ne faisait rien : pas de lien avec Ollama ni avec PowerShell, démo entièrement reconstituée.
- **Un fichier de 96 Ko, sans types ni tests.** CSS, données et 600 lignes de JavaScript dans la même page.
- **Dépendance en ligne.** Les polices venaient de Google Fonts, pour un outil présenté comme local.
- **Pas de tableau de bord, pas de journal, pas d'historique** en dehors des fichiers de session de la TUI.
- **Validation visuelle seulement.** Dans la TUI, la sécurité reposait sur la lecture de chaque commande par l'utilisateur et sur des listes de mots dangereux. Il n'y avait ni liste blanche, ni contrôle des arguments, ni périmètre, ni journal. C'est corrigé : la TUI interroge maintenant la politique de la console.

## 3. Décisions

**La TUI reste en Python, et elle est refondue sur place.** Elle fonctionne, elle a été mise au point sur des mesures, et la réécrire en TypeScript n'apporterait rien. Elle a été découpée en modules, dotée de tests, d'un journal et d'un thème à la palette de Prométhée. La console lit ses sessions et son journal en lecture seule.

**Une seule politique, en TypeScript.** La TUI ne réimplémente pas la liste blanche. Elle lance un pont (`server/cli/pont.ts`) qui lui rend les verdicts de `server/engine/policy.ts`. Les réglages et le périmètre sont dans les mêmes fichiers pour les deux interfaces, relus dès que l'autre les modifie.

**TypeScript partout dans la console**, en mode strict (`strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`), sans aucun `any`. La pile reprend celle du projet `vinpro` : Vite 8, React 19, TypeScript 7.

**Un serveur local est indispensable.** Un navigateur ne peut ni lancer PowerShell ni lire le disque. Le serveur est en Node, exécuté directement depuis les sources TypeScript (Node 24+ sait le faire) : pas d'étape de compilation, pas d'outil en plus.

**Peu de dépendances.** À l'exécution : React, zod (validation), lucide (icônes) et trois polices embarquées. Pas de framework serveur, pas de bibliothèque de graphiques ni de routeur : le routeur HTTP fait 170 lignes, les graphiques sont en SVG.

**Reprendre ce qui a fait ses preuves dans la TUI** : l'analyse par le parseur de PowerShell, le classement action ou explication avant de répondre, le contrôle des valeurs citées absentes des sorties, le format des résultats renvoyés au modèle.

## 4. Architecture

```
navigateur (React)  ──HTTP sur 127.0.0.1──  serveur local (Node)  ──┬── PowerShell (analyse, puis exécution)
                                                                    ├── Ollama (API HTTP locale)
                                                                    └── cibles d'audit déclarées

TUI prmt (Python)   ──JSON, une ligne par demande──  pont (Node)   ──── PowerShell (analyse seulement)
        │                                               │
        └── journal.jsonl (lu par la console)           └── réglages et périmètre de la console
```

- `shared/` : les contrats. Types des réponses, schémas zod des entrées. Importé des deux côtés.
- `server/engine/` : le seul chemin d'exécution. `analyzer` (arbre syntaxique), `catalog` (liste blanche), `policy` (verdict, fonction pure), `runner` (PowerShell), `engine` (tickets, confirmation, journal). `relax` dit ce que la TUI fait d'un verdict selon son mode, strict ou souple.
- `server/cli/` : `bridge` répond aux demandes de la TUI (verdict, liste blanche, périmètre), `pont` le branche sur l'entrée et la sortie standard. `server/lien.ts` écrit le fichier de liaison.
- `server/brain/` : `provider.ts` définit le contrat d'un fournisseur de modèles, `ollama.ts` l'implémente. Brancher un autre moteur d'inférence revient à écrire un second fichier de ce type.
- `server/audits/` : un module par fichier logique, chacun avec son objectif, son périmètre et ses résultats. Les analyseurs sont des fonctions pures, testées sans réseau.
- `src/` : l'interface ne contient aucune logique métier. Elle appelle l'API par `services/api.ts` et gère trois états pour chaque donnée : chargement, erreur, résultat.

Les erreurs passent par un seul type (`AppError` côté serveur, `ApiError` côté interface), avec un code stable et un message lisible.

## 5. Système de design

Direction : la nuit, l'or antique et le feu. Une console sombre dont la seule lumière vient de la flamme.

| Rôle | Valeur |
|---|---|
| Noir profond, noir secondaire | `#0A0908`, `#12100E` |
| Or antique | `#D99A21` |
| Ambre incandescent, orange feu | `#FF9900`, `#FF6500` |
| Blanc chaud | `#F5F0E8` |

- **Conservé de la TUI** : la flamme en pixel art sur son pupitre, le nom en capitales antiques, la frise grecque (méandre), le nom grec. Leurs grilles de pixels viennent du code Python.
- **Motifs grecs** : frise en tête de la barre latérale, sous les titres des fenêtres modales et dans le pied de page. Lettres grecques comme repères des huit modules d'audit.
- **Typographie** : Bricolage Grotesque (titres), Geist (texte), JetBrains Mono (code). Embarquées, donc disponibles hors ligne.
- **États** : vert, jaune et rouge, toujours avec une icône et un libellé.
- **Gravité des constats** : une rampe « braise » d'une seule teinte, plus claire quand c'est plus grave. Lisible sans distinguer les couleurs, et chaque segment porte son nombre.
- **Graphiques** : deux séries au plus, validées pour le daltonisme sur le fond sombre (or `#C98500`, rouge `#D03B3B`), légende, infobulle au survol et au clavier.
- **Mouvement** : apparitions courtes, lueur qui suit le pointeur, flamme qui vacille pendant un chargement. Tout est coupé si le système demande moins d'animations.

## 6. Ce qui a été vérifié

- Types stricts sur l'interface, le serveur et les tests de bout en bout.
- 199 tests unitaires et d'intégration, dont 64 cas de politique enregistrés avec le vrai parseur, 22 tests du pont de la TUI, et 9 tests qui lancent le vrai PowerShell.
- Côté TUI : 109 tests sans écran, dont quatre avec le vrai pont ou le vrai PowerShell, et un essai de bout en bout avec le vrai modèle, le vrai PowerShell et le vrai pont.
- 10 parcours dans Chrome avec le vrai serveur : terminal, refus, écriture confirmée, journal, audit, réglages, cerveau avec le modèle réel, mise en page à 390 et 820 px.
- Aucune erreur de console sur les pages capturées.

Trois défauts ont été trouvés par ces tests et corrigés :

1. Les tableaux mis en forme automatiquement par PowerShell étaient perdus (le script appelait `exit` avant la fin du pipeline).
2. Une cible écrite avec un masque (`10.0.0.0/24`) était acceptée en perdant son masque.
3. La détection de secrets ratait les noms comme `SECRET_KEY`.
