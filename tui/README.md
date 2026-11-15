# Prométhée : la TUI `prmt`

Interface de discussion dans le terminal pour une IA locale de cybersécurité (Ollama, modèle `promethee`). Elle peut exécuter des commandes PowerShell et écrire des fichiers sur ta machine. Chaque commande passe d'abord par une politique de sécurité, puis par ta validation.

Elle fait partie d'une plateforme à deux interfaces. L'autre est la console web, dans `C:\Users\<utilisateur>\prj\promethee-site`. Les deux partagent la même liste blanche, le même périmètre réseau et un journal que chacune sait lire.

## Lancer

```
prmt                 interface de discussion
prmt -m deephat      avec un autre modèle
prmt -c              reprendre la dernière conversation
prmt -r              choisir une conversation à reprendre
```

Le lanceur (`~\.local\bin\prmt.cmd`, copie dans `lanceur\`) appelle `.venv\Scripts\python.exe prmt_tui.py`. Dépendances : Python 3.13 et Textual, installés dans `.venv`.

## Relier la console

La politique vient de la console. Pour que la TUI la trouve, la console écrit un fichier de liaison, `Documents\Promethee\plateforme.json`, à chaque démarrage de son serveur. Sans démarrer le serveur :

```
cd C:\Users\<utilisateur>\prj\promethee-site
npm run lier
```

Sans ce fichier, ou sans Node, la TUI fonctionne quand même. La barre d'état affiche alors « validation manuelle » : tu valides chaque commande, sans liste blanche. `/etat` dit pourquoi.

## Ce qui se passe quand Prométhée propose une commande

1. **Vérification.** L'analyseur de PowerShell la lit sans l'exécuter : erreur de syntaxe, programme absent, paramètre inventé. En cas de problème, le modèle la corrige et tu ne la vois pas.
2. **Politique.** Le moteur de la console la classe.
   - `● lecture` : elle t'est montrée, et tu peux choisir de ne plus être interrogé jusqu'à la fin de la session. Ce choix vaut pour le nom d'une lecture reconnue (`ipconfig`, `Get-Process`), sinon pour la ligne exacte.
   - `▲ sensible` : elle écrit, contacte le réseau ou vient de ta liste personnelle. Elle t'est montrée à chaque fois, avec les fichiers écrits et les hôtes contactés.
   - `✕ refusée` : elle ne t'est pas proposée et rien ne s'exécute. Le modèle reçoit la raison et te dit quoi taper pour l'autoriser.
3. **Ta validation.** `1` Oui, `2` Oui et ne plus demander, `3` ou `Esc` Non.
4. **Exécution**, 5 minutes au plus, `Esc` pour arrêter. Une commande de la liste blanche s'exécute en mode de langage contraint de PowerShell, qui bloque les appels directs à .NET (réglage « langage contraint » de la console, actif par défaut).
5. **Journal.** Une ligne dans `Documents\Promethee\journal.jsonl`.

## Politique : stricte ou souple

| | stricte (par défaut) | souple |
|---|---|---|
| Commande de la liste blanche | montrée | montrée |
| Commande hors liste (`cargo`, `python`, `.\outil.exe`, un script) | refusée | montrée comme `◆ hors politique`, en rouge |
| Commande destructrice non débloquée (`Remove-Item`, `Stop-Computer`, `winget install`…) | refusée | refusée |
| Scan ou test de port vers une cible non déclarée | refusé | refusé |
| Script `.ps1` lancé par son chemin | refusé | lu et analysé : refusé s'il contient une commande refusée dans les deux modes |
| Adresse écrite en clair dans une commande hors liste (`python scan.py 10.0.0.5`) | refusée | refusée si la cible n'est pas déclarée |
| Désactiver une protection de Windows, chemin réseau `\\serveur\partage` | refusé | refusé |

```
/politique                       mode actuel et résumé de la liste blanche
/politique souple                changer de mode (gardé d'un lancement à l'autre)
/permissions autoriser cargo     ajouter une commande à ta liste
/permissions autoriser Remove-Item   débloquer une commande destructrice
/permissions retirer cargo
/perimetre ajouter labo.test     déclarer une cible, après attestation
/perimetre retirer labo.test
```

Les tests de ports, les scans et les audits ne sont permis que sur cette machine et sur les cibles déclarées : des systèmes qui t'appartiennent ou pour lesquels tu as une autorisation écrite.

## Commandes

`/aide` les décrit toutes. Les principales :

| | |
|---|---|
| `/etat` | état de la plateforme, mesuré à l'instant |
| `/journal`, `/journal refus` | dernières actions des deux interfaces |
| `/recherche`, `/recherche on`, `/recherche off` | recherche web par SearXNG (`npm run searxng` dans le dossier de la console) |
| `/modele`, `/modele <nom>` | modèles installés, en changer |
| `/code` | IA de code : bascule automatique et modèle |
| `/plan` ou `Shift+Tab` | proposer un plan sans rien exécuter |
| `/agents`, `/commandes` | agents et commandes personnalisées |
| `/memoire`, `/init` | mémoire `PROMETHEE.md` |
| `/compact`, `/reprendre`, `/clear` | contexte et conversations |
| `/theme terminal`, `/theme promethee` | fond de l'interface |
| `! commande` | exécuter ta propre commande |
| `# note` | ajouter une note à la mémoire |
| `@fichier`, `@agent-nom` | joindre un fichier, confier une tâche à un agent |

## Fichiers

| | |
|---|---|
| `Documents\Promethee\sessions\` | conversations enregistrées |
| `Documents\Promethee\journal.jsonl` | journal des actions de la TUI |
| `Documents\Promethee\preferences.json` | politique, fond et recherche web choisis (sans console reliée) |
| `Documents\Promethee\plateforme.json` | fichier de liaison, écrit par la console |
| `Documents\Promethee\PROMETHEE.md` | mémoire globale |
| `Documents\Promethee\agents\`, `commandes\` | agents et commandes personnalisées |

## Code et tests

Le code est dans le paquet `promethee\` (41 modules). `prmt_tui.py` reste le point d'entrée. L'architecture, l'audit de la version d'origine et les choix de la refonte sont dans [docs/ANALYSE.md](docs/ANALYSE.md).

```
.venv\Scripts\python.exe -m unittest discover -s tests -t .
```

143 tests, sans écran, avec un faux Ollama, un faux SearXNG, un faux PowerShell et un dossier utilisateur jetable. La version d'avant la refonte est le commit `c290fc3`.
