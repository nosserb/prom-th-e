"""Préférences gardées d'un lancement à l'autre : politique d'exécution, fond de l'interface et, quand la TUI n'est pas
reliée à la console, la recherche web (section « search », voir recherche.py)."""
from __future__ import annotations

import json
import os
from pathlib import Path

from .config import SAVE_DIR

FICHIER = SAVE_DIR / "preferences.json"
# politique : « stricte » (liste blanche appliquée) ou « souple » (le hors-liste passe à ta validation)
# fond : « promethee » (fond peint par l'application) ou « terminal » (fond de ton terminal)
DEFAUT = {"politique": "stricte", "fond": "promethee"}
VALEURS = {"politique": ("stricte", "souple"), "fond": ("promethee", "terminal")}


def _brut(cible: Path) -> dict:
    """Le fichier tel qu'il est enregistré, ou {} s'il est absent ou illisible."""
    try:
        saved = json.loads(cible.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return saved if isinstance(saved, dict) else {}


def _enregistrer(cible: Path, data: dict) -> None:
    cible.parent.mkdir(parents=True, exist_ok=True)
    tmp = cible.with_name(f".{cible.name}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, cible)


def lire(fichier: Path | None = None) -> dict[str, str]:
    """Préférences enregistrées. Une valeur absente, illisible ou inconnue prend sa valeur par défaut."""
    prefs = dict(DEFAUT)
    saved = _brut(fichier or FICHIER)
    for cle, permises in VALEURS.items():
        if saved.get(cle) in permises:
            prefs[cle] = saved[cle]
    return prefs


def ecrire(fichier: Path | None = None, **changements: str) -> dict[str, str]:
    """Enregistre les préférences modifiées et renvoie l'ensemble. Une valeur inconnue lève ValueError.
    Les autres sections du fichier (la recherche web) restent telles quelles."""
    cible = fichier or FICHIER
    prefs = lire(cible)
    for cle, valeur in changements.items():
        if valeur not in VALEURS.get(cle, ()):
            raise ValueError(f"valeur inconnue pour « {cle} » : {valeur}")
        prefs[cle] = valeur
    _enregistrer(cible, {**_brut(cible), **prefs})
    return prefs


def lire_section(nom: str, fichier: Path | None = None):
    """Une section enregistrée telle quelle (None si elle manque). C'est à l'appelant de la valider."""
    return _brut(fichier or FICHIER).get(nom)


def ecrire_section(nom: str, valeur, fichier: Path | None = None) -> None:
    """Enregistre une section sans toucher aux autres."""
    cible = fichier or FICHIER
    _enregistrer(cible, {**_brut(cible), nom: valeur})
