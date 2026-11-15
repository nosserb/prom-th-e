"""Journal des actions de la TUI : un fichier JSONL en ajout seul, au même format que celui de la console.

Chaque commande exécutée, refusée ou annulée, chaque fichier écrit, chaque recherche web et chaque changement de
politique y laisse une ligne. La console web lit ce fichier (sans y écrire) pour son tableau de bord ; la TUI lit
aussi celui de la console pour /journal et /etat. Écrire dans le journal ne doit jamais faire échouer
une action : toute erreur d'écriture est ignorée.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import secrets
import threading
from pathlib import Path

from .config import SAVE_DIR

FICHIER = SAVE_DIR / "journal.jsonl"
ARCHIVE = SAVE_DIR / "journal-archive.jsonl"
TAILLE_MAX = 4_000_000        # au-delà, le fichier devient l'archive et un nouveau commence
QUEUE_SORTIE = 800            # fin de la sortie d'une commande gardée dans le journal
TITRE_MAX = 120
TYPES = ("command", "refusal", "audit", "ai", "search", "scope", "settings", "security", "system")
ISSUES = ("ok", "error", "refused", "cancelled", "info")
_verrou = threading.Lock()


def noter(kind: str, outcome: str, title: str, detail: str = "", fichier: Path | None = None,
          donnees: dict | None = None, **data) -> dict | None:
    """Ajoute une entrée. Renvoie l'entrée écrite, ou None si l'écriture a échoué.
    data : les valeurs None sont omises. donnees : gardées telles quelles, None compris (la console écrit « place: null »)."""
    if kind not in TYPES or outcome not in ISSUES:
        raise ValueError(f"entrée de journal inconnue : {kind} / {outcome}")
    title = " ".join(title.split())
    entry: dict = {
        "id": secrets.token_hex(8),
        "at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "kind": kind,
        "outcome": outcome,
        "title": title if len(title) <= TITRE_MAX else title[:TITRE_MAX] + "…",
    }
    if detail:
        entry["detail"] = detail
    entry["data"] = {**(donnees or {}), "origin": "tui", **{k: v for k, v in data.items() if v is not None}}
    cible = fichier or FICHIER
    try:
        with _verrou:
            cible.parent.mkdir(parents=True, exist_ok=True)
            try:
                if cible.stat().st_size > TAILLE_MAX:
                    os.replace(cible, cible.with_name(ARCHIVE.name))
            except OSError:
                pass
            with open(cible, "a", encoding="utf-8", newline="\n") as f:
                f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    except OSError:
        return None
    return entry


def _lignes(fichier: Path, maximum: int) -> list[dict]:
    try:
        with open(fichier, encoding="utf-8") as f:
            brut = f.readlines()[-maximum:]
    except OSError:
        return []
    entries = []
    for ligne in brut:
        try:
            entry = json.loads(ligne)
        except ValueError:
            continue   # ligne abîmée (arrêt brutal pendant une écriture)
        if (isinstance(entry, dict) and isinstance(entry.get("at"), str) and isinstance(entry.get("title"), str)
                and entry.get("kind") in TYPES and entry.get("outcome") in ISSUES):
            entries.append(entry)
    return entries


def lire(fichiers: list[Path] | None = None, maximum: int = 5000) -> list[dict]:
    """Entrées des journaux donnés (par défaut celui de la TUI), de la plus ancienne à la plus récente."""
    entries: list[dict] = []
    for fichier in fichiers or [FICHIER]:
        entries += _lignes(fichier, maximum)
    entries.sort(key=lambda e: e["at"])
    return entries[-maximum:]


def _moment(entry: dict) -> dt.datetime | None:
    try:
        return dt.datetime.fromisoformat(entry["at"].replace("Z", "+00:00")).astimezone()
    except ValueError:
        return None


def bilan(entries: list[dict], maintenant: dt.datetime | None = None, jours: int = 7) -> dict:
    """Commandes exécutées, en échec et refusées : aujourd'hui et sur les derniers jours, par interface."""
    now = (maintenant or dt.datetime.now()).astimezone()
    debut = (now - dt.timedelta(days=jours - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
    vide = {"executees": 0, "echecs": 0, "refusees": 0, "annulees": 0}
    compte = {"jour": dict(vide), "periode": dict(vide), "jours": jours, "tui": 0, "console": 0, "derniere": None}
    cles = {"ok": "executees", "error": "echecs", "cancelled": "annulees"}
    for entry in entries:
        if entry["kind"] not in ("command", "refusal"):
            continue
        quand = _moment(entry)
        if quand is None or quand < debut:
            continue
        # Une commande que tu as refusée ou arrêtée n'est pas un échec : elle est comptée à part
        cle = "refusees" if entry["kind"] == "refusal" else cles.get(entry["outcome"], "echecs")
        compte["periode"][cle] += 1
        if quand.date() == now.date():
            compte["jour"][cle] += 1
        compte["tui" if (entry.get("data") or {}).get("origin") == "tui" else "console"] += 1
        compte["derniere"] = entry
    return compte
