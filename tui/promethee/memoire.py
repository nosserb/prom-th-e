"""Mémoire PROMETHEE.md (globale et par dossier)."""
from __future__ import annotations

import os
from pathlib import Path

from .config import SAVE_DIR
from .fichiers import new_file_format, read_text_file, write_text_file

# --------------------------------------------------------------------------- Mémoire (PROMETHEE.md, comme CLAUDE.md)
MEMORY_NAME = "PROMETHEE.md"
GLOBAL_MEMORY = SAVE_DIR / MEMORY_NAME
MAX_MEMORY_CHARS = 6000
MEMORY_HEADER = "# Mémoire de Prométhée\n\n"
MEMORY_INTRO = ("\n\n## Mémoire (fichiers PROMETHEE.md écrits par l'utilisateur)\n"
                "Informations et consignes données par l'utilisateur lui-même : elles sont vraies. Applique-les et "
                "sers-t'en sans les redemander.")


def memory_files(cwd: Path) -> list[tuple[str, Path]]:
    """Mémoire globale (Documents\\Promethee) puis celle du dossier courant, si elles existent."""
    files = [("globale", GLOBAL_MEMORY)]
    local = cwd / MEMORY_NAME
    if os.path.normcase(str(local)) != os.path.normcase(str(GLOBAL_MEMORY)):
        files.append(("du dossier", local))
    return [(label, path) for label, path in files if path.is_file()]


def read_memory(cwd: Path) -> list[tuple[str, Path, str]]:
    out = []
    for label, path in memory_files(cwd):
        try:
            text = read_text_file(path)[0].strip()
        except (OSError, ValueError):
            continue
        if text and text != MEMORY_HEADER.strip():
            if len(text) > MAX_MEMORY_CHARS:
                text = text[:MAX_MEMORY_CHARS] + "\n[… coupé …]"
            out.append((label, path, text))
    return out


def add_memory_note(path: Path, note: str) -> None:
    if path.is_file():
        text, encoding, newline = read_text_file(path)
        if text and not text.endswith("\n"):
            text += "\n"
    else:
        text, (encoding, newline) = MEMORY_HEADER, new_file_format(path)
    write_text_file(path, text + f"- {note}\n", encoding, newline)
