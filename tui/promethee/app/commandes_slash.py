"""Aiguillage des commandes « / » et commandes simples (aide, modèle, copier, sauver, effacer)."""
from __future__ import annotations

import datetime as dt
import inspect
import re
import shutil
import subprocess

from textual import work

from ..agents import AGENT_TOOL
from ..appels import call_args
from ..commandes import expand_command, find_command, find_custom_command
from ..config import CREATE_NO_WINDOW, SAVE_DIR
from ..consignes import FILE_TOOL_NAMES, SEARCH_TOOL_NAMES
from ..conversation import new_session_id
from ..fichiers import search_desc
from ..presse_papiers import copy_windows
from ..recherche import OUTIL as WEB_TOOL
from ..shell import decode_output, refreshed_env
from ..textes import HELP
from ..theme import GREEN, PLAN_COLOR, RED, YELLOW

# Mise à jour de Prométhée : réinstallation globale du paquet depuis le dépôt GitHub.
UPDATE_SOURCE = "git+https://github.com/nosserb/prom-th-e.git"


class CommandesSlash:
    """Partie de PrometheeApp : aiguillage des commandes « / » et commandes simples (aide, modèle, copier, sauver, effacer)."""

    # ------------------------------------------------------------------ commandes
    async def run_command(self, cmd: str) -> None:
        """Lance une commande « / ». La liste, ses alias et la méthode qui traite chacune sont dans commandes.COMMANDS."""
        name, _, arg = cmd[1:].partition(" ")
        name, arg = name.lower(), arg.strip()
        command = find_command(name)
        if command is None:
            custom = find_custom_command(name, self.cwd)
            if custom is not None:
                # Commande personnalisée : son texte part à Prométhée comme un message
                if self.generating:
                    self.notify("Prométhée travaille encore. Esc pour l'interrompre.", severity="warning")
                    return
                content = expand_command(custom, arg)
                self.send_message(cmd, content, intent=content)
                return
            self.add_user(cmd)
            self.add_notice(f"Commande inconnue : /{name}. Tape /aide pour la liste.", YELLOW)
            return
        if command.nom != "/clear":
            self.add_user(cmd)   # /clear efface l'écran : inutile d'y afficher la commande
        result = getattr(self, command.action)(arg)
        if inspect.isawaitable(result):
            await result

    def cmd_aide(self, arg: str = "") -> None:
        self.add_notice_md(HELP)

    def cmd_modele(self, arg: str = "") -> None:
        if self.generating and arg:
            self.add_notice("Attends la fin de la réponse avant de changer de modèle.", YELLOW)
        else:
            self.list_models(arg or None)

    def cmd_sortie(self, arg: str = "") -> None:
        if self.last_output:
            self.add_notice_md(f"**Sortie complète de la dernière commande**\n\n```text\n{self.last_output}\n```")
        else:
            self.add_notice("Aucune commande exécutée pour l'instant.", YELLOW)

    def cmd_compact(self, arg: str = "") -> None:
        self.start_compact(arg)

    def cmd_memoire(self, arg: str = "") -> None:
        if arg.lower() in ("ouvrir", "open", "modifier", "edit", "editer", "éditer"):
            self.open_memory()
        else:
            self.show_memory()

    def cmd_plan(self, arg: str = "") -> None:
        self.set_plan_mode(not self.plan_mode)
        self.add_notice("Mode plan activé : Prométhée propose un plan sans rien exécuter (Shift+Tab ou /plan "
                        "pour quitter)." if self.plan_mode else "Mode plan désactivé.", PLAN_COLOR)

    def cmd_update(self, arg: str = "") -> None:
        npm = shutil.which("npm")
        if not npm:
            self.add_notice("npm est introuvable : impossible de lancer la mise à jour d'ici. Mets à jour Prométhée "
                            f"depuis un terminal avec `npm install -g --install-links {UPDATE_SOURCE}`.", f"bold {YELLOW}")
            return
        self.add_notice("Mise à jour de Prométhée en cours… (réinstallation depuis GitHub)")
        self._run_update(npm)

    @work(thread=True, exclusive=True, group="update")
    def _run_update(self, npm: str) -> None:
        """Réinstalle le paquet global depuis GitHub, sans figer l'interface. Ne relance jamais prmt de lui-même."""
        try:
            # --install-links : copier les fichiers du dépôt git au lieu d'y laisser un lien vers le cache npm
            # (sinon, sur certains environnements, l'install « réussit » mais pose un lien cassé).
            proc = subprocess.run([npm, "install", "-g", "--install-links", UPDATE_SOURCE],
                                  env=refreshed_env(), stdin=subprocess.DEVNULL, capture_output=True,
                                  creationflags=CREATE_NO_WINDOW, timeout=600)
        except (OSError, subprocess.SubprocessError) as err:
            self.call_from_thread(self.add_notice, f"Mise à jour impossible : {err}. Tu peux la lancer à la main avec "
                                  f"`npm install -g --install-links {UPDATE_SOURCE}`.", f"bold {RED}")
            return
        if proc.returncode == 0:
            self.call_from_thread(self.add_notice, "Prométhée est à jour. Quitte puis relance `prmt` pour profiter de "
                                  "la nouvelle version.", GREEN)
            return
        tail = (decode_output(proc.stderr).strip() or decode_output(proc.stdout).strip()) or "(aucune sortie)"
        if len(tail) > 400:
            tail = "…" + tail[-400:]
        self.call_from_thread(self.add_notice, f"La mise à jour a échoué (code {proc.returncode}) :\n{tail}\n"
                              f"Tu peux réessayer depuis un terminal avec `npm install -g --install-links {UPDATE_SOURCE}`.",
                              f"bold {RED}")

    def cmd_quitter(self, arg: str = "") -> None:
        self.exit()

    async def clear_conversation(self, arg: str = "") -> None:
        if self.generating:
            # Le travail en cours est interrompu ; l'effacement se fait quand il a rendu la main (voir le
            # setter de « generating »). Avant, sa fin remettait l'ancienne conversation en place après l'effacement.
            self._clear_after = True
            self.interrompre()
            return
        self.messages = []
        self.summary = ""
        # Une nouvelle conversation repart sans autorisation de session
        self.allow_edits = False
        self.allowed.clear()
        self.allowed_lines.clear()
        self.session_id = new_session_id()
        self.session_created = dt.datetime.now().isoformat(timespec="seconds")
        self.session_title = ""
        self.last_answer = ""
        self.ctx_used = 0
        self.tasks = []
        self.render_tasks()
        if self._agent_draft is not None:
            self.set_agent_draft(None)
        await self.chat.remove_children()
        await self.chat.mount_all(list(self._welcome_widgets()))
        self.chat.anchor(False)
        self.chat.scroll_home(animate=False)
        self.update_status()
        self.notify("Nouvelle conversation", timeout=2)

    def copy_text(self, text: str) -> None:
        if not copy_windows(text):
            self.copy_to_clipboard(text)  # repli : séquence OSC 52 du terminal

    def cmd_copy(self, arg: str = "") -> None:
        if not self.last_answer:
            self.add_notice("Rien à copier pour l'instant.", YELLOW)
            return
        text = self.last_answer
        if arg.lower().startswith("code"):
            blocks = re.findall(r"```[^\n]*\n(.*?)```", text, flags=re.S)
            if not blocks:
                self.add_notice("Pas de bloc de code dans la dernière réponse.", YELLOW)
                return
            text = "\n\n".join(b.rstrip("\n") for b in blocks)
        self.copy_text(text)
        what = "Blocs de code copiés" if arg.lower().startswith("code") else "Dernière réponse copiée"
        self.add_notice(f"{what} dans le presse-papiers ({len(text)} caractères).", GREEN)

    def cmd_save(self, arg: str = "") -> None:
        if not self.messages:
            self.add_notice("La conversation est vide.", YELLOW)
            return
        now = dt.datetime.now()
        path = SAVE_DIR / f"conversation-{now:%Y-%m-%d_%H-%M-%S}.md"
        out = [f"# Conversation Prométhée ({self.model}), {now:%d/%m/%Y %H:%M}\n"]
        for m in self.messages:
            if m["role"] == "user":
                out.append(f"## Toi\n\n{m['content']}\n")
            elif m["role"] == "assistant":
                if m.get("content", "").strip():
                    out.append(f"## Prométhée\n\n{m['content']}\n")
                for call in m.get("tool_calls") or []:
                    name = (call.get("function") or {}).get("name") or "?"
                    args = call_args(call)
                    if name in FILE_TOOL_NAMES:
                        out.append(f"**{name}** : `{args.get('chemin', '')}`\n")
                    elif name in SEARCH_TOOL_NAMES:
                        out.append(f"**{name}** : {search_desc(name, args, str(args.get('dossier') or ''))}\n")
                    elif name == AGENT_TOOL:
                        out.append(f"**Agent {args.get('agent', '?')}** : {args.get('tache', '')}\n")
                    elif name == WEB_TOOL:
                        out.append(f"**Recherche web** : « {args.get('requete', '')} »\n")
                    else:
                        command = args.get("commande") or args.get("command") or args.get("cmd") or ""
                        out.append(f"**Commande exécutée :**\n\n```powershell\n{command}\n```\n")
            elif m["role"] == "tool":
                out.append(f"**Résultat :**\n\n```text\n{m['content']}\n```\n")
        try:
            SAVE_DIR.mkdir(parents=True, exist_ok=True)
            path.write_text("\n".join(out), encoding="utf-8")
        except OSError as err:
            self.add_notice(f"Enregistrement impossible dans {path} : {err}", f"bold {RED}")
            return
        self.add_notice(f"Conversation enregistrée : {path}", GREEN)
