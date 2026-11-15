"""Écran d'accueil : l'état de la session (modèle, politique, dossier, mémoire) puis les gestes à connaître."""
from __future__ import annotations

from rich.text import Text
from textual.widgets import Static

from .memoire import read_memory
from .theme import DIM, GREEN, ORANGE, RED, YELLOW


class Accueil(Static):
    """Panneau d'accueil. Ses lignes d'état suivent l'application : rafraichir() après chaque changement."""

    def on_mount(self) -> None:
        self.rafraichir()

    def rafraichir(self) -> None:
        self.update(self.contenu())

    def _modele(self) -> tuple[str, str, str]:
        app = self.app
        detail = app.model + (f" · {app.model_desc}" if app.model_desc else "")
        if app.model_state:
            bad = any(w in app.model_state for w in ("introuvable", "injoignable", "erreur"))
            return ("✕" if bad else "◌", RED if bad else YELLOW, f"{detail} · {app.model_state}")
        if not app.supports_tools:
            return "▲", YELLOW, f"{detail} · prêt, sans commandes (ce modèle n'a pas d'outils)"
        return "●", GREEN, f"{detail} · prêt" + (f" · contexte de {app.num_ctx:,} jetons".replace(",", " ") if app.num_ctx else "")

    def _politique(self) -> tuple[str, str, str]:
        politique = self.app.politique
        if politique.etat == "prête":
            if politique.mode == "stricte":
                return "●", GREEN, "stricte · liste blanche et périmètre partagés avec la console"
            return "▲", YELLOW, "souple · le hors-liste passe à ta validation, les planchers refusent toujours"
        if politique.etat == "en attente":
            return "◌", YELLOW, f"{politique.mode} · démarrage du moteur…"
        return "▲", YELLOW, f"validation manuelle · {politique.raison or 'moteur de la console indisponible'}"

    def contenu(self) -> Text:
        app = self.app
        t = Text()
        t.append("✻ ", style=ORANGE)
        t.append("Bienvenue dans Prométhée !", style="bold")
        t.append("\n  IA locale de cybersécurité · hors ligne · tes données restent sur ta machine", style=DIM)
        t.append("\n")
        for label, (sign, color, value) in (("modèle", self._modele()), ("politique", self._politique())):
            t.append(f"\n  {label:<10}", style=DIM)
            t.append(f"{sign} ", style=color)
            t.append(value)
        t.append(f"\n  {'commandes':<10}", style=DIM)
        t.append("tu valides chaque commande", style=ORANGE)
        t.append(" avant qu'elle s'exécute")
        t.append(f"\n  {'dossier':<10}", style=DIM)
        t.append(str(app.cwd))
        memory = read_memory(app.cwd)
        if memory:
            t.append(f"\n  {'mémoire':<10}", style=DIM)
            t.append(" + ".join(f"{label} ({text.count(chr(10)) + 1} lignes)" for label, _, text in memory))
        t.append("\n")
        t.append("\n  /aide pour l'aide · /etat l'état de la plateforme · /modele pour changer de modèle", style=DIM)
        t.append("\n  ! commande pour l'exécuter toi-même · # note pour la mémoire · @fichier pour le joindre", style=DIM)
        t.append("\n  Shift+Tab : mode plan · /reprendre une conversation · /compact", style=DIM)
        t.append("\n  @agent-nom pour confier une tâche à un agent · /agents pour les gérer", style=DIM)
        t.append("\n  /commandes : tes commandes perso · /init : mémoire du dossier · Esc Esc : revenir en arrière", style=DIM)
        return t
