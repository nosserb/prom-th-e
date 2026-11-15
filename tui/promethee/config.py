"""Réglages fixes de la TUI : modèle par défaut, dossier de données, limites d'exécution."""
from __future__ import annotations

from pathlib import Path

DEFAULT_MODEL = "promethee"
SAVE_DIR = Path.home() / "Documents" / "Promethee"

MAX_STEPS = 12              # nombre max d'allers-retours modèle -> commande par message (audit ≈ 6-8)
CMD_TIMEOUT = 300           # secondes avant d'arrêter une commande bloquée
MAX_TOOL_CHARS = 3500       # taille max d'une sortie renvoyée au modèle
CREATE_NO_WINDOW = 0x08000000
