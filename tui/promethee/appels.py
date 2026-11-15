"""Appels d'outils du modèle : lecture des arguments, tri des appels lancés à l'aveugle."""
from __future__ import annotations

import json
from pathlib import Path

from .agents import AGENT_TOOL
from .consignes import READ_TOOL, SEARCH_TOOL_NAMES
from .fichiers import resolve_path


def call_args(call: dict) -> dict:
    args = (call.get("function") or {}).get("arguments") or {}
    if isinstance(args, str):
        try:
            args = json.loads(args)
        except json.JSONDecodeError:
            return {}
    return args if isinstance(args, dict) else {}


def prune_calls(calls: list[dict], cwd: Path) -> list[dict]:
    """Appels lancés « à l'aveugle » dans un même tour, que le modèle 8B fait souvent :
    - lancer_agent en plus de ses propres outils : il confie alors à l'agent une tâche hors sujet, puis croit son
      rapport plutôt que la vraie sortie → on garde seulement ses propres outils ;
    - chercher_fichiers ET lire_fichier de fichiers inventés (« fichier1.txt ») avant d'avoir vu le résultat
      → on garde la recherche et les lectures de fichiers qui existent : il lira les vrais au tour suivant."""
    names = [(c.get("function") or {}).get("name") for c in calls]
    if AGENT_TOOL in names and any(n != AGENT_TOOL for n in names):
        calls = [c for c, n in zip(calls, names) if n != AGENT_TOOL]
        names = [n for n in names if n != AGENT_TOOL]
    if any(n in SEARCH_TOOL_NAMES for n in names) and READ_TOOL in names:
        calls = [c for c, n in zip(calls, names) if n != READ_TOOL
                 or resolve_path(str(call_args(c).get("chemin") or "?"), cwd).is_file()]
    return calls
