"""État de la plateforme, affiché par /etat : IA locale, moteur d'exécution, périmètre, activité, connexions.

Tout vient de mesures faites au moment de la commande : appels à Ollama, résumé rendu par la politique,
lecture des journaux. Rien n'est inventé : une mesure qui échoue s'affiche comme un échec, avec sa raison.
"""
from __future__ import annotations

import datetime as dt
import json
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

from rich.text import Text

from . import journal
from .agents import list_agents
from .commandes import list_custom_commands
from .config import CMD_TIMEOUT, CREATE_NO_WINDOW
from .conversation import SESSIONS_DIR
from .memoire import read_memory
from .ollama import OLLAMA, api
from .shell import decode_output, refreshed_env
from .theme import DIM, GREEN, OR_CLAIR, RED, YELLOW

# état d'une ligne → (signe, couleur). Le signe change avec l'état : la couleur n'est jamais le seul repère.
SIGNES = {"ok": ("●", GREEN), "attention": ("▲", YELLOW), "probleme": ("✕", RED), "inactif": ("○", DIM), "info": ("·", DIM)}
Ligne = tuple[str, str]            # (état, texte)
Section = tuple[str, list[Ligne]]  # (titre, lignes)


def pluriel(n: int, mot: str, pluriel_mot: str | None = None) -> str:
    return f"{n} {mot if n < 2 else (pluriel_mot or mot + 's')}"


def nombre(n: int) -> str:
    return f"{n:,}".replace(",", " ")


def depuis(quand: dt.datetime, maintenant: dt.datetime | None = None) -> str:
    """« il y a 3 min », « il y a 2 h », « hier », « le 04/11 »."""
    now = maintenant or dt.datetime.now().astimezone()
    seconds = (now - quand).total_seconds()
    if seconds < 90:
        return "à l'instant"
    if seconds < 3600:
        return f"il y a {int(seconds // 60)} min"
    if seconds < 86_400 and quand.date() == now.date():
        return f"il y a {int(seconds // 3600)} h"
    if (now.date() - quand.date()).days == 1:
        return "hier"
    return f"le {quand:%d/%m}"


def version_powershell() -> str:
    """Version de PowerShell installée, ou "" s'il ne répond pas."""
    try:
        proc = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", "$PSVersionTable.PSVersion.ToString()"],
                              env=refreshed_env(), stdin=subprocess.DEVNULL, capture_output=True,
                              creationflags=CREATE_NO_WINDOW, timeout=20)
    except (OSError, subprocess.SubprocessError):
        return ""
    return decode_output(proc.stdout).strip().split("\n")[0].strip() if proc.returncode == 0 else ""


def console_en_ligne(port: int, delai: float = 1.5) -> str:
    """Version de la console web si son serveur répond sur cette machine, sinon ""."""
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/session", timeout=delai) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except (OSError, ValueError, urllib.error.URLError):
        return ""
    return str(data.get("version") or "") if isinstance(data, dict) else ""


# --------------------------------------------------------------------------- sections
def section_ia(app) -> Section:
    lignes: list[Ligne] = []
    start = time.monotonic()
    try:
        version = api("/api/version", timeout=4).get("version") or "?"
    except Exception as err:
        return "IA locale", [("probleme", f"Ollama ne répond pas sur {OLLAMA} ({err}). Lance l'application Ollama.")]
    latency = round((time.monotonic() - start) * 1000)
    try:
        installed = api("/api/tags", timeout=6).get("models") or []
        loaded = api("/api/ps", timeout=6).get("models") or []
    except Exception as err:
        return "IA locale", [("attention", f"Ollama {version} répond, mais pas sa liste de modèles ({err}).")]
    lignes.append(("ok", f"Ollama {version} · répond en {latency} ms · {pluriel(len(installed), 'modèle installé', 'modèles installés')}"))

    def charge(name: str) -> str:
        full = name if ":" in name else f"{name}:latest"
        entry = next((m for m in loaded if m.get("name") in (name, full)), None)
        if entry is None:
            return "non chargé"
        return "en mémoire GPU" if entry.get("size_vram") else "chargé sur le processeur (carte graphique non détectée)"

    names = {str(m.get("name") or "") for m in installed}

    def installe(name: str) -> bool:
        return name in names or f"{name}:latest" in names

    if app.model_state:
        lignes.append(("probleme" if "introuvable" in app.model_state or "injoignable" in app.model_state or "erreur" in app.model_state
                       else "attention", f"{app.model} · {app.model_state}"))
    else:
        where = charge(app.model)
        parts = [app.model] + ([app.model_desc] if app.model_desc else []) + [where,
                 "commandes : oui" if app.supports_tools else "commandes : non (modèle sans outils)"]
        if app.num_ctx:
            pct = min(100, round(100 * app.ctx_used / app.num_ctx))
            parts.append(f"contexte {pct} % ({nombre(app.ctx_used)} / {nombre(app.num_ctx)} jetons)")
        if app.last_tps:
            parts.append(f"{app.last_tps:.0f} jetons/s")
        lignes.append(("attention" if "processeur" in where or not app.supports_tools else "ok", " · ".join(parts)))
    if app.code_model != app.model:
        if not installe(app.code_model):
            lignes.append(("attention", f"IA de code {app.code_model} · non installée (/code <modèle> pour en choisir une autre)"))
        else:
            lignes.append(("ok" if app.code_auto else "inactif", f"IA de code {app.code_model} · {charge(app.code_model)} · "
                           + ("bascule automatique" if app.code_auto else "bascule coupée (/code on)")))
    return "IA locale", lignes


def section_moteur(app, resume: dict | None) -> Section:
    lignes: list[Ligne] = []
    version = app.ps_version
    lignes.append(("ok", f"PowerShell {version} · {CMD_TIMEOUT // 60} min au plus par commande") if version
                  else ("probleme", "PowerShell ne répond pas : aucune commande ne peut être exécutée"))
    politique = app.politique
    if resume is None:
        raison = politique.raison or "moteur de la console indisponible"
        lignes.append(("attention", f"validation manuelle : tu valides chaque commande, sans liste blanche ({raison})"))
        return "Moteur d'exécution", lignes
    lignes.append(("ok", "mode de langage contraint : PowerShell bloque lui-même les appels .NET des commandes autorisées")
                  if resume.get("constrained") else
                  ("attention", "mode de langage contraint coupé dans les réglages de la console : il ne reste que la politique"))
    counts = resume.get("counts") or {}
    unlocked = [str(u) for u in resume.get("unlocked") or []]
    custom = [str(c.get("name")) for c in resume.get("custom") or [] if isinstance(c, dict)]
    lignes.append(("ok" if politique.mode == "stricte" else "attention",
                   f"politique {politique.mode} · moteur de la console {politique.version or '?'} · "
                   + ("tout refus de la liste blanche est appliqué" if politique.mode == "stricte"
                      else "le hors-liste passe à ta validation, les planchers refusent toujours")))
    lignes.append(("info", f"liste blanche : {pluriel(int(counts.get('read', 0)), 'lecture')}, "
                   f"{pluriel(int(counts.get('sensitive', 0)), 'sensible')}, "
                   f"{pluriel(int(counts.get('destructive', 0)), 'destructrice')} ({pluriel(len(unlocked), 'débloquée')}), "
                   f"{pluriel(int(counts.get('forbidden', 0)), 'interdite')}"))
    if unlocked:
        lignes.append(("attention", "débloquées : " + ", ".join(unlocked)))
    if custom:
        lignes.append(("info", "liste personnelle (arguments non contrôlés) : " + ", ".join(custom)))
    roots = [str(r) for r in resume.get("roots") or []]
    if roots:
        lignes.append(("info", "écriture permise dans : " + ", ".join(roots)))
    return "Moteur d'exécution", lignes


def section_perimetre(resume: dict | None) -> Section:
    if resume is None:
        return "Périmètre réseau", [("inactif", "non contrôlé : la politique n'est pas disponible")]
    targets = [t for t in resume.get("targets") or [] if isinstance(t, dict)]
    if not targets:
        return "Périmètre réseau", [("inactif", "aucune cible déclarée : seuls les tests sur cette machine sont permis "
                                                "(/perimetre ajouter <hôte>)")]
    lignes = []
    for t in targets:
        note = f" · {t['note']}" if t.get("note") else ""
        sub = " · sous-domaines compris" if t.get("includeSubdomains") else ""
        lignes.append(("ok", f"{t.get('host')}{sub}{note} · attestée le {str(t.get('attestedAt') or '')[:10]}"))
    return "Périmètre réseau", lignes


def section_activite(fichiers: list[Path]) -> Section:
    entries = journal.lire(fichiers)
    compte = journal.bilan(entries)
    if not entries:
        return "Activité", [("inactif", "journal vide : il se remplit dès la première commande")]

    def ligne(c: dict) -> str:
        return (f"{pluriel(c['executees'], 'exécutée')} · {c['echecs']} en échec · "
                f"{pluriel(c['refusees'], 'refusée')} par la politique · {pluriel(c['annulees'], 'annulée')} par toi")

    lignes: list[Ligne] = [("info", f"aujourd'hui : {ligne(compte['jour'])}"),
                           ("info", f"{compte['jours']} derniers jours : {ligne(compte['periode'])} "
                                    f"(TUI {compte['tui']}, console {compte['console']})")]
    last = compte["derniere"]
    if last is not None:
        when = journal._moment(last)
        label = {"ok": "réussie", "error": "en échec", "refused": "refusée", "cancelled": "annulée", "info": ""}[last["outcome"]]
        lignes.append(("info", f"dernière : {depuis(when) if when else '?'} · {last['title'][:70]} ({label})"))
    return "Activité (TUI et console)", lignes


def section_connexions(app) -> Section:
    lien = app.politique.lien
    lignes: list[Ligne] = []
    if lien is None:
        lignes.append(("inactif", f"console web non reliée : {app.politique.raison}"))
    else:
        port = int(lien.get("port") or 4317)
        version = console_en_ligne(port)
        lignes.append(("ok", f"console web {version} en ligne : http://127.0.0.1:{port}") if version
                      else ("inactif", f"console web arrêtée (« npm start » dans {lien.get('racine') or 'son dossier'})"))
        lignes.append(("info", f"réglages et périmètre partagés : {lien.get('donnees')}"))
    lignes.append(("info", f"journal de la TUI : {journal.FICHIER}"))
    return "Connexions", lignes


def section_session(app) -> Section:
    n = sum(1 for m in app.messages if m.get("role") == "user")
    title = f"« {app.session_title} » · " if app.session_title else ""
    lignes: list[Ligne] = [("info", f"{title}{pluriel(n, 'message')} · dossier {app.cwd}")]
    memory = read_memory(app.cwd)
    try:
        saved = sum(1 for _ in SESSIONS_DIR.glob("*.json"))
    except OSError:
        saved = 0
    lignes.append(("info", ("mémoire " + " + ".join(f"{label} ({pluriel(text.count(chr(10)) + 1, 'ligne')})" for label, _, text in memory)
                            if memory else "mémoire vide")
                   + f" · {pluriel(len(list_agents(app.cwd)), 'agent')} · "
                   + pluriel(len(list_custom_commands(app.cwd)), 'commande perso', 'commandes perso')
                   + f" · {pluriel(saved, 'conversation enregistrée', 'conversations enregistrées')}"))
    auto = sorted(app.allowed) + sorted(app.allowed_lines)
    if auto or app.allow_edits:
        lignes.append(("attention", "sans validation pour cette session : " + ", ".join(auto + (["écritures de fichiers"] if app.allow_edits else []))))
    return "Session", lignes


def collecter(app) -> list[Section]:
    """Mesure l'état de la plateforme (appelé depuis un fil de travail : plusieurs appels réseau et un PowerShell)."""
    if not app.ps_version:
        app.ps_version = version_powershell()
    resume = app.politique.resume()
    fichiers = [journal.FICHIER]
    if app.politique.lien is not None:
        fichiers.append(Path(str(app.politique.lien["donnees"])) / "journal.jsonl")
    return [section_ia(app), section_moteur(app, resume), section_perimetre(resume), section_activite(fichiers),
            section_connexions(app), section_session(app)]


def rendre(sections: list[Section]) -> Text:
    text = Text()
    for i, (titre, lignes) in enumerate(sections):
        text.append(("\n\n" if i else "") + titre, style=f"bold {OR_CLAIR}")
        for etat, contenu in lignes:
            signe, couleur = SIGNES[etat]
            text.append(f"\n  {signe} ", style=couleur)
            text.append(contenu, style=DIM if etat in ("info", "inactif") else "")
    return text
