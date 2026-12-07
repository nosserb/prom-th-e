"""Textes fixes de l'interface : aide, spinner, feuille de style."""
from __future__ import annotations

from .theme import AGENT_COLOR, DIM, MEMORY_COLOR, OR, OR_CLAIR, ORANGE, PLAN_COLOR, RED, SHELL_COLOR

# --------------------------------------------------------------------------- Application
SPINNER = ["·", "✢", "✳", "✶", "✻", "✽", "✻", "✶", "✳", "✢"]
VERBS = [
    "Réflexion", "Analyse", "Décryptage", "Forge", "Attise les braises", "Allume le feu",
    "Énumération", "Investigation", "Rétro-ingénierie", "Recherche de failles", "Déchiffrement",
]

HELP = """\
**Commandes**
- `/aide` : afficher cette aide
- `/etat` : état de la plateforme, mesuré à l'instant (Ollama, modèle, PowerShell, politique, périmètre, activité)
- `/clear` : nouvelle conversation (efface la mémoire de Prométhée et les autorisations de la session)
- `/modele` : lister les modèles · `/modele deephat` : changer de modèle
- `/copier` : copier la dernière réponse · `/copier code` : seulement les blocs de code
- `/sortie` : afficher la sortie complète de la dernière commande exécutée
- `/politique` : politique d'exécution et liste blanche · `/politique stricte` · `/politique souple`
- `/permissions` : autorisations de la session · `/permissions reset` : tout redemander ·
  `/permissions autoriser <commande>` · `/permissions retirer <commande>`
- `/perimetre` : cibles réseau déclarées · `/perimetre ajouter <hôte>` · `/perimetre retirer <hôte>`
- `/journal` : dernières actions (commandes exécutées ou refusées, fichiers écrits, recherches web) · `/journal refus`
- `/recherche` : recherche web, active ou non, et SearXNG répond-il · `/recherche on` · `/recherche off`
- `/theme terminal` : garder le fond de ton terminal · `/theme promethee` : le fond de Prométhée
- `/sauver` : enregistrer la conversation (dossier Documents\\Promethee)
- `/compact` : résumer la conversation pour libérer le contexte (automatique à 80 %)
- `/reprendre` : reprendre une conversation précédente (aussi : `prmt -c` la dernière, `prmt -r` pour choisir)
- `/memoire` : voir la mémoire · `/memoire ouvrir` : la modifier dans le Bloc-notes
- `/plan` : activer ou couper le mode plan (comme `Shift+Tab`)
- `/update` : mettre à jour Prométhée (réinstalle depuis GitHub ; relance `prmt` ensuite)
- `/quitter` : quitter
- Tape `/` : la liste des commandes s'affiche (`↑↓` choisir, `Tab` compléter, `Entrée` lancer, `Esc` fermer).

**Mode commande `!`**
- `! commande` : exécute ta commande PowerShell. Une lecture part **directement** ; une commande sensible, risquée
  ou hors politique te demande **une confirmation** ; un refus de la politique vaut aussi pour toi.
- Sa sortie est ajoutée à la conversation : Prométhée peut ensuite l'analyser (« explique ce résultat »).

**Mémoire `#` (fichiers PROMETHEE.md)**
- `# ma VM Kali est en 192.168.56.10` : enregistre l'information, dans la mémoire globale ou dans celle du dossier courant.
- Prométhée relit sa mémoire à chaque message : plus besoin de répéter ton contexte (niveau, machines, préférences).
- Mémoire globale : `Documents\\Promethee\\PROMETHEE.md` · mémoire d'un dossier : `PROMETHEE.md` dans ce dossier.

**Fichiers joints `@`**
- `analyse @auth.log` : le contenu du fichier est joint à ta question. En tapant `@`, la liste des fichiers du dossier
  s'affiche (`Tab` pour compléter, `\\` pour entrer dans un sous-dossier). `@dossier` joint la liste de son contenu.

**Agents (`@agent-nom`, `/agents`)**
- Un agent est un assistant spécialisé qui travaille **dans son propre contexte** (ses longues sorties de commandes
  n'encombrent pas la conversation) puis renvoie seulement son **rapport**. Tu valides toujours ses commandes.
- `@agent-analyste-logs analyse @auth.log` : confie directement la tâche à l'agent. Prométhée peut aussi déléguer
  de lui-même si tu le lui demandes (« demande à l'explorateur de trouver… »).
- `/agents` : liste des agents, **créer** un agent (tu le décris, Prométhée l'écrit), le modifier, le supprimer.
  Intégrés : `explorateur` (cherche dans les fichiers), `analyste-logs` (analyse de journaux).
- Fichiers : `Documents\\Promethee\\agents\\nom.md` (globaux) ou `.promethee\\agents\\nom.md` dans un dossier.
- `Ctrl+O` : afficher ou replier le détail du travail des agents.

**IA de code (`/code`)**
- Quand tu demandes d'écrire, corriger ou expliquer du code, Prométhée passe la main à une IA de code
  (`qwen3.5:9b` par défaut) pour cette réponse, puis la reprend : même conversation, mêmes outils, tu valides
  toujours. Elle vérifie son code (compilation, exécution) avant de dire que ça marche.
- `/code` : état · `/code off` / `/code on` : couper / rétablir la bascule · `/code <modèle>` : changer d'IA de code.

**Commandes personnalisées (`/commandes`)**
- Un fichier `nom.md` dans `Documents\\Promethee\\commandes` (ou `.promethee\\commandes` d'un dossier) devient la
  commande `/nom` : son texte est envoyé à Prométhée, `$ARGUMENTS` remplacé par ce que tu tapes après (`$1`, `$2`…
  pour chaque mot). Elles apparaissent dans le menu `/`.
- `/commandes` : les lister, en **créer** une (tu la décris, Prométhée l'écrit), la modifier, la supprimer.

**Retour en arrière, mémoire du dossier, contexte**
- `Esc` `Esc` (saisie vide) : choisir un de tes messages ; la conversation repart juste avant, et le message revient
  dans la saisie pour le modifier (les commandes déjà exécutées ne sont pas annulées).
- `/init` : Prométhée explore le dossier courant et écrit sa mémoire `PROMETHEE.md` (tu valides le fichier).
- `/contexte` : ce qui remplit le contexte du modèle (consignes, mémoire, messages, sorties de commandes…).

**Recherche**
- Prométhée cherche des fichiers (`chercher_fichiers`, par nom) ou du texte dans des fichiers (`chercher_texte`)
  **sans te demander** : c'est de la lecture seule, comme `lire_fichier`.

**Recherche web (`/recherche`)**
- Quand une question demande une information récente ou précise (dernière version, actualité, CVE, prix) ou un lieu,
  Prométhée cherche de lui-même sur internet par SearXNG, installé chez toi. Tu vois la requête et les sources
  numérotées, et pour un lieu son adresse, ses coordonnées et un lien OpenStreetMap. La réponse cite ses sources : [1].
- Rien ne s'exécute sur ta machine : la réponse qui suit une recherche ne peut proposer aucune commande.
- `/recherche` : état · `/recherche off` / `/recherche on` : couper / rétablir. Le réglage est partagé avec la console
  quand elle est reliée. SearXNG absent : `npm run searxng` dans le dossier de la console.

**Mode plan (`Shift+Tab`)**
- Prométhée propose un plan numéroté **sans rien exécuter**. Tu le relis, tu l'affines, puis tu choisis de l'exécuter :
  il repasse alors en mode normal, et tu valides toujours chaque commande.
- Pendant l'exécution d'un plan ou d'un audit, la **liste des tâches** s'affiche au-dessus de la saisie et se coche
  d'après les commandes réellement exécutées.

**Exécution de commandes**
- Prométhée peut lancer des commandes PowerShell, mais **tu valides chacune** avant qu'elle s'exécute.
- `1` Oui · `2` Oui et ne plus demander (session) · `3` / `Esc` Non. « Ne plus demander » vaut pour le nom d'une
  commande de lecture reconnue (`ipconfig`, `Get-Process`…) ; pour toute autre, seulement pour la ligne exacte.
- Les commandes qui modifient ou suppriment quelque chose sont signalées en rouge et **toujours** soumises à validation.
- `Esc` pendant une commande : l'arrêter. Délai maximum : 5 minutes.

**Politique d'exécution (`/politique`)**
- Avant de t'être montrée, chaque commande est analysée par le moteur de la console web (le vrai analyseur de
  PowerShell, sans l'exécuter) : liste blanche, arguments, dossiers d'écriture, cibles réseau.
- `● lecture` · `▲ sensible` (écrit, contacte le réseau, commande débloquée) · `◆ hors politique` · `✕ refusée`.
- **stricte** (par défaut) : une commande hors liste blanche est refusée, sans t'être proposée. Prométhée reçoit
  la raison et cherche une commande de lecture, ou te dit quoi autoriser.
- **souple** : ce que l'analyse ne sait pas vérifier (scripts, compilateurs, programmes lancés par leur chemin)
  t'est montré comme hors politique et tu le valides. Restent refusés dans les deux modes : commande destructrice
  non débloquée, cible hors périmètre, protections de Windows, chemin réseau.
- `/permissions autoriser cargo` ajoute une commande à ta liste ; `/permissions autoriser Remove-Item` débloque une
  commande destructrice. La liste est partagée avec la console web.
- Les tests de ports et les scans ne sont permis que sur cette machine et sur les cibles de `/perimetre` : des
  systèmes qui t'appartiennent ou pour lesquels tu as une autorisation écrite.
- Si la console n'est pas reliée, la barre d'état affiche « validation manuelle » : tu valides chaque commande, sans
  liste blanche. Chaque action est inscrite dans `Documents\\Promethee\\journal.jsonl` (`/journal`).

**Fichiers**
- Prométhée lit les fichiers sans demander (lecture seule), mais te montre un **diff coloré** avant chaque création
  ou modification : `1` Oui · `2` Oui pour toutes les modifications de la session · `3` / `Esc` Non.
- Les fichiers hors de ton dossier utilisateur sont signalés en rouge et toujours soumis à validation.
- Les fichiers relus ou exécutés plus tard aussi, même après « oui pour toutes » : mémoire `PROMETHEE.md`, agents et
  commandes de Prométhée, profil PowerShell, dossier `AppData`, fichiers et dossiers cachés (`.ssh`, `.git`, `.env`).

**Contrôles automatiques (interpréteur)**
- Avant de répondre, ta demande est classée : *action* (Prométhée exécute) ou *explication* (il répond sans rien lancer).
- S'il écrit des commandes au lieu de les exécuter, ou annonce une étape sans la faire, il est relancé automatiquement.
- Chaque commande est vérifiée avant de t'être montrée (syntaxe, programme installé, `curl` → `curl.exe`) et corrigée si besoin.
- Après la réponse, les IP et ports cités qui n'apparaissent dans aucune sortie de commande te sont signalés.
- Pour un audit (« fais un audit de sécurité de mon site … »), il suit une méthode en 5 étapes puis fait un rapport.

**Raccourcis**
- `Entrée` : envoyer · `Ctrl+J` ou `\\` puis `Entrée` : nouvelle ligne
- `↑` / `↓` : historique de tes messages
- `Esc` : interrompre la réponse · `Esc` `Esc` (saisie vide) : revenir à un message précédent
- `Ctrl+C` : copier la sélection, sinon interrompre ; deux fois de suite pour quitter
- `PgUp` / `PgDn` ou molette : faire défiler la conversation
"""

# Les couleurs viennent de theme.py. Le fond, les panneaux ($surface) et les ascenseurs suivent le thème Textual
# choisi par /theme : peints par l'application, ou laissés au terminal.
CSS = f"""
Screen {{ layout: vertical; }}
#chat {{ height: 1fr; padding: 0 1; scrollbar-size-vertical: 1; }}
Logo {{ height: auto; width: auto; margin: 1 0 0 1; }}
Accueil {{
    border: round {OR}; padding: 0 1; margin: 1 0 0 0; width: auto; max-width: 100%; height: auto; background: $surface;
}}
.etat {{
    border: round {OR}; border-title-color: {OR_CLAIR}; border-title-style: bold; border-subtitle-color: {DIM};
    padding: 0 1; margin: 1 0 0 0; width: auto; max-width: 100%; height: auto; background: $surface;
}}
.user {{ margin: 1 0 0 0; height: auto; color: {DIM}; }}
AssistantMessage {{ margin: 1 0 0 0; height: auto; }}
AssistantMessage .bullet {{ width: 2; height: 1; color: {ORANGE}; }}
AssistantMessage .body {{ width: 1fr; height: auto; }}
AssistantMessage Markdown {{ margin: 0; padding: 0; height: auto; }}
ToolCallView {{ margin: 1 0 0 0; height: auto; }}
ToolCallView Static {{ height: auto; }}
SearchView {{ margin: 1 0 0 0; height: auto; }}
SearchView Static {{ height: auto; }}
AgentView {{ margin: 1 0 0 0; height: auto; }}
AgentView Static {{ height: auto; }}
AgentView .agent-body {{ height: auto; padding: 0 0 0 2; }}
AgentView .agent-body ToolCallView {{ margin: 0; }}
.notice {{ margin: 1 0 0 0; padding: 0 0 0 2; height: auto; }}
.notice-md {{ margin: 1 0 0 2; padding: 0; height: auto; }}
#bottom {{ height: auto; }}
#spinner {{ height: 1; padding: 0 2; display: none; }}
#spinner.-active {{ display: block; }}
#input-box {{ border: round {DIM}; height: auto; margin: 0 1; padding: 0 1; background: $surface; }}
#input-box:focus-within {{ border: round {ORANGE}; }}
#input-box.-plan, #input-box.-plan:focus-within {{ border: round {PLAN_COLOR}; }}
#input-box.-shell, #input-box.-shell:focus-within {{ border: round {SHELL_COLOR}; }}
#input-box.-shell #prompt-char {{ color: {SHELL_COLOR}; }}
#input-box.-memory, #input-box.-memory:focus-within {{ border: round {MEMORY_COLOR}; }}
#input-box.-memory #prompt-char {{ color: {MEMORY_COLOR}; }}
#input-box.-agent, #input-box.-agent:focus-within {{ border: round {AGENT_COLOR}; }}
#input-box.-agent #prompt-char {{ color: {AGENT_COLOR}; }}
#completions {{ height: auto; padding: 0 2; display: none; }}
#tasks {{ height: auto; padding: 0 2; margin: 1 0 0 0; display: none; }}
#prompt-char {{ width: 2; height: 1; color: {ORANGE}; text-style: bold; }}
PromptInput {{ height: auto; max-height: 12; width: 1fr; border: none; padding: 0; background: transparent; }}
ChoicePrompt {{ border: round {ORANGE}; height: auto; margin: 0 1; padding: 0 1; background: $surface; }}
ChoicePrompt.-danger {{ border: round {RED}; }}
#status-line {{ height: 1; padding: 0 2; }}
#hints {{ width: 1fr; color: {DIM}; }}
#status {{ width: auto; color: {DIM}; }}
"""
