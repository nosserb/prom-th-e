"""Chargement, liste et changement de modèle."""
from __future__ import annotations

import re
import urllib.error

from textual import work

from ..ollama import OLLAMA, api, context_from_env, http_error_text
from ..theme import RED


class Modele:
    """Partie de PrometheeApp : chargement, liste et changement de modèle."""

    # ------------------------------------------------------------------ modèle
    def _set_model_state(self, model: str, state: str) -> None:
        """État affiché du modèle. Ignoré si tu as changé de modèle entre-temps (deux /modele rapprochés)."""
        if model == self.model:
            self.model_state = state
            self.update_status()

    def read_model(self, model: str) -> tuple[str, str]:
        """Lit les caractéristiques du modèle auprès d'Ollama (fil de travail).
        Renvoie ("", "") si tout va bien, sinon (état à afficher, message d'erreur)."""
        try:
            info = api("/api/show", {"model": model}, timeout=15)
        except urllib.error.HTTPError as err:
            return "introuvable", f"Modèle « {model} » : {http_error_text(err)}. Tape /modele pour voir la liste."
        except Exception as err:
            return "Ollama injoignable", (f"Ollama ne répond pas sur {OLLAMA} ({err}). Lance l'application Ollama : "
                                          "Prométhée réessaiera à ton prochain message.")
        if model != self.model:
            return "", ""
        match = re.search(r"num_ctx\s+(\d+)", info.get("parameters") or "")
        self.num_ctx = int(match.group(1)) if match else context_from_env()
        details = info.get("details") or {}
        self.model_desc = " ".join(x for x in (details.get("parameter_size"), details.get("quantization_level")) if x)
        self.model_system = info.get("system") or ""
        self.supports_tools = "tools" in (info.get("capabilities") or [])
        self.supports_thinking = "thinking" in (info.get("capabilities") or [])
        self._caps.pop(model, None)
        return "", ""

    @work(thread=True, exclusive=True, group="model")
    def load_model(self) -> None:
        model = self.model
        state, problem = self.read_model(model)
        if problem:
            self.call_from_thread(self._set_model_state, model, state)
            if model == self.model:
                self.call_from_thread(self.add_notice, problem, f"bold {RED}")
            return
        self.call_from_thread(self._set_model_state, model, "chargement…")
        try:
            api("/api/chat", {"model": model, "messages": []}, timeout=300)  # précharge en mémoire GPU
            self._loaded_model = model
            self.call_from_thread(self._set_model_state, model, "")
            self._check_gpu(model)
        except Exception as err:
            self.call_from_thread(self._set_model_state, model, "erreur de chargement")
            if model == self.model:
                self.call_from_thread(self.add_notice, f"Chargement impossible : {err}", f"bold {RED}")

    @work(thread=True, exclusive=True, group="model")
    def list_models(self, switch_to: str | None) -> None:
        try:
            models = sorted((m for m in api("/api/tags", timeout=10).get("models", []) if m.get("name")),
                            key=lambda m: m["name"])
        except Exception as err:
            self.call_from_thread(self.add_notice, f"Ollama ne répond pas sur {OLLAMA} ({err}).", f"bold {RED}")
            return
        names = [m["name"] for m in models]
        short = [n[:-7] if n.endswith(":latest") else n for n in names]
        if switch_to:
            wanted = switch_to[:-7] if switch_to.endswith(":latest") else switch_to
            if wanted not in short:
                self.call_from_thread(self.add_notice, f"Modèle « {switch_to} » introuvable. Tape /modele pour voir la liste.", f"bold {RED}")
                return
            self.call_from_thread(self._switch_model, wanted)
            return
        try:
            loaded = {m.get("name") for m in api("/api/ps", timeout=6).get("models") or []}
        except Exception:
            loaded = set()   # la liste reste utile sans savoir lesquels sont en mémoire

        def detail(m: dict) -> str:
            d = m.get("details") or {}
            parts = [x for x in (d.get("parameter_size"), d.get("quantization_level")) if x]
            if m.get("size"):
                parts.append(f"{m['size'] / 1e9:.1f} Go".replace(".", ","))
            if m["name"] in loaded:
                parts.append("en mémoire")
            return " · " + " · ".join(parts) if parts else ""

        lines = "\n".join(f"- `{n}`{detail(m)}" + ("  ← actuel" if n == self.model else "")
                          + ("  ← IA de code" if n == self.code_model and n != self.model else "")
                          for n, m in zip(short, models))
        self.call_from_thread(self.add_notice_md, f"**Modèles installés** (change avec `/modele <nom>`)\n\n{lines}")

    def _switch_model(self, name: str) -> None:
        self.model = name
        self.num_ctx = None
        self.last_tps = None
        self.model_state = "chargement…"
        self.update_status()
        self.add_notice(f"Modèle changé : {name} (la conversation continue, /clear pour repartir de zéro)")
        self.load_model()
