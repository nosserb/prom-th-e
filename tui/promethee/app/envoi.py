"""Envoi d'un message, mode « ! », message système et estimation du contexte."""
from __future__ import annotations

import datetime as dt
import json
import time

from textual import work

from ..agents import agent_tool_def, agents_guide, list_agents
from ..completion import expand_attachments
from ..consignes import TOOLS, TOOL_GUIDE
from ..memoire import MEMORY_INTRO, read_memory
from ..recherche import search_answer_rules
from ..securite import is_dangerous
from ..shell import shell_message
from ..theme import DIM, YELLOW
from ..widgets import ToolCallView


class Envoi:
    """Partie de PrometheeApp : envoi d'un message, mode « ! », message système et estimation du contexte."""

    def send_message(self, text: str, content: str | None = None, intent: str | None = None,
                     mode: str | None = None) -> None:
        """Envoie un message (text = ce qui s'affiche ; content = ce que reçoit le modèle, si différent ;
        intent = ce que lit l'interpréteur à la place du texte affiché ; mode = « action » imposé)."""
        if self.generating:
            self.notify("Prométhée travaille encore. Esc pour l'interrompre.", severity="warning")
            return
        if self.tasks and all(t["state"] == "done" for t in self.tasks):
            self.tasks = []  # la tâche précédente est finie
        self.add_user(text)
        if not self.session_title:
            self.session_title = " ".join(text.split())[:70]
        expanded, notes = expand_attachments(content or text, self.cwd)
        for shown, summary, ok in notes:
            self.add_notice(f"Lu {shown} ({summary})" if ok else f"@{shown} : {summary}", DIM if ok else YELLOW)
        message = {"role": "user", "content": expanded}
        if expanded != text:
            message["display"] = text  # affiché (et utilisé par l'interpréteur) à la place du contenu complet
        if intent:
            message["intent"] = intent  # commande personnalisée, /init : l'interpréteur lit la vraie demande
        if mode:
            message["mode"] = mode
        self.messages.append(message)
        self.generating = True
        self.cancel_event.clear()
        self._run_plan = self.plan_mode
        self._spinner(True, "model")
        self.render_tasks()
        self.run_agent(list(self.messages), self.model, self.plan_mode)

    @work(thread=True, exclusive=True, group="generate")
    def run_shell(self, command: str, view: ToolCallView) -> None:
        """« ! commande » : tapée par toi. Une lecture part tout de suite ; une commande sensible, risquée ou hors
        politique te demande une confirmation ; un refus de la politique vaut aussi pour toi."""
        verdict = self._verdict(command)
        if verdict is not None and verdict.refusee:
            self.call_from_thread(view.set_refused, verdict.resume(), verdict.conseils())
            self.noter_refus(command, verdict, "toi")
            self.call_from_thread(self.finish_shell, command, None, "", "", False)
            return
        if is_dangerous(command) or (verdict is not None and not verdict.lecture):
            decision = self._wait_choice(lambda done: self.show_permission(command, "", done, verdict, direct=True))
            if decision != "yes":
                self.call_from_thread(view.set_denied)
                self.noter_commande(command, None, "", "annulée par toi", time.monotonic(), self.cwd, verdict, "refus", "toi")
                self.call_from_thread(self.finish_shell, command, None, "", "", False)
                return
        self.call_from_thread(view.set_running)
        self.call_from_thread(self._spinner, True, "command")
        started, where = time.monotonic(), self.cwd
        code, output, note = self._execute(command, verdict)
        self.noter_commande(command, code, output, note, started, where, verdict, "toi", "toi")
        self.last_output = output
        self.call_from_thread(view.set_result, code, output, note)
        self.call_from_thread(self.finish_shell, command, code, output, note)

    def finish_shell(self, command: str, code: int | None, output: str, note: str, ran: bool = True) -> None:
        self.generating = False
        self._spinner(False)
        if self._perm is not None:
            self.hide_permission()
        if not ran:
            return   # refusée par la politique ou annulée : rien n'a tourné, rien n'entre dans la conversation
        self.messages.append({"role": "user", "content": shell_message(command, code, output, note)})
        if not self.session_title:
            self.session_title = f"! {command}"[:70]
        self.ctx_used = max(self.ctx_used, self.estimate_tokens())
        self.update_status()
        self.save_session()
        self.call_after_refresh(self._follow)
        self._maybe_auto_compact()

    def memory_text(self) -> str:
        memory = read_memory(self.cwd)
        if not memory:
            return ""
        return MEMORY_INTRO + "".join(f"\n\n### Mémoire {label}\n{text}" for label, _, text in memory)

    def _system_extra(self) -> str:
        """Mémoire et résumé de la conversation compactée, ajoutés aux consignes du modèle."""
        extra = self.memory_text()
        if self.summary:
            extra += f"\n\n## Résumé de la conversation précédente (compactée)\n{self.summary}"
        return extra

    def search_system(self, search: dict) -> dict:
        """Consignes de la réponse qui suit une recherche web, comme la console : celles du modèle sans le guide des
        outils (aucune commande dans ce tour), puis les consignes de la recherche."""
        base = (self.model_system or "") + self._system_extra()
        rules = search_answer_rules(search)
        return {"role": "system", "content": f"{base}\n\n{rules}" if base else rules}

    def system_message(self) -> dict | None:
        extra = self._system_extra()
        if not self.supports_tools:
            if not extra:
                return None  # le SYSTEM du Modelfile s'applique
            return {"role": "system", "content": (self.model_system or "") + extra}
        guide = TOOL_GUIDE.format(cwd=self.cwd, date=dt.date.today().strftime("%d/%m/%Y"))
        agents = list_agents(self.cwd)
        if agents:
            guide += agents_guide(agents)
        return {"role": "system", "content": (self.model_system or "") + guide + extra}

    def request_tools(self) -> list[dict]:
        """Outils envoyés au modèle principal : commandes, fichiers, et lancer_agent s'il y a des agents."""
        agents = list_agents(self.cwd)
        return TOOLS + ([agent_tool_def(agents)] if agents else [])

    def estimate_tokens(self) -> int:
        """Estimation de la taille du contexte (≈ 3 caractères par jeton + définitions des outils)."""
        system = self.system_message() or {}
        chars = len(system.get("content", ""))
        for m in self.messages:
            chars += len(str(m.get("content") or ""))
            if m.get("tool_calls"):
                chars += len(json.dumps(m["tool_calls"], ensure_ascii=False))
        return int(chars / 3.0) + (1250 if self.supports_tools else 0)
