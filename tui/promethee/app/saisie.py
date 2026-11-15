"""Autocompletion de la saisie ( / et @ )."""
from __future__ import annotations

import re

from rich.text import Text
from textual.widgets import Static

from ..commandes import MENU_ROWS
from ..completion import (
    AT_TOKEN, agent_completions, command_completions, custom_command_completions, file_completions,
)
from ..theme import DIM, ORANGE
from ..widgets import PromptInput


class Saisie:
    """Partie de PrometheeApp : autocompletion de la saisie ( / et @ )."""

    # ------------------------------------------------------------------ autocomplétion ( / et @ )
    def at_token(self) -> tuple[str, int] | None:
        """« @chemin » en cours de frappe juste avant le curseur : (chemin, colonne du @)."""
        row, col = self.input.cursor_location
        match = AT_TOKEN.search(self.input.document.get_line(row)[:col])
        return (match.group(1), match.start()) if match else None

    def update_completions(self) -> None:
        items: list[tuple[str, str, str]] = []
        kind = ""
        text = self.input.text
        if self._perm is None and text != self._comp_dismissed:
            self._comp_dismissed = None
            if text.startswith("/") and not re.search(r"\s", text):
                items, kind = command_completions(text) + custom_command_completions(text, self.cwd), "/"
            else:
                token = self.at_token()
                if token is not None:
                    # Fichiers d'abord (le plus courant) ; les agents passent devant dès « @ag… »
                    agents, files = agent_completions(token[0], self.cwd), file_completions(token[0], self.cwd)
                    first = len(token[0]) >= 2 and "agent-".startswith(token[0].lower()[:6])
                    items, kind = (agents + files if first else files + agents), "@"
        if [i[0] for i in items] != [i[0] for i in self._comp_items]:
            self._comp_index = 0
        self._comp_items, self._comp_kind = items, kind
        self.render_completions()
        self.set_hints()

    def render_completions(self) -> None:
        menu = self.query_one("#completions", Static)
        items = self._comp_items
        if not items:
            menu.display = False
            return
        start = max(0, min(self._comp_index - MENU_ROWS // 2, len(items) - MENU_ROWS))
        shown = items[start:start + MENU_ROWS]
        width = max(len(label) for _, label, _ in shown) + 3
        text = Text()
        for k, (_, label, desc) in enumerate(shown):
            selected = start + k == self._comp_index
            text.append(("❯ " if selected else "  ") + label.ljust(width), style=f"bold {ORANGE}" if selected else "")
            text.append(desc, style=ORANGE if selected else DIM)
            if k < len(shown) - 1:
                text.append("\n")
        if len(items) > len(shown):
            text.append(f"\n  … {len(items)} au total", style=f"italic {DIM}")
        menu.update(text)
        menu.display = True

    def move_completion(self, delta: int) -> None:
        if self._comp_items:
            self._comp_index = (self._comp_index + delta) % len(self._comp_items)
            self.render_completions()

    def hide_completions(self) -> None:
        self._comp_dismissed = self.input.text
        self._comp_items = []
        self.render_completions()
        self.set_hints()

    def accept_completion(self, submit: bool = False) -> None:
        if not self._comp_items:
            return
        value = self._comp_items[self._comp_index][0]
        if self._comp_kind == "/":
            self.input.load_text(value if submit else value + " ")
            self.input.move_cursor(self.input.document.end)
            if submit:
                self.input.post_message(PromptInput.Submitted(value))
            return
        token = self.at_token()
        if token is None:
            return
        row, col = self.input.cursor_location
        insert = "@" + value + ("" if value.endswith("\\") else " ")  # dossier : on continue la complétion
        self.input.replace(insert, (row, token[1]), (row, col))
        self.input.move_cursor((row, token[1] + len(insert)))

    def action_complete(self) -> None:
        if self._comp_items and self._perm is None:
            self.accept_completion(submit=False)
