"""Compactage de la conversation et sessions enregistrées."""
from __future__ import annotations

import datetime as dt
import json
import os
import re

from .config import SAVE_DIR
from .shell import SHELL_TAG

# --------------------------------------------------------------------------- Compactage de la conversation
AUTO_COMPACT_PCT = 80  # compactage automatique quand le contexte dépasse ce pourcentage
COMPACT_SYSTEM = """Tu résumes une conversation entre un utilisateur et Prométhée (assistant de cybersécurité qui exécute des commandes et modifie des fichiers sur le PC Windows de l'utilisateur), pour que Prométhée puisse la continuer sans l'historique complet.
Écris en français, en puces courtes, 250 mots maximum, avec ces parties :
- Objectif : ce que veut l'utilisateur, demandes en cours.
- Faits établis : informations obtenues avec leurs VALEURS EXACTES (adresses IP, ports, chemins, noms, versions, résultats de commandes).
- Fait : commandes lancées, fichiers créés ou modifiés.
- Reste à faire.
Recopie les valeurs telles quelles. N'invente rien : ce qui n'est pas dans la conversation ne doit pas apparaître."""


def conversation_transcript(messages: list[dict], summary: str = "", max_chars: int = 18_000) -> str:
    parts = [f"[Résumé d'une partie plus ancienne]\n{summary}"] if summary else []
    for m in messages:
        content = (m.get("content") or "").strip()
        if m["role"] == "user":
            parts.append(("Commande lancée par l'utilisateur : " + content[len(SHELL_TAG):].strip()[:1500])
                         if content.startswith(SHELL_TAG) else f"Utilisateur : {content}")
        elif m["role"] == "assistant":
            if content:
                parts.append(f"Prométhée : {content}")
            for call in m.get("tool_calls") or []:
                fn = call.get("function") or {}
                args = fn.get("arguments") or {}
                if isinstance(args, dict):
                    shown = args.get("commande") or args.get("chemin") or json.dumps(args, ensure_ascii=False)
                else:
                    shown = str(args)
                parts.append(f"Prométhée utilise {fn.get('name', '?')} : {str(shown)[:300]}")
        elif m["role"] == "tool":
            parts.append(f"Résultat : {content[:1200]}" + (" […]" if len(content) > 1200 else ""))
    text = "\n\n".join(parts)
    if len(text) > max_chars:  # on garde le début (contexte) et surtout la fin (le plus récent)
        text = text[:3000] + "\n\n[… partie du milieu coupée …]\n\n" + text[-(max_chars - 3000):]
    return text


# --------------------------------------------------------------------------- Sessions (reprise)
SESSIONS_DIR = SAVE_DIR / "sessions"


def new_session_id() -> str:
    return dt.datetime.now().strftime("%Y-%m-%d_%H-%M-%S") + "-" + os.urandom(2).hex()


def list_sessions(limit: int = 9) -> list[dict]:
    if not SESSIONS_DIR.is_dir():
        return []
    files = sorted(SESSIONS_DIR.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
    sessions = []
    for path in files:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if data.get("messages") or data.get("summary"):
            sessions.append(data)
        if len(sessions) >= limit:
            break
    return sessions


def describe_when(iso: str) -> str:
    try:
        when = dt.datetime.fromisoformat(iso)
    except (TypeError, ValueError):
        return "?"
    today = dt.date.today()
    if when.date() == today:
        return f"aujourd'hui {when:%H:%M}"
    if when.date() == today - dt.timedelta(days=1):
        return f"hier {when:%H:%M}"
    return f"{when:%d/%m %H:%M}"


def parse_tool_result(content: str) -> tuple[int | None, str]:
    """Code de sortie et sortie d'un résultat d'outil enregistré (pour réafficher une conversation)."""
    content = re.split(r"\n\n\((?:Indice|Rappel)", content, maxsplit=1)[0]
    head, _, body = content.partition("\n")
    match = re.match(r"Code de sortie : (-?\d+)", head)
    if match:
        return int(match.group(1)), body
    return None, body
