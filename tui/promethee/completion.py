"""Menus d'autocomplétion ( / et @ ) et fichiers joints avec @chemin."""
from __future__ import annotations

import os
import re
from pathlib import Path

from .agents import list_agents
from .commandes import COMMANDS, list_custom_commands
from .fichiers import read_text_file, resolve_path, show_path


def command_completions(typed: str) -> list[tuple[str, str, str]]:
    """(texte à insérer, libellé, description) des commandes qui commencent par ce qui est tapé."""
    word = typed[1:].lower()
    return [(c.nom, c.nom, c.description) for c in COMMANDS
            if c.nom[1:].startswith(word) or any(a.startswith(word) for a in c.alias)]


def custom_command_completions(typed: str, cwd: Path) -> list[tuple[str, str, str]]:
    word = typed[1:].lower()
    items = []
    for command in list_custom_commands(cwd):
        if command["name"].startswith(word):
            label = f"/{command['name']}" + (f" {command['argument']}" if command.get("argument") else "")
            desc = " ".join(command["description"].split())
            items.append((f"/{command['name']}", label, "perso · " + (desc[:70] + "…" if len(desc) > 70 else desc)))
    return items


AT_TOKEN = re.compile(r'(?:^|(?<=\s))@("[^"]*|[^\s"]*)$')  # « @chemin » en cours de frappe, juste avant le curseur


def human_size(n: int) -> str:
    if n < 1024:
        return f"{n} o"
    if n < 1024 ** 2:
        return f"{n / 1024:.0f} Ko"
    return f"{n / 1024 ** 2:.1f} Mo"


def file_completions(token: str, cwd: Path, limit: int = 40) -> list[tuple[str, str, str]]:
    raw = token.lstrip('"').replace("/", "\\")
    folder, _, prefix = raw.rpartition("\\")
    base = resolve_path(folder + "\\", cwd) if folder else cwd
    entries = []
    try:
        with os.scandir(base) as it:
            for i, entry in enumerate(it):
                if i > 3000:
                    break
                name = entry.name
                if not name.lower().startswith(prefix.lower()) or (name.startswith(".") and not prefix.startswith(".")):
                    continue
                try:
                    is_dir = entry.is_dir()
                except OSError:
                    continue
                entries.append((not is_dir, name.lower(), name, is_dir, entry))
    except OSError:
        return []
    items = []
    for _, _, name, is_dir, entry in sorted(entries)[:limit]:
        value = (folder + "\\" if folder else "") + name + ("\\" if is_dir else "")
        if is_dir:
            desc = "dossier"
        else:
            try:
                desc = human_size(entry.stat().st_size)
            except OSError:
                desc = ""
        if " " in value:  # chemin avec espaces : entre guillemets (laissés ouverts pour un dossier)
            value = f'"{value}' if is_dir else f'"{value}"'
        items.append((value, "@" + value.strip('"'), desc))
    return items


def agent_completions(token: str, cwd: Path) -> list[tuple[str, str, str]]:
    """Agents proposés en tête du menu « @ » (comme @agent-… dans Claude Code)."""
    typed = token.lower()
    if '"' in typed or "\\" in typed:
        return []
    items = []
    for agent in list_agents(cwd):
        value = f"agent-{agent['name']}"
        if value.startswith(typed):
            desc = " ".join(agent["description"].split())
            items.append((value, "@" + value, "agent · " + (desc[:70] + "…" if len(desc) > 70 else desc)))
    return items


# --------------------------------------------------------------------------- Fichiers joints avec @chemin
AT_REF = re.compile(r'(?:^|(?<=\s))@(?:"([^"]+)"?|([^\s"]+))')
MAX_ATTACH_CHARS = 8000


def expand_attachments(text: str, cwd: Path) -> tuple[str, list[tuple[str, str, bool]]]:
    """Ajoute au message le contenu des fichiers cités avec @chemin.
    Renvoie (texte pour le modèle, [(chemin affiché, résumé, réussi)])."""
    blocks: list[str] = []
    notes: list[tuple[str, str, bool]] = []
    seen: set[str] = set()
    for match in AT_REF.finditer(text):
        raw = (match.group(1) or match.group(2) or "").strip()
        path = resolve_path(raw, cwd)
        if not path.exists():  # « regarde @log.txt, stp » : ponctuation collée
            path = resolve_path(raw.rstrip(",.;:!?)»'"), cwd)
        if not path.exists():
            if re.search(r"[.\\/]", raw):
                notes.append((raw, "introuvable, non joint", False))
            continue
        key = os.path.normcase(str(path))
        if key in seen:
            continue
        seen.add(key)
        shown = show_path(path, cwd)
        if path.is_dir():
            try:
                names = sorted(e.name + ("\\" if e.is_dir() else "") for e in os.scandir(path))
            except OSError as err:
                notes.append((shown, f"illisible ({err})", False))
                continue
            blocks.append(f"[Contenu du dossier {path} : {len(names)} éléments]\n" + "\n".join(names[:200])
                          + ("\n[…]" if len(names) > 200 else ""))
            notes.append((shown, f"{len(names)} éléments listés", True))
            continue
        try:
            content = read_text_file(path)[0]
        except (OSError, ValueError) as err:
            notes.append((shown, f"non joint : {err}", False))
            continue
        n = content.count("\n") + (0 if content.endswith("\n") or not content else 1)
        if len(content) > MAX_ATTACH_CHARS:
            content = (content[:MAX_ATTACH_CHARS] + f"\n[… coupé : {n} lignes au total. Pour la suite, utilise "
                       "lire_fichier avec debut et fin …]")
        blocks.append(f"[Fichier joint : {path}]\n```\n{content.rstrip()}\n```")
        notes.append((shown, f"{n} ligne{'s' if n > 1 else ''}", True))
    if not blocks:
        return text, notes
    return text + "\n\n" + "\n\n".join(blocks), notes
