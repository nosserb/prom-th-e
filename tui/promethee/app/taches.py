"""Mode plan et liste de tâches."""
from __future__ import annotations

import re

from rich.text import Text
from textual.widgets import Static

from ..plan import PLAN_APPROVED, command_keywords, plan_steps
from ..theme import DIM, GREEN, ORANGE


class Taches:
    """Partie de PrometheeApp : mode plan et liste de tâches."""

    # ------------------------------------------------------------------ mode plan
    def action_toggle_plan(self) -> None:
        if self._perm is None:
            self.set_plan_mode(not self.plan_mode)

    def set_plan_mode(self, on: bool) -> None:
        self.plan_mode = on
        self.query_one("#input-box").set_class(on, "-plan")
        self.set_hints()

    def offer_plan(self) -> None:
        """Après un plan : l'exécuter (retour en mode normal) ou continuer à l'affiner."""
        steps = plan_steps(self.last_answer)

        def chosen(decision: str) -> None:
            if decision != "go":
                return
            self.set_plan_mode(False)
            if len(steps) >= 2:
                self.start_tasks("plan", [{"title": t, "text": full, "action": action} for t, full, action in steps])
            self.send_message("Exécute le plan.", PLAN_APPROVED)

        options = [("go", "Oui : quitter le mode plan et l'exécuter (tu valideras chaque commande)"),
                   ("keep", "Non : rester en mode plan pour l'affiner (Esc)")]
        detail = Text(f"  {len(steps)} étapes : " + " · ".join(t for t, _, _ in steps), style=DIM) if steps else None
        self.ask("Plan prêt", detail, "Exécuter ce plan ?", options, chosen, esc="continuer à planifier")

    # ------------------------------------------------------------------ liste de tâches
    def start_tasks(self, kind: str, tasks: list[dict]) -> None:
        self.task_kind = kind
        self.tasks = [{"title": t["title"], "text": t.get("text", t["title"]), "pattern": t.get("pattern"),
                       "action": t.get("action", True), "state": "todo"} for t in tasks]
        self.render_tasks()

    def plan_steps_left(self) -> int:
        """Étapes du plan accepté qui demandent encore une commande ou un fichier (lu depuis le thread de l'agent)."""
        if self.task_kind != "plan":
            return 0
        return sum(1 for t in list(self.tasks) if t["state"] != "done" and t["action"])

    def task_progress(self, command: str, ok: bool) -> None:
        """Coche l'étape correspondant à une commande (ou un fichier) réellement exécutée avec succès."""
        todo = [t for t in self.tasks if t["state"] != "done"]
        if not ok or not todo:
            return
        if self.task_kind == "audit":
            hit = next((t for t in todo if t["pattern"] and re.search(t["pattern"], command, re.I)), None)
        else:
            words = command_keywords(command)
            steps = [t for t in todo if t["action"]] or todo
            hit = next((t for t in steps if any(w in t["text"].lower() for w in words)), None) or steps[0]
        if hit is not None:
            hit["state"] = "done"
            self.render_tasks()

    def render_tasks(self) -> None:
        box = self.query_one("#tasks", Static)
        if not self.tasks:
            box.display = False
            return
        done = sum(t["state"] == "done" for t in self.tasks)
        current = next((t for t in self.tasks if t["state"] != "done"), None) if self.generating else None
        text = Text()
        text.append(f"Tâches {done}/{len(self.tasks)}", style=f"bold {DIM}")
        for t in self.tasks:
            text.append("\n")
            if t["state"] == "done":
                text.append("  ☑ ", style=GREEN)
                text.append(t["title"], style=f"strike {DIM}")
            elif t is current:
                text.append("  ☐ ", style=ORANGE)
                text.append(t["title"], style=f"bold {ORANGE}")
            else:
                text.append("  ☐ ", style=DIM)
                text.append(t["title"])
        box.update(text)
        box.display = True
