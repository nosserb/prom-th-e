"""Exécution PowerShell : décodage des sorties, environnement, script lancé, résultat renvoyé au modèle."""
from __future__ import annotations

import os
import re

from .config import MAX_TOOL_CHARS


def _codepages() -> tuple[str, str]:
    try:
        import ctypes
        k32 = ctypes.windll.kernel32
        return f"cp{k32.GetOEMCP()}", f"cp{k32.GetACP()}"
    except Exception:
        return "cp850", "cp1252"


OEM_CP, ANSI_CP = _codepages()
FRENCH_CHARS = set("àâäçéèêëîïôöùûüÿœÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŒ«»’\xa0°")


def _decode_line(raw: bytes) -> str:
    # Une même sortie mélange les encodages : PowerShell et la plupart des outils écrivent en OEM
    # (cp850), certains messages d'erreur (findstr…) en ANSI (cp1252), python/git en UTF-8.
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        pass
    candidates = [raw.decode(OEM_CP, "replace"), raw.decode(ANSI_CP, "replace")]
    return max(candidates, key=lambda s: sum(c in FRENCH_CHARS for c in s))


def decode_output(data: bytes) -> str:
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        text = "\n".join(_decode_line(line) for line in data.split(b"\n"))
    text = text.replace("\r\n", "\n").replace("\xa0", " ")
    if "\r" in text:
        # Barres de progression (winget, curl…) : un \r seul réécrit la ligne, comme dans un terminal
        text = "\n".join(_last_segment(line) for line in text.split("\n"))
    return text


def _last_segment(line: str) -> str:
    parts = [p for p in line.split("\r") if p.strip()]
    return parts[-1] if parts else ""


def refreshed_env() -> dict[str, str]:
    """Environnement avec le PATH relu dans le registre : un logiciel installé pendant la session
    (winget, installateur…) est trouvé sans relancer prmt, comme dans un nouveau terminal."""
    env = dict(os.environ)
    try:
        import winreg
        found: list[str] = []
        for root, key in ((winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
                          (winreg.HKEY_CURRENT_USER, "Environment")):
            try:
                with winreg.OpenKey(root, key) as k:
                    value, _ = winreg.QueryValueEx(k, "Path")
                found += [os.path.expandvars(p) for p in value.split(";") if p.strip()]
            except OSError:
                pass
        current = env.get("PATH", "").split(";")
        known = {p.rstrip("\\").lower() for p in current}
        extra = [p for p in found if p.rstrip("\\").lower() not in known]
        if extra:
            env["PATH"] = ";".join(current + extra)
    except Exception:
        pass
    env["PATH"] = windows_first(env.get("PATH", ""), env.get("SystemRoot") or env.get("windir") or "C:\\Windows")
    return env


def windows_first(path: str, root: str) -> str:
    """PATH avec les dossiers de Windows en tête, comme dans le moteur de la console : « whoami » ou « ipconfig »
    sont alors ceux de Windows, ceux que la politique a vérifiés, et pas un programme du même nom placé avant."""
    head = [f"{root}\\System32", root, f"{root}\\System32\\Wbem", f"{root}\\System32\\WindowsPowerShell\\v1.0"]
    lowered = {h.lower() for h in head}
    return ";".join(head + [p for p in path.split(";") if p and p.rstrip("\\").lower() not in lowered])


CWD_MARK = "__PRMT_CWD__="


MODULE_NAME = re.compile(r"^[A-Za-z0-9._-]{1,80}$")
CONSTRAINED = "$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'"


def build_script(cmd: str, modules: tuple[str, ...] | list[str] = (), constrained: bool = False) -> str:
    # Le marqueur final permet de suivre les "cd" d'une commande à l'autre.
    # $OutputEncoding = encodage console : sinon PowerShell 5.1 transmet les pipes natifs
    # (ex. arp -a | findstr) en ASCII et les accents deviennent des « ? ».
    # constrained : seconde barrière, comme dans la console. Les modules de fonctions sont chargés juste avant,
    # sinon ils ne se chargeraient plus (mesuré : Get-NetTCPConnection échoue en mode contraint sans cela).
    imports = "".join(f"Import-Module -Name '{m}' -ErrorAction SilentlyContinue\n" for m in modules if MODULE_NAME.match(m))
    return (
        "$ProgressPreference='SilentlyContinue'\n"
        "$OutputEncoding = [Console]::OutputEncoding\n"
        + imports + (CONSTRAINED + "\n" if constrained else "") +
        f"{cmd}\n"
        "$__ok = $?; $__code = $LASTEXITCODE\n"
        # Retour à la ligne avant le marqueur : certaines commandes (curl…) ne finissent pas par un \n
        f"Write-Output (\"`n{CWD_MARK}\" + (Get-Location).ProviderPath)\n"
        "if (-not $__ok) { if ($__code) { exit $__code } else { exit 1 } }\n"
    )


# Les erreurs PowerShell citent le fichier .ps1 temporaire et soulignent la ligne fautive :
# on ne garde que le message (plus lisible pour l'utilisateur, moins de bruit pour le modèle).
ERR_LOCATION = re.compile(r"^(?:Au caractère|At) .*prmt_\w+\.ps1:\d+\s*(?::|char:)\s*\d+\s*$")
ERR_DETAIL = re.compile(r"^\s+\+ (?:CategoryInfo|FullyQualifiedErrorId)\s*:")


def tidy_output(text: str) -> str:
    lines: list[str] = []
    in_location = in_detail = False
    for line in text.split("\n"):
        if ERR_LOCATION.match(line):
            in_location = True
            continue
        if in_location and line.startswith("+ "):
            continue
        in_location = False
        if ERR_DETAIL.match(line):
            in_detail = True
            continue
        # PowerShell coupe les longues lignes de détail (~120 colonnes) : on saute leur suite
        if in_detail and line.startswith(" ") and line.strip():
            continue
        in_detail = False
        line = line.rstrip()
        if not line and (not lines or not lines[-1]):
            continue  # pas de lignes vides en double
        lines.append(line)
    return "\n".join(lines).strip("\n")


def for_model(code: int | None, output: str, note: str = "") -> str:
    out = output.strip() or "(aucune sortie)"
    if len(out) > MAX_TOOL_CHARS:
        cut = len(out) - 3300
        out = out[:1800] + f"\n[… {cut} caractères coupés …]\n" + out[-1500:]
    head = f"Code de sortie : {code}" if code is not None else "Commande non terminée"
    return f"{head}{(' (' + note + ')') if note else ''}\n{out}{hint_for(code, out)}"


# Indices ajoutés au résultat envoyé au modèle (pas à l'écran) : un modèle de 8B suit bien mieux
# une consigne placée dans la sortie d'une commande que dans le prompt système.
WINGET_HINT = ("\n\n(Indice : le nom n'a pas suffi. Lance maintenant `winget search <un seul mot-clé>`, "
               "puis réessaie avec `winget install -e --id <Id exact copié depuis la colonne Id> "
               "--accept-package-agreements --accept-source-agreements`.)")


# Mesuré : après une commande fausse, le modèle relance l'outil 5/6 avec cet indice (2/6 sans),
# et répond toujours directement quand l'échec EST la réponse (processus absent, port fermé).
ERROR_HINT = ("\n\n(Indice : si cette sortie répond déjà à la question, réponds. Si la commande était fausse "
              "(syntaxe, option, nom), rappelle directement l'outil avec une commande corrigée, sans demander la permission par écrit.)")


# Smart App Control (Windows 11) bloque au hasard les programmes qu'on vient de compiler : pas une erreur du code.
APP_CONTROL = re.compile(r"os error 4551|contr[ôo]le d.application a bloqu|application control policy has blocked", re.I)
APP_CONTROL_HINT = ("\n\n(Indice : c'est Windows (Smart App Control) qui a bloqué l'exécution du programme compilé, pas une "
                    "erreur du code : la compilation a réussi. Ne réessaie pas de le lancer. Vérifie le code avec "
                    "`cargo check` et `cargo clippy`, et dis à l'utilisateur que Smart App Control a bloqué l'exécution.)")


def hint_for(code: int | None, out: str) -> str:
    if "No package found matching input criteria" in out or "Multiple packages found matching input criteria" in out:
        return WINGET_HINT
    if APP_CONTROL.search(out):
        return APP_CONTROL_HINT
    if code not in (0, None):
        return ERROR_HINT
    return ""


# --------------------------------------------------------------------------- Mode « ! » (commande lancée par l'utilisateur)
SHELL_TAG = "[Commande lancée par l'utilisateur avec !]"


def shell_message(command: str, code: int | None, output: str, note: str) -> str:
    """Message ajouté à la conversation après « ! commande » (sans les indices destinés au modèle)."""
    out = output.strip() or "(aucune sortie)"
    if len(out) > MAX_TOOL_CHARS:
        out = out[:1800] + f"\n[… {len(out) - 3300} caractères coupés …]\n" + out[-1500:]
    head = f"Code de sortie : {code}" if code is not None else "Commande non terminée"
    return f"{SHELL_TAG} `{command}`\n{head}{(' (' + note + ')') if note else ''}\n{out}"
