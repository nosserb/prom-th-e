"""Logo en pixels : la flamme sur son pupitre, le nom en capitales antiques, la frise grecque."""
from __future__ import annotations

from rich.text import Text
from textual.widget import Widget

from .theme import DIM, ORANGE

# --------------------------------------------------------------------------- Logo
# Nom en capitales antiques à empattements (comme gravées sur un temple), en or, en pixels de 10 de haut.
ANTIQUE = {
    "P": ["######.", ".##..##", ".##..##", ".##..##", ".#####.", ".##....", ".##....", ".##....", ".##....", "####..."],
    "R": ["######..", ".##..##.", ".##..##.", ".##..##.", ".#####..", ".##.##..", ".##..##.", ".##..##.", ".##...##", "####..##"],
    "O": ["..####..", ".##..##.", "##....##", "##....##", "##....##", "##....##", "##....##", "##....##", ".##..##.", "..####.."],
    "M": ["##.....##", "###...###", "####.####", "##.###.##", "##..#..##", "##.....##", "##.....##", "##.....##", "##.....##", "###...###"],
    "E": ["########", ".##...##", ".##....#", ".##..#..", ".#####..", ".##..#..", ".##.....", ".##....#", ".##...##", "########"],
    "T": ["########", "#..##..#", "...##...", "...##...", "...##...", "...##...", "...##...", "...##...", "...##...", "..####.."],
    "H": ["###...###", ".##...##.", ".##...##.", ".##...##.", ".#######.", ".##...##.", ".##...##.", ".##...##.", ".##...##.", "###...###"],
}
NAME = "PROMÉTHÉE"
GREEK_NAME = "Π Ρ Ο Μ Η Θ Ε Υ Σ"  # Προμηθεύς : « celui qui pense avant »
# Dégradé or, du haut (accents) vers le bas des lettres : une couleur par ligne de pixels
NAME_GOLD = ["#ffe9a0", "#ffdf87", "#ffd75f", "#f5c542", "#e6b432", "#d7a32a", "#c79325",
             "#b8841f", "#a8751a", "#99681a", "#99681a", "#8a5c16"]
BRONZE = "#9a6b1c"
# Frise grecque (méandre) sous le nom, motif de 8 pixels
MEANDER = ["#######.", "......#.", "####..#.", "#..#..#.", "#.....#.", "#######."]


def name_pixels(gap: int = 2) -> list[str]:
    """Lignes de pixels du nom : 2 lignes pour les accents + 10 pour les lettres."""
    rows = [""] * 12
    for i, ch in enumerate(NAME):
        glyph = ANTIQUE["E" if ch == "É" else ch]
        w = len(glyph[0])
        accent = ["." * w, "." * w]
        if ch == "É":
            accent = ["." * (w // 2) + "##" + "." * (w - w // 2 - 2), "." * (w // 2 - 1) + "##" + "." * (w - w // 2 - 1)]
        sep = "." * gap if i < len(NAME) - 1 else ""
        rows = [r + c + sep for r, c in zip(rows, accent + glyph)]
    return rows


# Icône : la flamme (le feu de Prométhée) posée sur un pupitre. Pixel art : 1 caractère = 2 pixels
# superposés (demi-blocs ▀ ▄), pour des pixels presque carrés dans le terminal.
FLAME_ART = [
    ".........R........",
    ".........RR.......",
    "........ROR.......",
    ".......ROOR...R...",
    "....R..ROGOR.RR...",
    "....RR.ROGGORROR..",
    "...ROOROGYGOROOR..",
    "..ROOOGGYYGGOOOR..",
    "..ROOGGYYYYGGOOR..",
    "..ROGGYYYYYYGGOR..",
    "..DROGGYYYYGGORD..",
    "...DROOGGGGOORD...",
    "....DDRROORRDD....",
    ".LLLLLLLLLLLLLLLL.",
    ".bBBBBBBBBBBBBBBb.",
    "..bbbbbbbbbbbbbb..",
    "...bBBBBBBBBBBb...",
    "...bBMMMMMMMMBb...",
    "...bBMBBBBBBMBb...",
    "...bBMMMMMMMMBb...",
    "...bBBBBBBBBBBb...",
    "..bbbbbbbbbbbbbb..",
]
FLAME_COLORS = {
    "Y": "#ffffaf", "G": "#ffd700", "O": "#ff8700", "R": "#ff5f00", "D": "#d70000",  # feu
    "L": "#d7875f", "M": "#d78700", "B": "#af5f00", "b": "#5f3700",                  # bois du pupitre
}


def pixel_art(rows: list[str], color) -> list[Text]:
    """color(caractère, n° de ligne de pixels) → couleur du pixel, ou None (transparent)."""
    if len(rows) % 2:
        rows = rows + ["." * len(rows[0])]
    lines = []
    for y in range(0, len(rows), 2):
        line = Text()
        for a, b in zip(rows[y], rows[y + 1]):
            ca, cb = color(a, y), color(b, y + 1)
            if ca and cb:
                line.append("█", style=ca) if ca == cb else line.append("▀", style=f"{ca} on {cb}")
            elif ca:
                line.append("▀", style=ca)
            elif cb:
                line.append("▄", style=cb)
            else:
                line.append(" ")
        lines.append(line)
    return lines


def build_logo(width: int) -> Text:
    if width < 30:
        return Text.assemble(("✻ ", ORANGE), (" ".join(NAME), f"bold {NAME_GOLD[2]}"))
    icon = pixel_art(FLAME_ART, lambda ch, _: FLAME_COLORS.get(ch))
    side: dict[int, Text] = {}
    if width >= 115:
        # Inscription antique en or, frise grecque dessous, puis le nom grec
        name = name_pixels()
        n = len(name[0])
        meander_width = (n // len(MEANDER[0])) * len(MEANDER[0]) - 1  # se termine sur un motif complet
        indent = (n - meander_width) // 2
        frieze = ["." * indent + (row * (n // len(row) + 1))[:meander_width] for row in MEANDER]
        pixels = name + ["." * n] + frieze  # 1 pixel d'espace entre le nom et la frise
        block = (pixel_art(pixels, lambda ch, y: (NAME_GOLD[y] if y < len(name) else BRONZE) if ch == "#" else None)
                 + [Text(GREEK_NAME.center(n).rstrip(), style=NAME_GOLD[5])])
        top = max(0, len(icon) - len(block))  # aligné en bas, sur le pied du pupitre
        side = {top + i: line for i, line in enumerate(block)}
    else:
        mid = len(icon) // 2
        side = {mid - 2: Text(" ".join(NAME), style=f"bold {NAME_GOLD[2]}"),
                mid - 1: Text(GREEK_NAME, style=NAME_GOLD[6]),
                mid + 1: Text("IA locale de cybersécurité", style=DIM)}
    text = Text()
    for i, line in enumerate(icon):
        text.append_text(line)
        if i in side:
            text.append("   ")
            text.append_text(side[i])
        if i < len(icon) - 1:
            text.append("\n")
    return text


class Logo(Widget):
    def render(self) -> Text:
        return build_logo(self.app.size.width)
