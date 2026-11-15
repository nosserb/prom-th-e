"""Mémoire « # » : enregistrer, afficher, ouvrir."""
from __future__ import annotations

import os
import subprocess

from rich.text import Text

from ..config import CREATE_NO_WINDOW
from ..fichiers import HOME, new_file_format, show_path, write_text_file
from ..memoire import GLOBAL_MEMORY, MEMORY_HEADER, MEMORY_NAME, add_memory_note, read_memory
from ..theme import DIM, GREEN, MEMORY_COLOR, RED


class Notes:
    """Partie de PrometheeApp : mémoire « # » : enregistrer, afficher, ouvrir."""

    # ------------------------------------------------------------------ mémoire « # »
    def ask_memory_target(self, note: str) -> None:
        local = self.cwd / MEMORY_NAME
        targets = {"global": ("globale", GLOBAL_MEMORY)}
        options = [("global", "Mémoire globale : pour toutes les conversations")]
        body = Text.assemble((f"  {note}\n\n", "bold"), (f"  globale : {GLOBAL_MEMORY}", DIM))
        if os.path.normcase(str(local)) != os.path.normcase(str(GLOBAL_MEMORY)):
            targets["local"] = ("du dossier", local)
            options.append(("local", f"Mémoire de ce dossier : seulement quand tu travailles dans {self.cwd.name or self.cwd}"))
            body.append(f"\n  dossier : {local}", style=DIM)
        options.append(("no", "Annuler (Esc)"))

        def chosen(decision: str) -> None:
            if decision not in targets:
                return
            label, path = targets[decision]
            try:
                add_memory_note(path, note)
            except (OSError, ValueError) as err:
                self.add_notice(f"Impossible d'écrire dans {path} : {err}", f"bold {RED}")
                return
            self.add_notice(f"# {note}  →  noté dans la mémoire {label} ({show_path(path, HOME)})", MEMORY_COLOR)
            self.ctx_used = max(self.ctx_used, self.estimate_tokens())
            self.update_status()

        self.ask("Ajouter à la mémoire", body, "Où enregistrer cette information ?", options, chosen)

    def show_memory(self) -> None:
        memory = read_memory(self.cwd)
        if not memory:
            self.add_notice(f"Mémoire vide. Ajoute une information en commençant ton message par # (par exemple "
                            f"« # je suis étudiant en BTS SIO »). Fichier : {GLOBAL_MEMORY}")
            return
        parts = [f"**Mémoire {label}** (`{path}`)\n\n{text}" for label, path, text in memory]
        self.add_notice_md("\n\n".join(parts) + "\n\n*`/memoire ouvrir` pour la modifier · `# …` pour ajouter une ligne*")

    def open_memory(self) -> None:
        try:
            if not GLOBAL_MEMORY.is_file():
                write_text_file(GLOBAL_MEMORY, MEMORY_HEADER, *new_file_format(GLOBAL_MEMORY))
            subprocess.Popen(["notepad.exe", str(GLOBAL_MEMORY)], creationflags=CREATE_NO_WINDOW)
        except OSError as err:
            self.add_notice(f"Impossible d'ouvrir {GLOBAL_MEMORY} : {err}", f"bold {RED}")
            return
        self.add_notice(f"Mémoire ouverte dans le Bloc-notes ({GLOBAL_MEMORY}). Les changements comptent dès ton "
                        "prochain message.", GREEN)
