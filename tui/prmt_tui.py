"""Prométhée : interface de discussion dans le terminal (style Claude Code) pour Ollama.

Prométhée peut exécuter des commandes PowerShell sur la machine, mais CHAQUE commande doit
être validée par l'utilisateur (comme le mode par défaut de Claude Code).

Lancement :  prmt            (ou : python prmt_tui.py [-m MODELE])
Dépendance : textual (installé dans le venv .venv à côté de ce fichier)
"""
from __future__ import annotations

import importlib

from promethee.app import PrometheeApp, main

# Le code vit dans le paquet « promethee ». Ce fichier reste le point d'entrée du lanceur prmt, et les noms
# d'avant le découpage (prmt_tui.is_dangerous, prmt_tui.build_script…) y restent accessibles.
_MODULES = (
    "promethee.config",
    "promethee.theme",
    "promethee.ollama",
    "promethee.consignes",
    "promethee.securite",
    "promethee.shell",
    "promethee.fichiers",
    "promethee.appels",
    "promethee.conversation",
    "promethee.memoire",
    "promethee.agents",
    "promethee.commandes",
    "promethee.completion",
    "promethee.plan",
    "promethee.presse_papiers",
    "promethee.logo",
    "promethee.widgets",
    "promethee.textes",
    "promethee.app.ecran",
    "promethee.app.saisie",
    "promethee.app.taches",
    "promethee.app.notes",
    "promethee.app.definitions",
    "promethee.app.contexte",
    "promethee.app.envoi",
    "promethee.app.tour",
    "promethee.app.outils",
    "promethee.app.validation",
    "promethee.app.historique",
    "promethee.app.modele",
    "promethee.app.commandes_slash",
    "promethee.app.clavier",
    "promethee.app.application",
)


def __getattr__(name: str):
    for module in _MODULES:
        found = importlib.import_module(module)
        if hasattr(found, name):
            return getattr(found, name)
    raise AttributeError(f"module 'prmt_tui' has no attribute {name!r}")


__all__ = ["PrometheeApp", "main"]

if __name__ == "__main__":
    main()
