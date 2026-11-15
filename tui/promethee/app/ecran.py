"""Barre d'état, spinner et affichage dans la conversation."""
from __future__ import annotations

import random
import time

from rich.text import Text
from textual.widgets import Markdown, Static

from ..accueil import Accueil
from ..textes import SPINNER, VERBS
from ..theme import AGENT_COLOR, CODE_COLOR, DIM, MEMORY_COLOR, ORANGE, PLAN_COLOR, RED, SHELL_COLOR, YELLOW
from ..widgets import AgentView, AssistantMessage, SearchView, ToolCallView


class Ecran:
    """Partie de PrometheeApp : barre d'état, spinner et affichage dans la conversation."""

    # ------------------------------------------------------------------ barre d'état
    def set_hints(self, text: str | None = None, warn: bool = False) -> None:
        hints = self.query_one("#hints", Static)
        if text:
            hints.update(Text(text, style=f"bold {YELLOW}" if warn else DIM))
        elif self._perm is not None:
            hints.update(Text(self._perm.hint, style=DIM))
        elif self._comp_items:
            what = "lancer" if self._comp_kind == "/" else "joindre"
            hints.update(Text(f"↑↓ choisir · Tab compléter · Entrée {what} · Esc fermer", style=DIM))
        elif self.input.text.startswith("!"):
            hints.update(Text("! mode commande : une lecture part directement, le reste te demande une confirmation",
                              style=SHELL_COLOR))
        elif self._agent_draft is not None:
            what = ("Nouvel agent : décris son rôle et quand l'utiliser" if self._draft_kind == "agent"
                    else "Nouvelle commande : décris ce qu'elle doit faire")
            hints.update(Text(f"{what}, puis Entrée · Esc annuler", style=AGENT_COLOR))
        elif self.input.text.startswith("#"):
            hints.update(Text("# mode mémoire : Entrée enregistre cette note (mémoire globale ou du dossier)",
                              style=MEMORY_COLOR))
        elif self.plan_mode:
            hints.update(Text("⏸ mode plan : Prométhée propose un plan sans rien exécuter · Shift+Tab pour quitter",
                              style=PLAN_COLOR))
        else:
            hints.update(Text("/aide · Shift+Tab plan · Esc interrompre · Ctrl+C ×2 quitter", style=DIM))

    def update_status(self) -> None:
        parts = Text(style=DIM)
        if self.generating and self._turn_model and self._turn_model != self.model:
            parts.append(f"{self._turn_model} (code)", style=CODE_COLOR)
        else:
            parts.append(self.model, style=ORANGE)
        if self.model_state:
            parts.append(f" · {self.model_state}")
        elif not self.supports_tools:
            parts.append(" · sans commandes")
        # Politique : « stricte » au repos, « souple » et « validation manuelle » signalées (un mot, pas seulement une couleur)
        politique = self.politique
        relaxed = politique.libelle() != "politique stricte"
        parts.append(" · ")
        parts.append(("▲ " if relaxed else "") + politique.libelle(), style=YELLOW if relaxed else DIM)
        if self.num_ctx:
            pct = min(100, round(100 * self.ctx_used / self.num_ctx))
            style = f"bold {RED}" if pct >= 90 else YELLOW if pct >= 75 else DIM
            parts.append(" · ")
            if self.size.width >= 132:
                filled = min(8, round(8 * pct / 100))
                parts.append("▰" * filled, style=RED if pct >= 90 else YELLOW if pct >= 75 else ORANGE)
                parts.append("▱" * (8 - filled) + " ", style=DIM)
            parts.append(f"contexte {pct} %", style=style)
            if pct >= 90:
                parts.append(" (/compact conseillé)", style=f"bold {RED}")
        if self.last_tps:
            parts.append(f" · {self.last_tps:.0f} tok/s")
        self.query_one("#status", Static).update(parts)
        for panel in self.query(Accueil):
            panel.rafraichir()   # l'accueil montre le même état : modèle, politique

    def _tick_spinner(self) -> None:
        if not self.generating or self._perm is not None:
            return
        self._follow()
        now = time.monotonic()
        frame = SPINNER[int(now * 8) % len(SPINNER)]
        elapsed = int(now - self.spin_start)
        if self.spin_mode == "command":
            verb, detail, stop = "Exécution de la commande", f"{elapsed}s", "Esc pour l'arrêter"
        elif self.spin_mode == "check":
            verb, detail, stop = self.spin_verb, f"{elapsed}s", "Esc pour interrompre"
        elif self.spin_mode == "agent":
            verb = self.spin_verb
            detail = f"{elapsed}s" + (f" · ↓ {self.spin_tokens} tokens" if self.spin_tokens else "")
            stop = "Esc pour interrompre"
        else:
            verb = "Réflexion" if self.spin_thinking and not self.spin_tokens else self.spin_verb
            detail = f"{elapsed}s" + (f" · ↓ {self.spin_tokens} tokens" if self.spin_tokens else "")
            stop = "Esc pour interrompre"
        self.query_one("#spinner", Static).update(
            Text.assemble((f"{frame} ", ORANGE), (f"{verb}…", f"bold {ORANGE}"), (f" ({detail} · {stop})", DIM))
        )

    def _spinner(self, active: bool, mode: str | None = None, verb: str = "") -> None:
        if mode:
            self.spin_mode = mode
            self.spin_start = time.monotonic()
            if mode == "model":
                self.spin_tokens = 0
                self.spin_thinking = False
                self.spin_verb = random.choice(VERBS)
            elif mode == "check":
                self.spin_verb = verb or "Vérification"
            elif mode == "agent":
                self.spin_tokens = 0
                self.spin_verb = verb or "Agent au travail"
        spinner = self.query_one("#spinner", Static)
        spinner.set_class(active, "-active")
        if active:
            self._tick_spinner()

    # ------------------------------------------------------------------ affichage
    @staticmethod
    def user_widget(text: str) -> Static:
        lines = text.splitlines() or [text]
        shown = lines if len(lines) <= 12 else lines[:8]
        body = Text()
        for i, line in enumerate(shown):
            body.append("> " if i == 0 else "  ", style=f"bold {DIM}")
            body.append(line + ("\n" if i < len(shown) - 1 else ""), style=DIM)
        if len(lines) > len(shown):
            body.append(f"\n  … [+{len(lines) - len(shown)} lignes]", style=f"italic {DIM}")
        return Static(body, classes="user")

    def add_user(self, text: str) -> None:
        self.chat.mount(self.user_widget(text))
        self.call_after_refresh(self._follow)

    def add_notice(self, text: str, style: str = DIM) -> None:
        self.chat.mount(Static(Text.assemble(("⎿  ", DIM), (text, style)), classes="notice"))
        self.call_after_refresh(self._follow)

    def add_notice_md(self, markdown: str) -> None:
        self.chat.mount(Markdown(markdown, classes="notice-md"))
        self.call_after_refresh(self._follow)
        self.set_timer(0.2, self._follow)   # un tableau Markdown s'affiche un peu après : suivre sa vraie hauteur

    async def _new_bubble(self, text: str = "") -> AssistantMessage:
        bubble = AssistantMessage(text)
        await self.chat.mount(bubble)
        self.call_after_refresh(self._follow)
        return bubble

    async def _new_tool_view(self, command: str, label: str = "PowerShell",
                             waiting: str = "En attente de ta validation…") -> ToolCallView:
        view = ToolCallView(command, label, waiting)
        # Pendant le travail d'un agent, ses outils s'affichent en retrait dans son cadre
        await (self._tool_parent or self.chat).mount(view)
        self.call_after_refresh(self._follow)
        return view

    async def _new_search_view(self, requete: str) -> SearchView:
        view = SearchView(requete)
        await self.chat.mount(view)
        self.call_after_refresh(self._follow)
        return view

    async def _new_agent_view(self, name: str, task: str) -> AgentView:
        view = AgentView(name, task)
        await self.chat.mount(view)
        self.call_after_refresh(self._follow)
        return view

    def action_toggle_details(self) -> None:
        """Ctrl+O : afficher ou replier le détail du travail des agents."""
        views = [v for v in self.query(AgentView) if v.done]
        if not views:
            return
        self.show_details = not self.show_details
        for view in views:
            view.set_expanded(self.show_details)
