"""Client HTTP d'Ollama (API locale)."""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.request

# --------------------------------------------------------------------------- Ollama
def ollama_url() -> str:
    host = os.environ.get("OLLAMA_HOST", "").strip() or "127.0.0.1:11434"
    if "://" not in host:
        host = "http://" + host
    host = host.replace("0.0.0.0", "127.0.0.1").rstrip("/")
    if host.count(":") == 1:  # pas de port précisé
        host += ":11434"
    return host


OLLAMA = ollama_url()


def api(path: str, payload: dict | None = None, timeout: float = 30, on_open=None) -> dict:
    """Appel à l'API d'Ollama. on_open reçoit la réponse dès qu'elle est ouverte : la fermer depuis un autre fil
    interrompt la lecture (Esc pendant un appel long)."""
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        OLLAMA + path,
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST" if data is not None else "GET",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        if on_open is not None:
            on_open(resp)
        return json.loads(resp.read().decode("utf-8"))


def context_from_env(default: int = 4096) -> int:
    """Taille de contexte par défaut d'Ollama (OLLAMA_CONTEXT_LENGTH), si le modèle n'en fixe pas."""
    try:
        value = int(os.environ.get("OLLAMA_CONTEXT_LENGTH") or default)
    except ValueError:
        return default
    return value if value > 0 else default


def http_error_text(err: urllib.error.HTTPError) -> str:
    try:
        return json.loads(err.read().decode("utf-8")).get("error", str(err))
    except Exception:
        return str(err)
