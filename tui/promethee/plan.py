"""Mode plan, liste de tâches et étapes de la méthode d'audit."""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

from .config import CREATE_NO_WINDOW
from .shell import decode_output, refreshed_env

# --------------------------------------------------------------------------- Mode plan et liste de tâches
# Format mesuré : titres courts (bons pour la liste de tâches), commandes réelles, plus de « executer_commande »
# ni de script .bat écrits en texte (que le modèle imitait ensuite au lieu d'appeler l'outil).
PLAN_REMINDER = ("\n\n(Mode plan, activé par l'utilisateur : n'exécute rien maintenant. Réponds UNIQUEMENT par un plan "
                 "numéroté de 2 à 6 étapes, avec seulement ce qui est nécessaire pour ma demande (pas d'étape en plus, "
                 "comme enregistrer les résultats dans un fichier si je ne l'ai pas demandé), une par ligne, au format : "
                 "`N. Titre court : action`. Le titre fait 2 à 5 "
                 "mots. L'action est UNE commande PowerShell simple qui existe vraiment, entre backticks, ou le fichier "
                 "à créer ou modifier (pas de nom d'outil). La dernière étape est le bilan, sans commande. Termine par : "
                 "« Je l'exécute ? »)")
# Mesuré : sans cette phrase, « quelle est l'IP de ma VM Kali ? » lançait ipconfig (3/3) au lieu de lire la mémoire ;
# avec elle : réponse depuis la mémoire 3/3, et « quelle est mon adresse IP ? » lance toujours ipconfig (3/3).
MEMORY_HINT = " Si l'information demandée est déjà dans ta mémoire (PROMETHEE.md), réponds directement avec elle, sans commande."
PLAN_APPROVED = ("J'approuve ton plan. Exécute-le maintenant, étape par étape, avec les outils "
                 "(une commande à la fois), puis fais le bilan.")
PLAN_STEP = re.compile(r"^\s*(\d{1,2})[.)]\s+(.+)$")


def plan_steps(text: str, limit: int = 10) -> list[tuple[str, str, bool]]:
    """Étapes numérotées d'un plan : (titre court, texte complet, contient une commande ou un fichier)."""
    steps = []
    for line in text.split("\n"):
        match = PLAN_STEP.match(line)
        if not match or match.group(2).strip().endswith("?"):  # « 6. Je l'exécute ? » n'est pas une étape
            continue
        full = re.sub(r"[*_`]", "", match.group(2)).strip()
        title = re.split(r"\s+:\s+|\s+[-–—]\s+|:\s", full, maxsplit=1)[0].strip().rstrip(":")
        if len(title) > 60:
            title = title[:58].rsplit(" ", 1)[0] + "…"
        steps.append((title or full[:60], full, "`" in match.group(2)))
    return steps[:limit]


# Le petit modèle invente des cmdlets dans ses plans (« Get-OpenPort ») : on les repère avant de montrer le plan.
PLAN_CODE = re.compile(r"`([^`\n]+)`")
PLAN_CMDLET = re.compile(r"(?:^|[|;({])\s*([A-Za-z]{2,}-[A-Za-z]{2,})(?![\w-])")
PLAN_FIX = ("(Contrôle automatique du plan : {names} n'existe pas sur ce PC, c'est une commande inventée. Réécris le "
            "plan complet, au même format, en remplaçant chaque commande inventée par une vraie commande PowerShell. "
            "Termine par : « Je l'exécute ? »)")


def missing_cmdlets(text: str, cwd: Path) -> list[str]:
    """Cmdlets (Verbe-Nom) en tête des commandes d'un plan qui n'existent pas sur cette machine."""
    names: list[str] = []
    for line in text.split("\n"):
        if PLAN_STEP.match(line):
            for code in PLAN_CODE.findall(line):
                for name in PLAN_CMDLET.findall(code.strip()):
                    if name.lower() not in (n.lower() for n in names):
                        names.append(name)
    if not names:
        return []
    script = ("foreach ($n in @(" + ",".join(f"'{n}'" for n in names) + ")) "
              "{ if (-not (Get-Command $n -ErrorAction SilentlyContinue)) { $n } }")
    try:
        proc = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
                              cwd=str(cwd), env=refreshed_env(), stdin=subprocess.DEVNULL, capture_output=True,
                              creationflags=CREATE_NO_WINDOW, timeout=20)
    except (OSError, subprocess.SubprocessError):
        return []  # la vérification ne doit jamais bloquer l'utilisateur
    found = {line.strip().lower() for line in decode_output(proc.stdout).split("\n") if line.strip()}
    return [n for n in names if n.lower() in found]


# Étapes de la méthode d'audit, cochées d'après les commandes réellement exécutées (pas d'après le modèle)
AUDIT_TASKS = [
    ("Résolution DNS", r"Resolve-DnsName|nslookup|\bdig\b"),
    ("Ports et services (nmap)", r"\bnmap\b(?!.*ssl-enum)"),
    ("En-têtes HTTP", r"curl(?:\.exe)?\b.*\s-\w*I|Invoke-WebRequest|\biwr\b|-Method\s+Head"),
    ("Configuration TLS", r"ssl-enum-ciphers|testssl|openssl\s+s_client|sslscan"),
    ("robots.txt", r"robots\.txt"),
    ("Rapport final", None),
]


def command_keywords(command: str) -> list[str]:
    """Mots qui identifient une commande (programme, fichiers) pour la rattacher à une étape du plan."""
    first = re.split(r"[\s|;]", command.strip().strip("&'\" "), maxsplit=1)[0]
    words = [Path(first.strip("'\"")).name.lower().removesuffix(".exe")]
    words += [w.lower() for w in re.findall(r"[\w.-]+\.[A-Za-z]\w{0,4}", command)]
    return [w for w in dict.fromkeys(words) if len(w) >= 3]
