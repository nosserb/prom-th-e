"""Ce que le modèle reçoit : outils déclarés, consignes, rappels et relances mesurés sur le modèle 8B."""
from __future__ import annotations

import re
from pathlib import Path

# --------------------------------------------------------------------------- Outil : exécution de commandes
TOOL_NAME = "executer_commande"
TOOL = {
    "type": "function",
    "function": {
        "name": TOOL_NAME,
        "description": "Exécute une commande PowerShell sur l'ordinateur de l'utilisateur (Windows 11) et renvoie "
                       "sa sortie. L'utilisateur valide chaque commande avant son exécution.",
        "parameters": {
            "type": "object",
            "properties": {
                "commande": {"type": "string", "description": "La commande PowerShell à exécuter."},
                "explication": {"type": "string", "description": "En une phrase courte : ce que fait la commande et pourquoi."},
            },
            "required": ["commande", "explication"],
        },
    },
}

# --------------------------------------------------------------------------- Outils : fichiers
READ_TOOL, WRITE_TOOL, EDIT_TOOL = "lire_fichier", "ecrire_fichier", "modifier_fichier"
FILE_TOOL_NAMES = {READ_TOOL, WRITE_TOOL, EDIT_TOOL}
_PATH_PARAM = {"type": "string", "description": "Chemin du fichier : absolu, ou relatif au dossier courant."}
_WHY_PARAM = {"type": "string", "description": "En une phrase courte : ce que change cette écriture et pourquoi."}
FILE_TOOLS = [
    {"type": "function", "function": {
        "name": READ_TOOL,
        "description": "Lit un fichier texte de l'ordinateur de l'utilisateur et renvoie son contenu avec les numéros "
                       "de ligne. À utiliser avant de modifier un fichier.",
        "parameters": {"type": "object", "properties": {
            "chemin": _PATH_PARAM,
            "debut": {"type": "integer", "description": "Optionnel : première ligne à lire (1 = début du fichier)."},
            "fin": {"type": "integer", "description": "Optionnel : dernière ligne à lire."},
        }, "required": ["chemin"]}}},
    {"type": "function", "function": {
        "name": WRITE_TOOL,
        "description": "Crée un fichier texte, ou remplace entièrement son contenu. L'utilisateur voit le contenu "
                       "(ou les différences) et valide avant l'écriture.",
        "parameters": {"type": "object", "properties": {
            "chemin": _PATH_PARAM,
            "contenu": {"type": "string", "description": "Le contenu complet du fichier."},
            "explication": _WHY_PARAM,
        }, "required": ["chemin", "contenu", "explication"]}}},
    {"type": "function", "function": {
        "name": EDIT_TOOL,
        "description": "Modifie une partie d'un fichier existant en remplaçant un extrait exact par un nouveau texte. "
                       "L'utilisateur voit les différences et valide avant l'écriture.",
        "parameters": {"type": "object", "properties": {
            "chemin": _PATH_PARAM,
            "ancien_texte": {"type": "string", "description": "Extrait EXACT du fichier à remplacer, copié depuis "
                             "lire_fichier (sans les numéros de ligne), assez long pour n'apparaître qu'une fois."},
            "nouveau_texte": {"type": "string", "description": "Le texte qui remplace cet extrait."},
            "explication": _WHY_PARAM,
        }, "required": ["chemin", "ancien_texte", "nouveau_texte", "explication"]}}},
]
# --------------------------------------------------------------------------- Outils : recherche (lecture seule)
# Comme Glob / Grep dans Claude Code : sans validation. Mesuré : « trouve les .log » → chercher_fichiers 3/3 (sans eux,
# il essayait de « lire » le dossier 3/3), « quels fichiers contiennent password » → chercher_texte 3/3, et les autres
# demandes gardent le bon outil (15/15).
SEARCH_FILES_TOOL, SEARCH_TEXT_TOOL = "chercher_fichiers", "chercher_texte"
SEARCH_TOOL_NAMES = {SEARCH_FILES_TOOL, SEARCH_TEXT_TOOL}
_FOLDER_PARAM = {"type": "string", "description": "Optionnel : dossier où chercher (par défaut le dossier courant)."}
SEARCH_TOOLS = [
    {"type": "function", "function": {
        "name": SEARCH_FILES_TOOL,
        "description": "Cherche des fichiers par leur nom (motif comme *.log ou rapport*.txt) dans un dossier et ses "
                       "sous-dossiers. Lecture seule, sans validation.",
        "parameters": {"type": "object", "properties": {
            "motif": {"type": "string", "description": "Motif du nom de fichier, par exemple *.log ou *config*."},
            "dossier": _FOLDER_PARAM,
        }, "required": ["motif"]}}},
    {"type": "function", "function": {
        "name": SEARCH_TEXT_TOOL,
        "description": "Cherche un texte (ou une expression régulière) dans le contenu des fichiers d'un dossier et de "
                       "ses sous-dossiers ; renvoie les lignes trouvées avec le fichier et le numéro de ligne. Lecture "
                       "seule, sans validation.",
        "parameters": {"type": "object", "properties": {
            "texte": {"type": "string", "description": "Le texte ou l'expression régulière à chercher."},
            "dossier": _FOLDER_PARAM,
            "fichiers": {"type": "string", "description": "Optionnel : seulement les fichiers dont le nom correspond à "
                                                          "ce motif, par exemple *.log."},
        }, "required": ["texte"]}}},
]
TOOLS = [TOOL] + FILE_TOOLS + SEARCH_TOOLS

TOOL_GUIDE = """

## Exécution de commandes
Tu as accès à l'ordinateur de l'utilisateur grâce à l'outil `executer_commande` (PowerShell 5.1 sous Windows 11).
Dossier courant : {cwd}. Date : {date}. L'utilisateur valide chaque commande avant son exécution.
Toi, tu n'as pas de navigateur, mais l'ordinateur est connecté à Internet : une commande peut s'en servir si c'est utile (par exemple `curl.exe -s -4 https://ifconfig.me` donne l'adresse IP publique IPv4, et `-6` au lieu de `-4` l'IPv6).

Quand utiliser l'outil :
- Dès que la question porte sur CETTE machine (son IP, ses ports, ses fichiers, ses processus, sa configuration, ses logs…) : exécute la commande toi-même avec l'outil au lieu d'expliquer à l'utilisateur comment faire.
- Quand l'utilisateur te demande d'agir (créer, tester, lancer, scanner une cible autorisée…).
- Pas pour une question de cours ou une explication générale : là, réponds directement.

Sécurité :
- Chaque commande que tu proposes est d'abord contrôlée par la politique de sécurité de Prométhée (liste blanche, périmètre), puis affichée à l'utilisateur, qui la valide ou la refuse.
- Donc ne refuse jamais toi-même une action que l'utilisateur te demande explicitement (même supprimer, modifier ou installer quelque chose sur sa machine) : propose la commande exacte avec l'outil. Si la politique la refuse, le résultat de l'outil te dit pourquoi et ce que l'utilisateur peut autoriser : transmets-le-lui, sans chercher un détour.
- Ne demande JAMAIS de confirmation par écrit (« voulez-vous vraiment… ? ») : l'interface affiche déjà la commande à l'utilisateur pour qu'il la valide. Appelle directement l'outil.
- Quand l'utilisateur te donne une commande précise à exécuter, appelle immédiatement l'outil avec cette commande exacte, sans la recopier en texte.
- De ta propre initiative, en revanche, utilise seulement des commandes en lecture seule : ne modifie ni ne supprime rien sans qu'on te l'ait demandé.

Comment l'utiliser :
- Une commande à la fois, qui fait exactement ce qui est demandé (rien de plus).
- Si le résultat ne répond pas à la question (mauvaise commande, sortie vide, erreur), exécute directement une meilleure commande avec l'outil.
- Après le résultat, réponds à la question de l'utilisateur avec les VRAIES données de la sortie (valeurs, noms, chiffres). Ne réexplique pas la commande.
- N'invente jamais d'information absente de la sortie.
- Si l'utilisateur refuse une commande, arrête-toi et attends ses instructions.

Fichiers (utilise ces outils plutôt que des commandes PowerShell pour lire ou écrire un fichier) :
- `lire_fichier` : lire un fichier ; le contenu revient avec les numéros de ligne. Lis toujours un fichier avant de le modifier.
- `ecrire_fichier` : créer un fichier (script, notes, rapport…) ou remplacer tout son contenu. Sans chemin précis, crée-le dans le dossier courant.
- `modifier_fichier` : changer une partie d'un fichier ; `ancien_texte` doit être copié exactement depuis `lire_fichier`, sans les numéros de ligne.
- L'utilisateur voit les différences et valide chaque écriture.

Installer un logiciel sous Windows (avec winget, jamais avec une URL de téléchargement devinée) :
- Lance `winget install <nom du logiciel> --accept-package-agreements --accept-source-agreements`, sans --id : winget trouve lui-même le paquet à partir de son nom.
- Si winget répond « No package found » ou « Multiple packages found », lance `winget search <mot-clé>`, puis réessaie avec `--id <Id exact lu dans la colonne Id>`.
- Mets entre guillemets tout chemin qui contient des espaces.

Recherche (lecture seule, sans validation : préfère-les aux commandes pour chercher) :
- `chercher_fichiers` : trouver des fichiers par leur nom (motif *.log, *config*…).
- `chercher_texte` : trouver un mot ou une expression dans le contenu des fichiers."""

# Rappel ajouté (invisible) au dernier message de l'utilisateur : sans lui, ce modèle de 8B
# oublie l'outil dans les longues conversations (mesuré : 2-3/5 sans, 5/5 avec).
# Il cite aussi les outils fichiers : sans eux, le modèle créait les fichiers avec `echo … > fichier` (4/4).
TOOL_REMINDER = ("\n\n(Rappel système : si ma demande consiste à agir sur ma machine ou à l'observer, appelle "
                 "directement l'outil adapté (executer_commande, ou lire_fichier / ecrire_fichier / modifier_fichier "
                 "pour un fichier, chercher_fichiers / chercher_texte pour chercher) ; je validerai dans l'interface.)")

# ---------------------------------------------------------------- interpréteur de la demande
# Avant de répondre, un appel très court (≈0,3 s) classe la demande : « action » (exécuter) ou
# « explication » (répondre directement). Mesuré : 18/19 demandes bien classées. Sans lui, le modèle
# exécutait des commandes pour des questions de cours (« explique netstat » → netstat lancé 4/4).
ROUTER_SYSTEM = """Tu es un classificateur. L'utilisateur parle à un assistant de cybersécurité qui peut exécuter des commandes sur son PC Windows. Classe sa DERNIÈRE demande :
- "action" : il veut que l'assistant FASSE quelque chose maintenant ou obtienne une information réelle (sur son PC, son réseau, un site, un fichier) : afficher, lire ou ouvrir un fichier, vérifier, chercher, scanner, auditer, tester, installer, créer, modifier, corriger, supprimer, lancer. Une relance courte (« install le », « vas-y », « c'est pas ça ») après une action est aussi une action.
- "explication" : il veut apprendre ou comprendre : un cours, une définition, « comment faire », « c'est quoi », « explique », « donne-moi les commandes », un exemple de code à lire, un avis, ou une simple discussion (« merci »).
Indique aussi "code" : true si la demande porte sur la programmation : écrire, compléter, corriger, relire ou expliquer un programme, un script ou un extrait de code (Rust, Python, C, JavaScript, script PowerShell…), ou une erreur de compilation ; une relance courte après une demande de code (« corrige-le », « relance-le ») aussi. false pour tout le reste : commandes système ou réseau à lancer, cybersécurité, cours général, discussion.
Réponds uniquement en JSON."""
ROUTER_SCHEMA = {"type": "object", "properties": {"type": {"type": "string", "enum": ["action", "explication"]},
                                                  "code": {"type": "boolean"}}, "required": ["type", "code"]}

# --------------------------------------------------------------------------- IA de code (bascule automatique)
# Quand l'interpréteur reconnaît une demande de programmation, la réponse est confiée à un modèle meilleur en code
# (même conversation, mêmes outils, même validation), puis Prométhée reprend la main au message suivant.
CODE_MODEL = "qwen3.5:9b"
CODE_SYSTEM = """

## Mode code
Pour cette demande, tu tournes sur {model}, un modèle meilleur en programmation : tu restes Prométhée et tu réponds en français.
- Rust (cargo, rustc) et Python sont déjà installés sur ce PC : ne les installe pas.
- Quand l'utilisateur veut un programme ou un script, écris-le dans un fichier avec ecrire_fichier (ou modifier_fichier), pas seulement dans ta réponse.
- Puis vérifie-le toi-même avec executer_commande et corrige jusqu'à zéro erreur : Rust → `cargo new nom --vcs none`, le code dans nom\\src\\main.rs, puis `cargo check --manifest-path nom\\Cargo.toml` (un fichier .rs seul : `rustc --edition 2021 fichier.rs`) ; Python → `python -m py_compile fichier.py` puis exécution ; script PowerShell → exécution.
- Puis lance-le vraiment : s'il lit un fichier, crée un petit fichier d'exemple avec ecrire_fichier et lance le programme dessus ; vérifie que la sortie est juste.
- N'écris jamais qu'un code compile ou fonctionne sans l'avoir vu dans une sortie de commande."""
EXPLAIN_REMINDER = "\n\n(Rappel système : ceci est une question de cours ou une discussion. Réponds directement, sans exécuter de commande.)"
# Retour à Prométhée après l'IA de code : sur « merci ! », il refaisait toute la demande de code (3/4 ; 0/4 avec ce rappel)
RETURN_REMINDER = ("\n\n(Rappel système : ceci est une question de cours ou une discussion. Réponds directement, sans exécuter "
                   "de commande. Ta réponse précédente a terminé la demande d'avant : ne la refais pas, réponds seulement "
                   "à ce dernier message, en une ou deux phrases si c'est un remerciement ou une simple discussion.)")
# IA de code qui annonce son plan (« Allons-y : d'abord créer le projet ») sans rien lancer : relancée
CODE_START = re.compile(r"allons-y|commençons|je vais (?:maintenant )?(?:écrire|créer|commencer|coder)|"
                        r"d'abord,? (?:je |cré|écri)", re.I)

# Méthode ajoutée à la demande quand on demande un audit : le modèle suit alors de vraies étapes
# au lieu d'inventer des commandes (mesuré : 8/8 démarrent l'audit avec l'outil).
AUDIT_RE = re.compile(r"audit|pentest|test d.intrusion|vuln[ée]rabilit", re.I)
AUDIT_PLAYBOOK = """

(Méthode pour un audit autorisé d'un site web ou d'une machine : exécute toi-même chaque étape avec l'outil, une commande à la fois, au lieu de me donner une liste de commandes.
1. `Resolve-DnsName <domaine>` : adresses IP et serveurs DNS.
2. `nmap -Pn -sV --top-ports 100 <cible>` : ports ouverts et versions des services.
3. `curl.exe -sI https://<domaine>` : en-têtes HTTP (serveur, HSTS, CSP, X-Frame-Options, cookies).
4. `nmap -Pn -p 443 --script ssl-enum-ciphers <domaine>` : configuration TLS.
5. `curl.exe -s https://<domaine>/robots.txt` : chemins déclarés.
Après chaque résultat, passe directement à l'étape suivante. À la fin seulement, fais le rapport : constats réels, risques, recommandations.)"""

# Relance quand, pour une demande d'action, le modèle écrit des commandes au lieu de les exécuter.
NUDGE = ("(Contrôle automatique : je t'ai demandé d'agir, pas de m'écrire des commandes ou des appels d'outils en texte. "
         "Fais-le maintenant toi-même en appelant vraiment l'outil : executer_commande pour une commande, "
         "lire_fichier / ecrire_fichier / modifier_fichier pour un fichier.)")
# Relance quand le modèle annonce l'étape suivante (« Passons au scan… ») mais rend la main sans l'exécuter.
CONTINUE = ("(Contrôle automatique : la tâche n'est pas terminée. Exécute maintenant l'étape suivante avec l'outil "
            "adapté. S'il ne reste vraiment plus rien à exécuter, fais le rapport final.)")
ANNOUNCE = re.compile(r"passons|prochaine étape|étape suivante|lançons|exécutons|"
                      r"je vais (?:maintenant )?(?:lancer|exécuter|scanner|vérifier|analyser|compiler|tester)|"
                      r"\bje (?:compile|teste|recompile)\b", re.I)
MAX_CONTINUES = 6
# Pendant un plan accepté ou un audit, il demande parfois « Je l'exécute ? » au lieu de continuer
ASK_CONFIRM = re.compile(r"(?:je l'exécute|je continue|on continue|je lance|voulez-vous|veux-tu|dois-je|souhaitez-vous|"
                         r"est-elle correcte|est-ce correct)[^?\n]{0,80}\?|veuillez (?:valider|confirmer)|"
                         r"valide[rz]? (?:cette|la) commande|confirme[rz]? (?:cette|la) commande", re.I)
NO_CONFIRM = ("(Contrôle automatique : ne me demande pas de confirmation par écrit, je valide déjà chaque commande dans "
              "l'interface. Exécute maintenant l'étape suivante du plan avec l'outil adapté. S'il ne reste plus rien à "
              "exécuter, fais le bilan.)")
# Un agent qui vient de modifier du code conclut souvent « ça devrait marcher » sans recompiler (vu en Rust) :
# relancé jusqu'à 2 fois pour vérifier d'abord.
CODE_EXTS = {".rs", ".c", ".h", ".cpp", ".cc", ".hpp", ".go", ".java", ".cs", ".py", ".js", ".ts"}
VERIFY = ("(Contrôle automatique : tu as modifié {path} mais tu n'as rien relancé depuis : tu ne sais pas encore si ça "
          "marche. Vérifie maintenant avec executer_commande ({how}), corrige s'il reste des erreurs, et seulement "
          "ensuite fais ton rapport.)")


# IA de code : « ça compile » n'est pas « ça marche » (vu : programme Rust compilé, jamais lancé, qui ne trouvait aucune
# ligne car il cherchait « Failed password from » au lieu de « Failed password for root from »).
COMPILE_ONLY = re.compile(r"^\s*(?:cd\s[^;]+;\s*)?(?:cargo\s+(?:check|build|clippy|fmt)|rustc\s+(?!--explain|--version)|"
                          r"python(?:\.exe)?\s+-m\s+(?:py_compile|compileall)|gcc\s|g\+\+\s|clang\s|javac\s|go\s+(?:build|vet)|tsc\b)",
                          re.I)
INSPECT_CMD = re.compile(r"^\s*(?:Get-ChildItem|Get-Content|Get-Item|Test-Path|Resolve-Path|Select-String|dir|ls|type|cat)\b",
                         re.I)
EMPTY_REPORT = ("(Contrôle automatique : ta réponse est vide. Fais maintenant ton rapport final en français : ce que tu as "
                "écrit, le résultat de la dernière compilation ou exécution, et ce qui ne marche pas encore s'il reste un "
                "problème.)")
RUN_CHECK = ("(Contrôle automatique : ça compile, mais tu n'as pas encore lancé le programme : tu ne sais pas s'il donne le "
             "bon résultat. S'il lit un fichier, crée d'abord un petit fichier d'exemple avec ecrire_fichier. Lance-le avec "
             "executer_commande (cargo run --manifest-path … -- arguments, python fichier.py arguments…), compare sa sortie "
             "au résultat attendu et corrige si besoin, puis fais ton rapport. Si ce n'est pas un programme qu'on peut "
             "lancer, dis-le simplement.)")


def verify_nudge(path: str, cwd: Path) -> str:
    """Relance « vérifie ton code », avec la commande adaptée au fichier modifié."""
    file = Path(path) if Path(path).is_absolute() else cwd / path
    ext = file.suffix.lower()
    if ext == ".rs":
        toml = next((d / "Cargo.toml" for d in file.parents if (d / "Cargo.toml").is_file()), None)
        how = (f"`cargo check --manifest-path \"{toml}\"`, puis cargo run ou cargo test" if toml else
               f"ce fichier n'est dans aucun projet cargo : compile-le avec `rustc --edition 2021 \"{file}\"`, "
               "puis lance l'exécutable produit")
    elif ext == ".py":
        how = f"`python -m py_compile \"{file}\"`, puis lance-le sur un petit exemple"
    else:
        how = "la commande qui le compile ou le lance"
    return VERIFY.format(path=path, how=how)
# Rapport « compilé correctement, aucune erreur » alors que sa dernière commande a échoué (vu en Rust : projet jamais
# créé, deux commandes en erreur, puis succès annoncé) : relancé une fois, puis averti dans le rapport.
SUCCESS_CLAIM = re.compile(r"(?:compil|fonctionn|march|exécut|réussi|termin)\w*(?:(?!\b(?:pas|plus|jamais)\b)[^.\n]){0,40}?"
                           r"(?:correctement|sans (?:erreur|problème)|avec succès)|aucune erreur|tout fonctionne|"
                           r"ça (?:marche|fonctionne)(?! pas)", re.I)
FAILED_CLAIM = ("(Contrôle automatique : ta dernière commande `{cmd}` a échoué (code {code}) : tu ne peux pas écrire que ça "
                "marche. Lis son erreur, corrige et relance ; ou, si tu t'arrêtes, dis honnêtement ce qui ne marche pas.)")
AUDIT_STEPS = 5  # nombre d'étapes de la méthode d'audit
REPORT_RE = re.compile(r"rapport|recommandation", re.I)

# Contrôle de la réponse finale : les adresses IP et numéros (ports, PID…) cités doivent apparaître
# dans les sorties des commandes. Ex. réel : le modèle a « listé » les ports 19444 à 19459 qui n'existent pas.
VALUE_RE = re.compile(r"(?<![\w.:])(?:\d{1,3}(?:\.\d{1,3}){3}|\d{3,5})(?![\w.:]*\d)")


def unverified_values(answer: str, references: str) -> list[str]:
    missing: list[str] = []
    for value in dict.fromkeys(VALUE_RE.findall(answer)):
        if not re.search(rf"(?<![\d.]){re.escape(value)}(?![\d])", references):
            missing.append(value)
    return missing


CODE_BLOCK = re.compile(r"```[ \t]*(?:powershell|ps1?|pwsh|cmd|bat|bash|sh|shell|console)?[ \t]*\n\s*\S", re.I)
INLINE_CMD = re.compile(r"`(?:nmap|curl(?:\.exe)?|wget|netstat|ipconfig|ping|tracert|nslookup|whoami|systeminfo|tasklist|"
                        r"winget|[A-Z][a-z]+-[A-Z][A-Za-z]+)\b[^`]*`")


# Appel d'outil écrit en texte (JSON) au lieu d'être vraiment appelé
TOOL_TEXT = re.compile(r'"(?:commande|chemin|ancien_texte|nouveau_texte|contenu)"\s*:|'
                       r"\b(?:executer_commande|lire_fichier|ecrire_fichier|modifier_fichier)\b|<tool_call>")


def writes_commands(text: str) -> bool:
    return bool(CODE_BLOCK.search(text) or INLINE_CMD.search(text) or TOOL_TEXT.search(text))
