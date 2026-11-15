"""Avant de montrer une commande : vérification par l'analyseur de PowerShell et repérage des commandes risquées."""
from __future__ import annotations

import base64
import os
import re
import subprocess
import tempfile
from pathlib import Path

from .config import CREATE_NO_WINDOW
from .shell import decode_output, refreshed_env

# ---------------------------------------------------------------- vérification avant validation
# Chaque commande est analysée par le vrai analyseur de PowerShell (sans l'exécuter) avant de te
# la montrer : erreur de syntaxe, programme absent, `curl` (alias trompeur d'Invoke-WebRequest).
# En cas de problème, le modèle la corrige seul : tu ne vois que des commandes plausibles.
PRECHECK_PS = r"""$ErrorActionPreference = 'Stop'
try {
  $src = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('@B64@'))
  $tokens = $null; $errs = $null
  $ast = [System.Management.Automation.Language.Parser]::ParseInput($src, [ref]$tokens, [ref]$errs)
  if ($errs.Count -gt 0) { 'SYNTAXE ' + $errs[0].Message; exit }
  $defined = @($ast.FindAll({ $args[0] -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $true) | ForEach-Object { $_.Name })
  $names = @($ast.FindAll({ $args[0] -is [System.Management.Automation.Language.CommandAst] }, $true) | ForEach-Object { $_.GetCommandName() } | Where-Object { $_ } | Select-Object -Unique)
  foreach ($n in $names) {
    if ($defined -contains $n) { continue }
    if ($n -eq 'curl' -or $n -eq 'wget') { 'ALIAS ' + $n; continue }
    if (-not (Get-Command $n -ErrorAction SilentlyContinue)) { 'INTROUVABLE ' + $n }
  }
  # Paramètres inventés (« Get-NetFirewallProfile -Enabled ») : seulement pour les cmdlets et fonctions connues
  $common = @('Verbose','Debug','ErrorAction','WarningAction','InformationAction','ErrorVariable','WarningVariable',
              'InformationVariable','OutVariable','OutBuffer','PipelineVariable','WhatIf','Confirm')
  foreach ($c in $ast.FindAll({ $args[0] -is [System.Management.Automation.Language.CommandAst] }, $true)) {
    $n = $c.GetCommandName()
    if (-not $n -or $defined -contains $n) { continue }
    # Lecteurs spéciaux (Cert:, HKLM:, Env:…) : leurs paramètres dynamiques ne sont pas connus ici
    if ($c.Extent.Text -match '(?i)\b(Cert|HK\w+|Env|WSMan|Function|Variable|Alias|Registry)::?') { continue }
    try {
      $info = Get-Command $n -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($info -and $info.CommandType -eq 'Alias') { $info = $info.ResolvedCommand }
      if (-not $info -or ($info.CommandType -ne 'Cmdlet' -and $info.CommandType -ne 'Function')) { continue }
      $params = $info.Parameters
      if (-not $params -or $params.Count -eq 0) { continue }
      $known = @($params.Keys) + @($params.Values | ForEach-Object { $_.Aliases }) + $common
      foreach ($p in $c.CommandElements) {
        if ($p -isnot [System.Management.Automation.Language.CommandParameterAst] -or -not $p.ParameterName) { continue }
        $pn = $p.ParameterName
        if (@($known | Where-Object { $_ -like "$pn*" }).Count -eq 0) {
          'PARAMETRE ' + $info.Name + ' ' + $pn + ' ' + ((@($params.Keys | Where-Object { $common -notcontains $_ }) | Select-Object -First 25) -join ',')
        }
      }
    } catch { }
  }
} catch { }
"""
PLACEHOLDER = re.compile(r"<[^<>|]{2,40}>")


def precheck(command: str, cwd: Path) -> list[tuple[str, str]]:
    """Problèmes détectés sans exécuter la commande : [(résumé pour l'écran, explication pour le modèle)]."""
    script = PRECHECK_PS.replace("@B64@", base64.b64encode(command.encode("utf-8")).decode("ascii"))
    path = ""
    try:
        fd, path = tempfile.mkstemp(prefix="prmt_chk_", suffix=".ps1")
        with os.fdopen(fd, "w", encoding="utf-8-sig", newline="\r\n") as f:
            f.write(script)
        proc = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path],
            cwd=str(cwd), env=refreshed_env(), stdin=subprocess.DEVNULL, capture_output=True,
            creationflags=CREATE_NO_WINDOW, timeout=20,
        )
        out = decode_output(proc.stdout)
    except (OSError, subprocess.SubprocessError):
        return []  # la vérification ne doit jamais bloquer l'utilisateur
    finally:
        if path:
            try:
                os.remove(path)
            except OSError:
                pass
    problems: list[tuple[str, str]] = []
    for line in out.split("\n"):
        kind, _, arg = line.strip().partition(" ")
        if kind == "SYNTAXE":
            if PLACEHOLDER.search(command):
                problems.append(("valeur manquante (" + PLACEHOLDER.search(command).group(0) + ")",
                                 "la commande contient un espace réservé comme <adresse_ip> : remplace-le par la vraie valeur "
                                 "(demande-la à l'utilisateur si tu ne la connais pas)"))
            else:
                problems.append(("erreur de syntaxe", f"erreur de syntaxe PowerShell : {arg}"))
        elif kind == "ALIAS":
            problems.append((f"`{arg}` à remplacer par curl.exe",
                             f"dans PowerShell 5.1, `{arg}` est un alias d'Invoke-WebRequest qui n'accepte pas les options "
                             f"de {arg} : écris `curl.exe` à la place"))
        elif kind == "INTROUVABLE":
            problems.append((f"« {arg} » n'est pas installé",
                             f"« {arg} » n'est ni installé sur cette machine ni une commande PowerShell : utilise une autre "
                             "commande disponible, ou propose à l'utilisateur de l'installer"))
        elif kind == "PARAMETRE":
            cmd, _, rest = arg.partition(" ")
            param, _, known = rest.partition(" ")
            listed = ", ".join(f"-{k}" for k in known.split(",") if k)
            problems.append((f"{cmd} n'a pas de paramètre -{param}",
                             f"{cmd} n'a pas de paramètre -{param} (paramètre inventé). Ses paramètres : {listed}. "
                             "Utilise seulement ceux-là, ou filtre le résultat avec Where-Object / Select-Object"))
    return problems

# Commandes qui modifient / suppriment / exécutent du code : jamais autorisées automatiquement.
DANGEROUS_ANYWHERE = {
    "remove-item", "format-volume", "clear-disk", "initialize-disk", "stop-computer", "restart-computer",
    "set-executionpolicy", "invoke-expression", "iex", "stop-process", "set-content", "out-file", "add-content",
    "new-item", "move-item", "rename-item", "copy-item", "clear-content", "remove-itemproperty", "set-itemproperty",
    "new-itemproperty", "start-process", "diskpart", "bcdedit", "vssadmin", "wbadmin", "takeown", "icacls",
    "cipher", "taskkill", "shutdown", "set-mppreference", "add-mppreference", "remove-mppreference",
    "set-netfirewallprofile", "new-netfirewallrule", "remove-netfirewallrule", "disable-netfirewallrule",
    "set-service", "stop-service", "start-service", "restart-service", "new-service", "remove-service",
    "new-localuser", "set-localuser", "remove-localuser", "add-localgroupmember", "remove-localgroupmember",
    "uninstall-package", "install-package", "install-module", "clear-recyclebin", "set-acl", "invoke-command",
}
DANGEROUS_PREFIX = {
    "rm", "ri", "del", "erase", "rd", "rmdir", "mv", "mi", "move", "ren", "rni", "cp", "cpi", "copy", "ni", "md",
    "mkdir", "sc", "sc.exe", "ac", "clc", "sp", "rp", "spps", "kill", "saps", "start", "format", "reg", "reg.exe",
    "net", "net.exe", "netsh", "schtasks", "attrib", "fsutil", "wmic", "powershell", "pwsh", "cmd", "winget",
    "choco", "pip", "npm", "msiexec", "runas", "bitsadmin", "certutil", "mshta", "rundll32", "regsvr32",
}
SEGMENT_SPLIT = re.compile(r"\|\||&&|[|;\n]")
FILE_REDIRECT = re.compile(r"(?<!&)>{1,2}(?!&)\s*(?!\s*(?:\$null\b|nul\b))", re.I)
# Programme ou script désigné par son chemin (« .\\outil.exe », « C:\\x\\y.ps1 ») ou chargé avec « . script » :
# son nom ne dit rien de ce qu'il fait, il n'est donc jamais autorisé pour la session.
PATH_CALL = re.compile(r"""(?:^|[|;{(\n])\s*(?:\.\s|['"]?(?:\.{1,2}|~|[A-Za-z]:)?[\\/])""")


def segments(cmd: str) -> list[str]:
    return [s.strip() for s in SEGMENT_SPLIT.split(cmd) if s.strip()]


def prefix_of(segment: str) -> str:
    m = re.match(r"""^[&.(\s]*['"]?([^\s'"(){}]+)""", segment)
    if not m:
        return ""
    token = m.group(1).replace("\\", "/").rsplit("/", 1)[-1].lower()
    return token[:-4] if token.endswith(".exe") and token not in ("sc.exe", "reg.exe", "net.exe") else token


CMD_POSITION = re.compile(r"(?:^|[|;{(\n])\s*([^\s|;{}()]+)")
NEVER_AUTO = re.compile(r"`|\[[\w.]+\]::|&", re.I)


def command_words(cmd: str) -> list[str]:
    """Tous les noms de commande, y compris ceux cachés dans { } et ( ) (ex. Where-Object { notepad })."""
    words = []
    for m in CMD_POSITION.finditer(cmd):
        token = m.group(1)
        if token[0] in "$'\"-0123456789@[.":
            continue  # variable, texte, paramètre, nombre… : pas une commande
        word = prefix_of(token)
        if word and word not in words:
            words.append(word)
    return words


def can_auto_allow(cmd: str) -> bool:
    """Une commande n'est autorisable automatiquement que si elle est simple et non risquée."""
    cleaned = re.sub(r"[0-9*]?>&[0-9]", "", cmd)  # 2>&1 n'est pas un opérateur d'appel
    return (not is_dangerous(cmd) and not NEVER_AUTO.search(cleaned) and not PATH_CALL.search(cmd)
            and bool(command_words(cmd)))


def is_dangerous(cmd: str) -> bool:
    words = {w.lower() for w in re.findall(r"[A-Za-z][\w.-]*", cmd)}
    if words & DANGEROUS_ANYWHERE:
        return True
    if any(prefix_of(s) in DANGEROUS_PREFIX for s in segments(cmd)):
        return True
    # Aussi dans les blocs : « Get-ChildItem | ForEach-Object { rm $_ } » supprime autant que « rm »
    if any(w in DANGEROUS_PREFIX for w in command_words(cmd)):
        return True
    return bool(FILE_REDIRECT.search(cmd))


# Portée d'un « ne plus demander » : pour une lecture reconnue, il vaut pour le nom de la commande ; pour tout le
# reste (python, git, curl, nmap…), seulement pour la ligne exacte. Sinon, après « python --version », n'importe
# quel « python script.py » partait sans validation.
READ_VERBS = ("get-", "test-", "resolve-", "select-", "where-", "sort-", "measure-", "format-", "group-", "compare-",
              "convertto-", "convertfrom-", "find-", "join-", "split-")
READ_NAMES = {
    "foreach-object", "out-string", "out-host", "write-output", "write-host", "ipconfig", "whoami", "hostname", "ping",
    "tracert", "pathping", "nslookup", "netstat", "arp", "getmac", "systeminfo", "tasklist", "ver", "where", "findstr",
    "sort", "more", "type", "dir", "ls", "cat", "gc", "gci", "gi", "gp", "gps", "gsv", "gcm", "gm", "select", "echo",
    "pwd", "tree", "ft", "fl", "fw", "measure", "group", "sls", "oh", "gl",
}


def is_read_name(word: str) -> bool:
    return word in READ_NAMES or word.startswith(READ_VERBS)


def session_scope(cmd: str) -> tuple[str, list[str]]:
    """Ce que couvrirait un « ne plus demander » : ("noms", [commandes]) ou ("ligne", [la commande exacte])."""
    words = command_words(cmd)
    if words and all(is_read_name(w) for w in words):
        return "noms", words
    return "ligne", [" ".join(cmd.split())]
