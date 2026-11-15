"""Actions du clavier : Esc, Ctrl+C, Ctrl+D, défilement."""
from __future__ import annotations

import threading
import time

from ..theme import DIM


class Clavier:
    """Partie de PrometheeApp : actions du clavier : Esc, Ctrl+C, Ctrl+D, défilement."""

    # ------------------------------------------------------------------ actions clavier
    def action_escape(self) -> None:
        if self._perm is not None:
            self._perm.resolve("no")
            return
        if self._comp_items:
            self.hide_completions()
            return
        if self._agent_draft is not None and not self.generating:
            what = "de l'agent" if self._draft_kind == "agent" else "de la commande"
            self.set_agent_draft(None)
            self.input.clear()
            self.add_notice(f"Création {what} annulée.", DIM)
            return
        if self.generating:
            self.interrompre()
        elif self.input.text:
            self.input.clear()
        else:
            # Esc deux fois de suite (saisie vide) : revenir à un message précédent, comme dans Claude Code
            now = time.monotonic()
            if now - self._esc_at < 0.8:
                self._esc_at = 0.0
                self.open_rewind()
            else:
                self._esc_at = now

    def interrompre(self) -> None:
        """Arrête le travail en cours : validation en attente, réponse du modèle, commande lancée."""
        if self._perm is not None:
            self._perm.resolve("no")
        self.cancel_event.set()
        resp = self._resp
        if resp is not None:
            threading.Thread(target=self._close_quietly, args=(resp,), daemon=True).start()
        self._kill_proc()

    @staticmethod
    def _close_quietly(resp) -> None:
        try:
            resp.close()
        except Exception:
            pass

    def action_ctrl_c(self) -> None:
        selected = None
        try:
            selected = self.screen.get_selected_text()
        except Exception:
            pass
        if not selected and self._perm is None and self.input.selected_text:
            selected = self.input.selected_text
        if selected:
            self.copy_text(selected)
            try:
                self.screen.clear_selection()
            except Exception:
                pass
            self.notify("Sélection copiée", timeout=2)
            return
        if self._perm is not None or self.generating:
            self.action_escape()
            return
        if self.input.text:
            self.input.clear()
            return
        now = time.monotonic()
        if now - self._ctrl_c_at < 2:
            self.exit()
            return
        self._ctrl_c_at = now
        self.set_hints("Appuie encore sur Ctrl+C pour quitter", warn=True)
        self.set_timer(2, self.set_hints)

    def action_ctrl_d(self) -> None:
        if self._perm is not None:
            return
        if self.input.text:
            self.input.action_delete_right()
        else:
            self.exit()

    def action_scroll_chat(self, direction: int) -> None:
        if direction < 0:
            self.chat.scroll_page_up()
        else:
            self.chat.scroll_page_down()
