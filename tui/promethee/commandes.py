"""Commandes « / » : la liste intégrée, les commandes personnalisées et /init."""
from __future__ import annotations

import os
import re
from pathlib import Path
from typing import NamedTuple

from .agents import agent_slug
from .config import SAVE_DIR
from .fichiers import read_text_file

# --------------------------------------------------------------------------- Commandes personnalisées (comme .claude/commands)
# Un fichier nom.md = une commande /nom : son texte est envoyé à Prométhée, $ARGUMENTS remplacé par ce qui suit /nom.
COMMANDS_DIR = SAVE_DIR / "commandes"               # commandes globales
LOCAL_COMMANDS = Path(".promethee") / "commandes"   # commandes d'un dossier
COMMAND_SCHEMA = {"type": "object", "properties": {
    "nom": {"type": "string"},
    "description": {"type": "string"},
    "argument": {"type": "string"},
    "consignes": {"type": "string"},
}, "required": ["nom", "description", "argument", "consignes"]}
COMMAND_GEN_SYSTEM = """Tu écris des commandes personnalisées pour Prométhée, un assistant de cybersécurité local sous Windows 11 (PowerShell 5.1). Une commande est un message type que l'utilisateur lance en tapant /nom suivi d'un argument. À partir de sa description, écris :
- nom : court, en minuscules, mots séparés par des tirets (par exemple « scan-reseau », « revue-script »).
- description : une phrase : ce que fait la commande.
- argument : ce que l'utilisateur tape après /nom (par exemple « <adresse ou plage IP> », « <fichier> »), ou "" s'il n'y en a pas.
- consignes : le message envoyé à Prométhée, à l'impératif, en le tutoyant, en 3 à 10 lignes : ce qu'il doit faire étape par étape et ce que doit contenir sa réponse. C'est Prométhée qui agit lui-même avec ses outils (executer_commande pour les commandes, lire_fichier, chercher_fichiers, chercher_texte) : écris « Lance … avec executer_commande », jamais des consignes pour un humain (« Exécutez … »). Écris $ARGUMENTS à l'endroit où va l'argument de l'utilisateur.
Cite seulement des commandes PowerShell qui existent vraiment, avec leurs vrais paramètres, entre backticks.
Réponds uniquement en JSON."""
COMMAND_TEMPLATE = {"name": "ma-commande", "description": "Ce que fait cette commande.", "argument": "<cible>",
                    "prompt": "Fais … sur $ARGUMENTS.\n\n1. …\n2. …\n\nTermine par un résumé : …"}


class Commande(NamedTuple):
    """Une commande « / » intégrée. action : la méthode de PrometheeApp qui la traite (elle reçoit ce qui suit le nom)."""
    nom: str
    alias: tuple[str, ...]
    description: str
    action: str


# Le seul endroit où une commande intégrée est déclarée : le menu « / », l'aiguillage (app/commandes_slash.py) et les
# noms réservés (une commande personnalisée ne peut pas les prendre) partent tous de cette liste.
COMMANDS = [
    Commande("/aide", ("help", "?", "h"), "afficher l'aide", "cmd_aide"),
    Commande("/etat", ("état", "status", "statut"), "état de la plateforme : IA, moteur, périmètre, activité", "cmd_etat"),
    Commande("/clear", ("nouveau", "reset", "new"), "nouvelle conversation", "clear_conversation"),
    Commande("/compact", ("compacter", "resumer", "résumer"), "résumer la conversation pour libérer le contexte", "cmd_compact"),
    Commande("/reprendre", ("resume", "continuer", "sessions", "historique"), "reprendre une conversation précédente", "cmd_resume"),
    Commande("/memoire", ("memory", "mémoire"), "voir la mémoire PROMETHEE.md (/memoire ouvrir : la modifier)", "cmd_memoire"),
    Commande("/plan", (), "activer ou couper le mode plan (aussi Shift+Tab)", "cmd_plan"),
    Commande("/agents", ("agent",), "créer, voir et gérer les agents (sous-agents)", "cmd_agents"),
    Commande("/code", (), "IA de code : bascule automatique (on / off) et modèle utilisé", "cmd_code"),
    Commande("/commandes", ("commands",), "créer, voir et gérer tes commandes personnalisées", "cmd_commands"),
    Commande("/init", (), "écrire la mémoire PROMETHEE.md de ce dossier (Prométhée l'explore)", "cmd_init"),
    Commande("/contexte", ("context",), "ce qui remplit le contexte du modèle", "cmd_context"),
    Commande("/modele", ("model", "modèle", "models", "modeles", "modèles"), "lister les modèles ou en changer", "cmd_modele"),
    Commande("/copier", ("copy", "cp"), "copier la dernière réponse (/copier code : les blocs de code)", "cmd_copy"),
    Commande("/sortie", ("output",), "sortie complète de la dernière commande", "cmd_sortie"),
    Commande("/politique", ("policy",), "politique d'exécution : stricte ou souple, liste blanche", "cmd_politique"),
    Commande("/permissions", ("perms", "autorisations"), "autorisations de la session, débloquer ou ajouter une commande", "cmd_permissions"),
    Commande("/perimetre", ("périmètre", "scope", "cibles"), "cibles réseau que tu as le droit de tester", "cmd_perimetre"),
    Commande("/journal", ("log", "logs"), "dernières actions : commandes exécutées, refusées, fichiers écrits", "cmd_journal"),
    Commande("/recherche", ("web", "internet", "searxng"), "recherche web par SearXNG : état, on, off", "cmd_recherche"),
    Commande("/theme", ("thème", "fond"), "fond de l'interface : promethee ou terminal", "cmd_theme"),
    Commande("/sauver", ("save", "enregistrer"), "exporter la conversation en Markdown", "cmd_save"),
    Commande("/update", ("maj", "majour", "upgrade"), "mettre à jour Prométhée (réinstalle depuis GitHub)", "cmd_update"),
    Commande("/quitter", ("exit", "quit", "bye", "q"), "quitter Prométhée", "cmd_quitter"),
]
MENU_ROWS = 8


def find_command(name: str) -> Commande | None:
    """La commande intégrée qui porte ce nom ou cet alias (sans la barre), ou None."""
    return next((c for c in COMMANDS if name == c.nom[1:] or name in c.alias), None)


def builtin_command_names() -> set[str]:
    return {c.nom[1:] for c in COMMANDS} | {a for c in COMMANDS for a in c.alias}


def parse_command_file(text: str, path: Path, scope: str = "global") -> dict | None:
    """En-tête optionnel (description, argument) puis le texte envoyé à Prométhée."""
    meta: dict[str, str] = {}
    body = text.lstrip("\ufeff")  # BOM éventuel
    match = re.match(r"\s*---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|$)(.*)$", body, re.S)
    if match:
        for line in match.group(1).splitlines():
            key, sep, value = line.partition(":")
            if sep:
                meta[key.strip().lower()] = value.strip().strip("\"'")
        body = match.group(2)
    name = agent_slug(meta.get("nom") or meta.get("name") or path.stem)
    prompt = body.strip()
    if not name or not prompt:
        return None
    return {"name": name, "description": meta.get("description", ""),
            "argument": meta.get("argument") or meta.get("argument-hint") or "", "prompt": prompt,
            "scope": scope, "path": path}


def command_markdown(command: dict) -> str:
    lines = ["---", f"description: {' '.join(command['description'].split())}"]
    if command.get("argument"):
        lines.append(f"argument: {command['argument']}")
    return "\n".join(lines) + "\n---\n\n" + command["prompt"].strip() + "\n"


def list_custom_commands(cwd: Path) -> list[dict]:
    """Commandes globales puis celles du dossier (même nom : celle du dossier gagne). Les noms des commandes
    intégrées (/aide, /clear…) restent réservés."""
    found: dict[str, dict] = {}
    folders = [("global", COMMANDS_DIR)]
    local = cwd / LOCAL_COMMANDS
    if os.path.normcase(str(local)) != os.path.normcase(str(COMMANDS_DIR)):
        folders.append(("dossier", local))
    reserved = builtin_command_names()
    for scope, folder in folders:
        try:
            files = sorted(folder.glob("*.md"))
        except OSError:
            continue
        for path in files:
            try:
                command = parse_command_file(read_text_file(path)[0], path, scope)
            except (OSError, ValueError):
                continue
            if command and command["name"] not in reserved:
                found[command["name"]] = command
    return list(found.values())


def find_custom_command(name: str, cwd: Path) -> dict | None:
    slug = agent_slug(name)
    return next((c for c in list_custom_commands(cwd) if c["name"] == slug), None)


def expand_command(command: dict, args: str) -> str:
    """$ARGUMENTS = tout ce qui suit /nom ; $1, $2… = ses mots (les guillemets groupent)."""
    text = command["prompt"]
    words = [a or b for a, b in re.findall(r'"([^"]*)"|(\S+)', args)]
    text = re.sub(r"\$([1-9])", lambda m: words[int(m.group(1)) - 1] if int(m.group(1)) <= len(words) else "", text)
    if "$ARGUMENTS" in text:
        return text.replace("$ARGUMENTS", args.strip())
    return text + (f"\n\n{args.strip()}" if args.strip() else "")


# --------------------------------------------------------------------------- /init : mémoire du dossier
INIT_PROMPT = """Analyse le dossier courant ({cwd}) pour écrire sa mémoire : le fichier {path} (comme CLAUDE.md pour Claude Code), que tu reliras à chaque conversation dans ce dossier.
1. Liste ses fichiers avec chercher_fichiers (motif *), seul, et attends son résultat avant de lire quoi que ce soit.
2. Ensuite, lis avec lire_fichier les 5 fichiers les plus utiles DE CETTE LISTE (documentation, notes, scripts), en recopiant exactement leur chemin. Ne lis aucun fichier qui n'y figure pas.
3. Écris {path} avec ecrire_fichier : un titre, puis des puces courtes : à quoi sert ce dossier, ses fichiers et sous-dossiers importants (seulement ceux de la liste), les commandes ou outils qui apparaissent dans les fichiers lus, et les précautions qu'ils mentionnent. Rien d'inventé : pas de fichier, de commande ni de conseil général qui ne viennent pas de ce que tu as lu.{existing}"""
INIT_EXISTING = ("\nCe fichier existe déjà : lis-le d'abord, puis complète-le avec modifier_fichier, sans supprimer ce que "
                 "l'utilisateur y a écrit.")

