"""Outils fichiers : lecture, écriture, recherche, modification d'un extrait, diff."""
from __future__ import annotations

import codecs
import difflib
import fnmatch
import os
import re
import threading
import time
from pathlib import Path

from rich.text import Text

from .consignes import SEARCH_FILES_TOOL
from .shell import ANSI_CP
from .theme import DIFF_ADD, DIFF_DEL, DIM

# --------------------------------------------------------------------------- Fichiers : lecture, écriture, diff
MAX_FILE_BYTES = 2_000_000
MAX_READ_LINES = 400
MAX_READ_CHARS = 16_000
HOME = Path.home()


def resolve_path(raw: str, cwd: Path) -> Path:
    cleaned = os.path.expandvars(os.path.expanduser(str(raw).strip().strip('"').strip("'")))
    path = Path(cleaned)
    if not path.is_absolute():
        path = cwd / path
    return Path(os.path.normpath(path))


def show_path(path: Path, cwd: Path) -> str:
    try:
        return str(path.relative_to(cwd))
    except ValueError:
        return str(path)


def sensitive_path(path: Path, home: Path = HOME) -> str:
    """Pourquoi ce fichier demande toujours ta validation, même après « oui pour toutes les modifications » ;
    "" s'il n'a rien de particulier. Ce sont des fichiers relus ou exécutés plus tard, sans que tu les rouvres."""
    try:
        parts = [p.lower() for p in path.relative_to(home).parts]
    except ValueError:
        parts = [p.lower() for p in path.parts]
    name = parts[-1] if parts else ""
    if name == "promethee.md":
        return "mémoire de Prométhée, relue à chaque conversation"
    if ".promethee" in parts or parts[:2] == ["documents", "promethee"]:
        return "données de Prométhée (agents, commandes, préférences, journal)"
    if parts[:2] in (["documents", "windowspowershell"], ["documents", "powershell"]):
        return "profil PowerShell, exécuté à chaque ouverture d'un terminal"
    if parts[:1] == ["appdata"]:
        return "dossier AppData (démarrage automatique, réglages des logiciels)"
    if any(p.startswith(".") and p not in (".", "..") for p in parts):
        return "fichier ou dossier caché (.ssh, .git, .env…)"
    return ""


def read_text_file(path: Path) -> tuple[str, str, str]:
    """(texte avec \\n, encodage, fin de ligne d'origine). ValueError si binaire ou trop gros."""
    data = path.read_bytes()
    if len(data) > MAX_FILE_BYTES:
        raise ValueError(f"fichier trop gros ({len(data) // 1024} Ko, maximum {MAX_FILE_BYTES // 1024} Ko)")
    if data.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        encoding = "utf-16"  # fréquent sous Windows (Out-File de PowerShell 5.1)
    elif b"\x00" in data[:8192]:
        raise ValueError("fichier binaire : ce n'est pas du texte")
    elif data.startswith(codecs.BOM_UTF8):
        encoding = "utf-8-sig"
    else:
        try:
            data.decode("utf-8")
            encoding = "utf-8"
        except UnicodeDecodeError:
            encoding = ANSI_CP
    text = data.decode(encoding, "replace")
    newline = "\r\n" if "\r\n" in text else "\n"
    return text.replace("\r\n", "\n"), encoding, newline


def new_file_format(path: Path) -> tuple[str, str]:
    """Encodage et fin de ligne d'un nouveau fichier selon son type."""
    ext = path.suffix.lower()
    encoding = "utf-8-sig" if ext in (".ps1", ".psm1", ".psd1") else "utf-8"  # PowerShell 5.1 veut le BOM
    newline = "\r\n" if ext in (".ps1", ".psm1", ".psd1", ".bat", ".cmd") else "\n"
    return encoding, newline


def write_text_file(path: Path, text: str, encoding: str, newline: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    data = text.replace("\r\n", "\n").replace("\n", newline).encode(encoding)
    tmp = path.with_name(f".{path.name}.prmt-tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


SEARCH_SKIP_DIRS = {".git", ".svn", ".hg", "node_modules", "__pycache__", ".venv", "venv", "$recycle.bin",
                    "system volume information", "appdata", ".cache", ".npm", ".gradle", ".m2"}
MAX_SEARCH_ENTRIES = 40_000   # éléments parcourus au maximum
MAX_SEARCH_SECONDS = 10
MAX_FOUND_FILES = 200
MAX_FOUND_LINES = 100
SEARCH_LINES_TO_MODEL = 25   # au-delà, le modèle reçoit le compte par fichier et seulement ces premières lignes
MAX_SEARCH_FILE = 5_000_000   # fichiers plus gros ignorés par chercher_texte


def search_desc(name: str, args: dict, where: str = "") -> str:
    """Libellé affiché : « fichiers *.log dans logs » ou « "password" dans logs (*.txt) »."""
    place = f" dans {where}" if where else ""
    if name == SEARCH_FILES_TOOL:
        return f"fichiers {str(args.get('motif') or '*').strip()}{place}"
    files = str(args.get("fichiers") or "").strip()
    return f"« {str(args.get('texte') or '').strip()} »{place}" + (f" ({files})" if files else "")


def walk_files(root: Path, cancel: threading.Event | None = None):
    """Fichiers sous root (sans les dossiers lourds ou cachés) : génère (entrée, ""), puis (None, raison) si la
    recherche s'arrête avant la fin (trop d'éléments, délai dépassé, interruption)."""
    start, seen = time.monotonic(), 0
    stack = [root]
    def stop() -> bool:
        return time.monotonic() - start > MAX_SEARCH_SECONDS or bool(cancel and cancel.is_set())

    while stack:
        folder = stack.pop()
        # À chaque dossier, et tous les 200 éléments d'un gros dossier (avant : tous les 500 éléments seulement,
        # donc jamais dans une arborescence de petits dossiers)
        if stop():
            yield None, "recherche interrompue" if cancel and cancel.is_set() else f"recherche arrêtée après {MAX_SEARCH_SECONDS} s"
            return
        try:
            entries = sorted(os.scandir(folder), key=lambda e: e.name.lower())
        except OSError:
            continue
        subdirs = []
        for entry in entries:
            seen += 1
            if seen > MAX_SEARCH_ENTRIES:
                yield None, f"recherche arrêtée après {MAX_SEARCH_ENTRIES} éléments parcourus"
                return
            if seen % 200 == 0 and stop():
                yield None, "recherche interrompue" if cancel and cancel.is_set() else f"recherche arrêtée après {MAX_SEARCH_SECONDS} s"
                return
            try:
                if entry.is_dir(follow_symlinks=False):
                    if entry.name.lower() not in SEARCH_SKIP_DIRS and not entry.name.startswith("."):
                        subdirs.append(Path(entry.path))
                elif entry.is_file(follow_symlinks=False):
                    yield entry, ""
            except OSError:
                continue
        stack.extend(reversed(subdirs))


def name_matcher(pattern: str):
    """« *.log », « rapport*.txt », « nginx » (= contient nginx), « logs\\*.log » (chemin relatif)."""
    pat = pattern.strip().strip("\"'").replace("/", "\\") or "*"
    while pat.startswith("**\\"):  # « **/*.conf » : aussi les fichiers du dossier lui-même
        pat = pat[3:]
    if not any(c in pat for c in "*?["):
        pat = f"*{pat}*"
    with_path = "\\" in pat
    pat = pat.lower()
    return lambda rel: fnmatch.fnmatchcase(rel.lower() if with_path else rel.lower().rsplit("\\", 1)[-1], pat)


def search_files(pattern: str, root: Path, cancel: threading.Event | None = None) -> tuple[list[tuple[str, int, float]], str]:
    match = name_matcher(pattern)
    found: list[tuple[str, int, float]] = []
    note = ""
    for entry, stop in walk_files(root, cancel):
        if entry is None:
            note = stop
            break
        rel = show_path(Path(entry.path), root)
        if match(rel):
            try:
                st = entry.stat()
                found.append((rel, st.st_size, st.st_mtime))
            except OSError:
                found.append((rel, 0, 0.0))
            if len(found) >= MAX_FOUND_FILES:
                note = f"seulement les {MAX_FOUND_FILES} premiers"
                break
    return found, note


def search_text(text: str, root: Path, files: str = "", cancel: threading.Event | None = None
                ) -> tuple[list[tuple[str, int, str]], int, str]:
    """Lignes qui contiennent text (expression régulière, sinon texte exact ; sans tenir compte des majuscules)."""
    try:
        regex = re.compile(text, re.I)
    except re.error:
        regex = re.compile(re.escape(text), re.I)
    match = name_matcher(files) if files.strip() else None
    found: list[tuple[str, int, str]] = []
    scanned, note = 0, ""
    for entry, stop in walk_files(root, cancel):
        if entry is None:
            note = stop
            break
        rel = show_path(Path(entry.path), root)
        if match and not match(rel):
            continue
        try:
            if entry.stat().st_size > MAX_SEARCH_FILE:
                continue
            content = read_text_file(Path(entry.path))[0]
        except (OSError, ValueError):
            continue  # binaire, illisible ou trop gros
        scanned += 1
        for number, line in enumerate(content.split("\n"), 1):
            if regex.search(line):
                found.append((rel, number, line.strip()[:200]))
                if len(found) >= MAX_FOUND_LINES:
                    return found, scanned, f"seulement les {MAX_FOUND_LINES} premières lignes"
    return found, scanned, note


# Mémoire d'un dossier (PROMETHEE.md, /init) : le modèle 8B y cite des fichiers qu'il n'a pas vus
# (« scripts\init.ps1 », « configurations\settings.json »). Les chemins cités sont vérifiés avant ta validation.
FILE_EXTS = ("md|txt|ps1|psm1|psd1|py|sh|bat|cmd|vbs|json|ya?ml|xml|ini|conf|cfg|log|csv|pcap|pcapng|cap|html?|js|ts|"
             "css|php|sql|db|sqlite|toml|env|docx?|xlsx?|pptx?|pdf|zip|7z|rar|tar|gz|ova|ovf|vmdk|vdi|iso|kdbx|pem|crt|"
             "key|rules|nse|lua|reg|jar|c|h|cpp|java|go|rs|rb|png|jpe?g|ipynb")
MENTIONED_FILE = re.compile(rf"(?<![\w.\-\\/:])((?:[\w.\-]+[\\/])*[\w.\-]*\w\.(?:{FILE_EXTS}))(?![\w\\/-])", re.I)
ABSOLUTE_FILE = re.compile(rf"(?<!\w)([A-Za-z]:[\\/](?:[^\\/:*?\"<>|\r\n`]+[\\/])*[^\\/:*?\"<>|\r\n`\s]*\w\.(?:{FILE_EXTS}))"
                           rf"(?![\w\\/-])", re.I)


def missing_mentioned_files(new: str, old: str, folder: Path) -> list[str]:
    """Fichiers cités dans new (et pas déjà dans old) qui n'existent pas : chemins complets, ou relatifs à folder."""
    text = re.sub(r"\w+://\S+", " ", new)
    absolute = [m for m in dict.fromkeys(ABSOLUTE_FILE.findall(text)) if m not in old]
    missing_abs = [m for m in absolute if not Path(m).exists()]
    names = [m for m in dict.fromkeys(MENTIONED_FILE.findall(text))
             if m.lower() != "promethee.md" and m not in old and not any(m in a for a in absolute)]
    if not names:
        return missing_abs
    known: list[str] = []
    for entry, _ in walk_files(folder):
        if entry is None:
            break
        known.append(show_path(Path(entry.path), folder).replace("/", "\\").lower())
    missing = []
    for name in names:
        rel = name.replace("/", "\\").lower().strip("\\")
        if (folder / name).exists() or Path(name).is_absolute() and Path(name).exists():
            continue
        if any(k == rel or k.endswith("\\" + rel) or rel.endswith("\\" + k) for k in known):
            continue  # même fichier cité sans son sous-dossier, ou depuis un dossier parent
        missing.append(name)
    return missing_abs + missing


def numbered(text: str, start: int = 1) -> str:
    return "\n".join(f"{start + i:>5}\t{line}" for i, line in enumerate(text.split("\n")))


LINE_NUMBER = re.compile(r"^\s*\d+(?:\t|[|│:] ?)")


def strip_line_numbers(text: str) -> str:
    """Le modèle recopie parfois les numéros de ligne de lire_fichier : on les enlève."""
    lines = text.split("\n")
    if lines and all(LINE_NUMBER.match(l) for l in lines if l.strip()):
        return "\n".join(LINE_NUMBER.sub("", l, count=1) for l in lines)
    return text


def apply_edit(text: str, old: str, new: str) -> tuple[str | None, str]:
    """Remplace l'extrait `old` (unique) par `new`. Renvoie (nouveau texte, erreur)."""
    old = old.replace("\r\n", "\n")
    new = new.replace("\r\n", "\n")
    if not old.strip():
        return None, "ancien_texte est vide : pour créer ou remplacer tout un fichier, utilise ecrire_fichier."
    for candidate in dict.fromkeys((old, strip_line_numbers(old))):
        count = text.count(candidate)
        if count == 1:
            return text.replace(candidate, new, 1), ""
        if count > 1:
            return None, (f"ancien_texte apparaît {count} fois dans le fichier : ajoute des lignes autour "
                          "pour qu'il n'apparaisse qu'une fois.")
    # Tolérance : on compare ligne à ligne en ignorant les espaces en fin (puis en début) de ligne
    lines = text.split("\n")
    wanted = strip_line_numbers(old).strip("\n").split("\n")
    for norm in (str.rstrip, str.strip):
        hits = [i for i in range(len(lines) - len(wanted) + 1)
                if all(norm(lines[i + j]) == norm(wanted[j]) for j in range(len(wanted)))]
        if len(hits) == 1:
            i = hits[0]
            return "\n".join(lines[:i] + new.strip("\n").split("\n") + lines[i + len(wanted):]), ""
        if len(hits) > 1:
            return None, (f"ancien_texte apparaît {len(hits)} fois dans le fichier : ajoute des lignes autour "
                          "pour qu'il n'apparaisse qu'une fois.")
    return None, ("ancien_texte est introuvable dans le fichier : relis-le avec lire_fichier et copie l'extrait "
                  "exact (sans les numéros de ligne).")


def render_diff(old: str | None, new: str, max_lines: int = 30) -> tuple[Text, int, int]:
    """Diff coloré façon Claude Code. Renvoie (texte, lignes ajoutées, lignes supprimées)."""
    out = Text()
    shown = 0
    added = removed = 0

    def line(num: int, sign: str, content: str, style: str) -> None:
        nonlocal shown
        if shown < max_lines:
            out.append(f"{num:>5} {sign} ", style=DIM if not sign.strip() else style)
            out.append(content[:300] + "\n", style=style if sign.strip() else "")
        shown += 1

    def split(text: str) -> list[str]:
        lines = text.split("\n")
        return lines[:-1] if len(lines) > 1 and lines[-1] == "" else lines  # saut de ligne final ≠ ligne

    if old is None:  # nouveau fichier
        for i, content in enumerate(split(new)):
            added += 1
            line(i + 1, "+", content, DIFF_ADD)
    else:
        a, b = split(old), split(new)
        for gi, group in enumerate(difflib.SequenceMatcher(a=a, b=b, autojunk=False).get_grouped_opcodes(2)):
            if gi and shown < max_lines:
                out.append("      ⋮\n", style=DIM)
            for tag, i1, i2, j1, j2 in group:
                if tag == "equal":
                    for k in range(i1, i2):
                        line(k + 1, " ", a[k], "")
                if tag in ("replace", "delete"):
                    for k in range(i1, i2):
                        removed += 1
                        line(k + 1, "-", a[k], DIFF_DEL)
                if tag in ("replace", "insert"):
                    for k in range(j1, j2):
                        added += 1
                        line(k + 1, "+", b[k], DIFF_ADD)
    if shown > max_lines:
        out.append(f"      … +{shown - max_lines} lignes\n", style=f"italic {DIM}")
    out.rstrip()
    return out, added, removed


def change_summary(added: int, removed: int, new_file: bool) -> str:
    if new_file:
        return f"Fichier créé ({added} ligne{'s' if added > 1 else ''})"
    parts = []
    if added:
        parts.append(f"{added} ajout{'s' if added > 1 else ''}")
    if removed:
        parts.append(f"{removed} suppression{'s' if removed > 1 else ''}")
    return "Fichier modifié : " + (" et ".join(parts) if parts else "aucun changement")
