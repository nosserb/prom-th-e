"""Validation par l'utilisateur et exécution des commandes."""
from __future__ import annotations

import os
import subprocess
import tempfile
import threading
import time
from pathlib import Path

from rich.text import Text
from textual.containers import Vertical

from ..config import CMD_TIMEOUT, CREATE_NO_WINDOW
from ..consignes import WRITE_TOOL
from ..fichiers import render_diff
from ..securite import can_auto_allow, is_dangerous, session_scope
from ..shell import CWD_MARK, build_script, decode_output, refreshed_env, tidy_output
from ..theme import DIM, RED
from ..widgets import ChoicePrompt, PermissionPrompt


class Validation:
    """Partie de PrometheeApp : validation par l'utilisateur et exécution des commandes."""

    # ------------------------------------------------------------------ validation des commandes et fichiers
    def _ask_permission(self, command: str, explanation: str, verdict=None) -> str:
        """Affiche la demande de validation et attend la réponse (appelé depuis le thread de l'agent)."""
        return self._wait_choice(lambda done: self.show_permission(command, explanation, done, verdict))

    def _wait_choice(self, show) -> str:
        answered = threading.Event()
        box: dict[str, str] = {}

        def done(decision: str) -> None:
            box["decision"] = decision
            answered.set()

        self.call_from_thread(show, done)
        while not answered.wait(0.1):
            if self.cancel_event.is_set():
                return "no"
        self.call_from_thread(self.hide_permission)
        return box.get("decision", "no")

    def show_permission(self, command: str, explanation: str, callback, verdict=None, direct: bool = False) -> None:
        """verdict : celui de la politique (None : validation manuelle). direct : commande « ! » tapée par toi."""
        # Une commande destructrice que tu as débloquée reste signalée en rouge
        dangerous = is_dangerous(command) or (verdict is not None and any(r.code == "unlocked" for r in verdict.raisons))
        # Option « ne plus demander » seulement pour les commandes simples, non risquées et, si la politique répond,
        # classées en lecture. Elle vaut pour le nom d'une lecture reconnue, sinon pour la ligne exacte.
        scope, items = session_scope(command) if can_auto_allow(command) and not direct else ("noms", [])
        if direct:
            prompt = PermissionPrompt(command, explanation, dangerous, [], callback, verdict=verdict,
                                      title="Exécuter ta commande", question="Tu l'as tapée toi-même : l'exécuter ?",
                                      refusal="Non (Esc)")
        else:
            prompt = PermissionPrompt(command, explanation, dangerous, items, callback, verdict=verdict, scope=scope)
        if self._agent_name:
            prompt.title += f"  ·  demandé par l'agent {self._agent_name}"
        self.show_prompt(prompt)

    def show_edit_permission(self, tool: str, path: Path, old: str | None, new: str, explanation: str,
                             outside: bool, callback, sensitive: str = "") -> None:
        diff, _, _ = render_diff(old, new, max_lines=max(8, self.size.height - 20))
        body = Text()
        body.append(f"  {path}\n", style="bold")
        if explanation:
            body.append(f"  {explanation}\n", style=DIM)
        body.append("\n")
        body.append_text(diff)
        if outside:
            body.append("\n\n  ⚠ Ce fichier est en dehors de ton dossier utilisateur : vérifie bien le chemin.",
                        style=f"bold {RED}")
        elif sensitive:
            body.append(f"\n\n  ⚠ Fichier sensible ({sensitive}) : il te sera toujours montré avant d'être écrit.",
                        style=f"bold {RED}")
        if old is None:
            title, question = "Créer un fichier", "Créer ce fichier ?"
        elif tool == WRITE_TOOL:
            title, question = "Remplacer le contenu d'un fichier", "Remplacer tout le contenu de ce fichier ?"
        else:
            title, question = "Modifier un fichier", "Appliquer ces modifications ?"
        options = [("yes", "Oui")]
        if not outside and not sensitive:
            options.append(("always", "Oui, et autoriser toutes les modifications de fichiers pendant cette session"))
        options.append(("no", "Non, et dire à Prométhée quoi faire autrement (Esc)"))
        if self._agent_name:
            title += f"  ·  demandé par l'agent {self._agent_name}"
        self.show_prompt(ChoicePrompt(title, body, question, options, callback, danger=outside or bool(sensitive),
                                      command=str(path)))

    def ask(self, title: str, body: Text | None, question: str, options: list[tuple[str, str]], on_choice,
            esc: str = "annuler", enter: str = "valider", danger: bool = False) -> ChoicePrompt:
        """Pose une question à choix sous la conversation. L'invite se referme, puis on_choice reçoit la réponse
        (« no » si tu fais Esc). esc et enter disent, dans l'aide du bas, ce que font ces deux touches."""
        def chosen(decision: str) -> None:
            if self._perm is prompt:
                self.hide_permission()
            on_choice(decision)

        prompt = ChoicePrompt(title, body, question, options, chosen, danger=danger)
        prompt.hint = f"↑↓ choisir · Entrée {enter} (ou tape le numéro) · Esc {esc}"
        self.show_prompt(prompt)
        return prompt

    def show_prompt(self, prompt: ChoicePrompt) -> None:
        self._perm = prompt
        self._comp_items = []
        self.render_completions()
        self._spinner(False)
        self.query_one("#input-box").display = False
        self.query_one("#bottom", Vertical).mount(prompt, before="#status-line")
        self.call_after_refresh(prompt.focus)
        self.set_hints()

    def hide_permission(self) -> None:
        prompt, self._perm = self._perm, None
        if prompt is not None:
            prompt.remove()
        self.query_one("#input-box").display = True
        self.input.focus()
        self.set_hints()

    def is_allowed(self, command: str, verdict=None) -> bool:
        """La commande peut-elle partir sans te la redemander ? Jamais si la politique ne la classe pas en lecture."""
        if not can_auto_allow(command) or (verdict is not None and not verdict.lecture):
            return False
        scope, items = session_scope(command)
        return all(w in self.allowed for w in items) if scope == "noms" else items[0] in self.allowed_lines

    def allow(self, command: str) -> None:
        if can_auto_allow(command):
            scope, items = session_scope(command)
            (self.allowed if scope == "noms" else self.allowed_lines).update(items)

    # ------------------------------------------------------------------ exécution (thread)
    def _execute(self, command: str, verdict=None) -> tuple[int | None, str, str]:
        # Script dans un .ps1 temporaire (UTF-8 avec BOM pour PowerShell 5.1) lancé avec -File :
        # avec -EncodedCommand, PowerShell renvoie les erreurs et Write-Host en XML (CLIXML).
        # verdict : une commande autorisée par la liste blanche s'exécute en mode de langage contraint.
        constrained = verdict is not None and verdict.mode_contraint
        script_path = ""
        try:
            fd, script_path = tempfile.mkstemp(prefix="prmt_", suffix=".ps1")
            with os.fdopen(fd, "w", encoding="utf-8-sig", newline="\r\n") as f:
                f.write(build_script(command, verdict.modules if constrained else (), constrained))
            proc = subprocess.Popen(
                ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script_path],
                cwd=str(self.cwd),
                env=refreshed_env(),
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                creationflags=CREATE_NO_WINDOW,
            )
            return self._wait(proc)
        except OSError as err:
            return None, f"Impossible de lancer PowerShell : {err}", ""
        finally:
            if script_path:
                try:
                    os.remove(script_path)
                except OSError:
                    pass

    def _wait(self, proc: subprocess.Popen) -> tuple[int | None, str, str]:
        self._proc = proc
        start = time.monotonic()
        chunks: list[bytes] = []
        note = ""
        try:
            while True:
                try:
                    out, _ = proc.communicate(timeout=0.25)
                    chunks.append(out or b"")
                    break
                except subprocess.TimeoutExpired:
                    if self.cancel_event.is_set():
                        note = "arrêtée par toi"
                    elif time.monotonic() - start > CMD_TIMEOUT:
                        note = f"arrêtée après {CMD_TIMEOUT // 60} min (délai dépassé)"
                    else:
                        continue
                    self._kill_proc()
                    try:
                        out, _ = proc.communicate(timeout=5)
                    except subprocess.TimeoutExpired:
                        out = b""   # un processus enfant garde la sortie ouverte : on n'attend pas davantage
                    chunks.append(out or b"")
                    break
        finally:
            self._proc = None
        output = decode_output(b"".join(chunks))
        # Suivi du dossier courant (cd / Set-Location) : on retire le marqueur où qu'il soit
        idx = output.rfind(CWD_MARK)
        if idx != -1:
            end = output.find("\n", idx)
            new_cwd = Path(output[idx + len(CWD_MARK): end if end != -1 else len(output)].strip())
            if new_cwd.is_dir():
                self.cwd = new_cwd
            output = output[:idx] + (output[end + 1:] if end != -1 else "")
        output = tidy_output(output)
        code = None if note else proc.returncode
        return code, output, note

    def _kill_proc(self) -> None:
        proc = self._proc
        if proc is not None and proc.poll() is None:
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)], capture_output=True, creationflags=CREATE_NO_WINDOW)
