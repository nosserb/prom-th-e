"""Couleurs de l'interface : la palette de Prométhée, les rôles qui s'en servent et les thèmes Textual.

Les valeurs sont les mêmes que celles de la console web (src/styles/base.css) : les deux interfaces
partagent la nuit, l'or antique et le feu. Aucune couleur n'est écrite en dur ailleurs que dans ce
fichier et dans logo.py (les pixels du logo).
"""
from __future__ import annotations

from textual.theme import Theme

# ---------------------------------------------------------------- identité
NOIR = "#0a0908"        # fond
NOIR_2 = "#12100e"      # panneaux : saisie, validation, accueil
OR = "#d99a21"
AMBRE = "#ff9900"
FEU = "#ff6500"
BLANC = "#f5f0e8"       # texte

# ---------------------------------------------------------------- surfaces, traits, texte
PANNEAU = "#181410"     # bloc de code, citation
TRAIT = "#3a2f23"       # bordure au repos, ascenseur
SELECTION = "#5a3a10"   # texte sélectionné
OR_CLAIR = "#f3d27a"    # titre de premier niveau
TEXTE_2 = "#b8ac9c"

# ---------------------------------------------------------------- rôles (noms utilisés partout dans le code)
ORANGE = AMBRE          # accent principal : invite, puces, bordure active
DIM = "#9c9183"         # texte discret : aides, messages de l'utilisateur, détails (contraste 6,4 sur le fond)
GREEN = "#58b97a"       # réussite
RED = "#e5484d"         # danger, échec
YELLOW = "#f2c230"      # avertissement, refus

# Modes de saisie : conservés tels quels. Ils codent un état que tu connais déjà, et chacun est doublé
# d'un caractère d'invite et d'une ligne d'aide : la couleur n'est jamais le seul repère.
SHELL_COLOR = "#ff5fd7"   # mode « ! » (comme le mode bash de Claude Code)
MEMORY_COLOR = "#5fafff"  # mode « # » (note pour la mémoire)
PLAN_COLOR = "#5fd7d7"    # mode plan (Shift+Tab)
AGENT_COLOR = "#af87ff"   # agents
CODE_COLOR = "#5fd787"    # IA de code

DIFF_DEL = "#ffd7d7 on #5f1f1f"
DIFF_ADD = "#d7ffd7 on #1f4f1f"

# ---------------------------------------------------------------- politique : un signe et un mot, jamais la couleur seule
# issue rendue par la politique → (signe, libellé, couleur)
NIVEAUX = {
    "read": ("●", "lecture", GREEN),
    "sensitive": ("▲", "sensible", YELLOW),
    "outside": ("◆", "hors politique", FEU),
    "refused": ("✕", "refusée", RED),
}

# ---------------------------------------------------------------- thèmes Textual
# Les widgets de Textual (Markdown, zone de saisie, notifications, ascenseurs) prennent leurs couleurs
# dans le thème : sans lui, les titres, les liens et les tableaux des réponses sortaient en bleu.
_VARIABLES = {
    "markdown-h1-color": OR_CLAIR, "markdown-h1-background": "transparent", "markdown-h1-text-style": "bold",
    "markdown-h2-color": OR, "markdown-h2-background": "transparent", "markdown-h2-text-style": "bold",
    "markdown-h3-color": AMBRE, "markdown-h3-background": "transparent", "markdown-h3-text-style": "bold",
    "markdown-h4-color": TEXTE_2, "markdown-h4-background": "transparent", "markdown-h4-text-style": "bold",
    "markdown-h5-color": TEXTE_2, "markdown-h5-background": "transparent", "markdown-h5-text-style": "italic",
    "markdown-h6-color": DIM, "markdown-h6-background": "transparent", "markdown-h6-text-style": "italic",
    "link-color": AMBRE, "link-style": "underline", "link-background": "transparent",
    "link-color-hover": BLANC, "link-background-hover": SELECTION, "link-style-hover": "bold",
    "text-primary": AMBRE, "text-secondary": OR, "text-accent": FEU,
    "text-warning": YELLOW, "text-error": RED, "text-success": GREEN,
    "scrollbar": TRAIT, "scrollbar-hover": AMBRE, "scrollbar-active": AMBRE,
    "border": AMBRE, "border-blurred": TRAIT,
    "input-selection-background": SELECTION,
    "screen-selection-background": SELECTION, "screen-selection-foreground": BLANC,
    "block-cursor-background": AMBRE, "block-cursor-foreground": NOIR, "block-cursor-text-style": "bold",
}

THEME = "promethee"
THEME_TERMINAL = "promethee-terminal"
# Préférence « fond » → thème
FONDS = {"promethee": THEME, "terminal": THEME_TERMINAL}

THEMES = (
    # Le fond de Prométhée : la nuit, peinte par l'application.
    Theme(name=THEME, dark=True, primary=AMBRE, secondary=OR, accent=FEU, foreground=BLANC, background=NOIR,
          surface=NOIR_2, panel=PANNEAU, success=GREEN, warning=YELLOW, error=RED,
          variables={**_VARIABLES, "scrollbar-background": NOIR, "scrollbar-background-hover": NOIR,
                     "scrollbar-background-active": NOIR, "scrollbar-corner-color": NOIR}),
    # Le fond de ton terminal (transparence, image de fond) : rien n'est peint derrière le texte.
    Theme(name=THEME_TERMINAL, dark=True, ansi=True, primary=AMBRE, secondary=OR, accent=FEU, success=GREEN,
          warning=YELLOW, error=RED, foreground="ansi_default", background="ansi_default", surface="ansi_default",
          panel="ansi_default", boost="ansi_default",
          variables={**_VARIABLES, "ansi-background": "ansi_black", "ansi-foreground": "ansi_white",
                     "scrollbar-background": "ansi_default", "scrollbar-background-hover": "ansi_default",
                     "scrollbar-background-active": "ansi_default", "scrollbar-corner-color": "ansi_default"}),
)
