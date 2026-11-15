"""Politique d'exécution, périmètre, journal, recherche web, état de la plateforme et fond de l'interface."""
from __future__ import annotations

import datetime as dt
import re
import time
from pathlib import Path

from rich.text import Text
from textual import work
from textual.widgets import Static

from .. import journal, preferences, recherche
from ..etat import SIGNES, collecter, pluriel, rendre
from ..politique import MODES, Indisponible, Refus
from ..theme import DIM, FONDS, GREEN, RED, YELLOW

ISSUES = {"ok": ("ok", "réussie"), "error": ("probleme", "en échec"), "refused": ("probleme", "refusée"),
          "cancelled": ("inactif", "annulée"), "info": ("info", "")}
HOTE = re.compile(r"^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$|^[0-9a-fA-F:]{2,39}$")


class Plateforme:
    """Partie de PrometheeApp : politique d'exécution, périmètre, journal, recherche web, état de la plateforme et fond de
    l'interface."""

    # ------------------------------------------------------------------ politique (fils de travail)
    @work(thread=True, exclusive=True, group="politique")
    def demarrer_politique(self) -> None:
        """Lance le moteur de politique dès l'ouverture : le premier verdict n'attend pas son démarrage."""
        ready = self.politique.demarrer()
        self.call_from_thread(self._politique_demarree, ready)

    def _politique_demarree(self, ready: bool) -> None:
        self.update_status()
        if not ready and self.politique.reliee:
            self._policy_warned = True
            self.add_notice(f"Politique indisponible ({self.politique.raison}) : tu valides chaque commande toi-même, "
                            "sans liste blanche. /etat pour le détail.", YELLOW)

    def _verdict(self, command: str):
        """Verdict de la politique pour une commande, ou None (validation manuelle). Appelé depuis un fil de travail."""
        before = self.politique.etat
        verdict = self.politique.verdict(command, self.cwd)
        if verdict is None and self.politique.reliee and not self._policy_warned:
            self._policy_warned = True
            self.call_from_thread(self.add_notice, f"Politique indisponible ({self.politique.raison}) : tu valides chaque "
                                  "commande toi-même, sans liste blanche.", YELLOW)
        elif verdict is not None:
            self._policy_warned = False
        if self.politique.etat != before:
            self.call_from_thread(self.update_status)
        return verdict

    # ------------------------------------------------------------------ journal
    def noter_commande(self, command: str, code: int | None, output: str, note: str, started: float, cwd: Path,
                       verdict, confirmation: str, source: str) -> None:
        """Une ligne de journal par commande : exécutée, en échec, arrêtée, ou refusée par toi."""
        duration = round((time.monotonic() - started) * 1000)
        if confirmation == "refus" or note.startswith("arrêtée par toi"):
            outcome, detail = "cancelled", (note[:1].upper() + note[1:] + ".") if note else "Annulée."
        elif note:
            outcome, detail = "error", note[:1].upper() + note[1:] + "."
        else:
            outcome, detail = ("ok" if code == 0 else "error"), f"Code de sortie {code} en {duration} ms."
        journal.noter("command", outcome, command, detail, command=command, cwd=str(cwd),
                      level=verdict.issue if verdict is not None else None,
                      policy=self.politique.mode if verdict is not None else "manuelle",
                      confirmation=confirmation, source=source, agent=self._agent_name or None, session=self.session_id,
                      constrained=True if verdict is not None and verdict.mode_contraint and confirmation != "refus" else None,
                      exitCode=code, durationMs=duration if confirmation != "refus" else None,
                      timedOut=True if "délai dépassé" in note else None,
                      tail=output[-journal.QUEUE_SORTIE:] if output else None)

    def noter_refus(self, command: str, verdict, source: str) -> None:
        journal.noter("refusal", "refused", command, "\n".join(r.message for r in verdict.blocages), command=command,
                      cwd=str(self.cwd), codes=[r.code for r in verdict.blocages], policy=verdict.mode, source=source,
                      agent=self._agent_name or None, session=self.session_id)

    def noter_fichier(self, tool: str, path: Path, outcome: str, detail: str, **data) -> None:
        journal.noter("command", outcome, f"{tool} {path}", detail, tool=tool, path=str(path), source="modèle",
                      agent=self._agent_name or None, session=self.session_id, **data)

    def noter_recherche(self, plan: dict, search: dict) -> None:
        """Une ligne de journal par recherche web, au format de la console : la console la lit aussi."""
        place = search.get("place")
        if search["state"] == "done":
            n = len(search["sources"])
            detail = f"{n} source{'s' if n > 1 else ''}" + (f", lieu : {place['name']}" if place else "")
        else:
            detail = search.get("error") or ""
        outcome = "ok" if search["state"] == "done" else "cancelled" if self.cancel_event.is_set() else "error"
        journal.noter("search", outcome, f"Recherche web : {recherche.cut(plan['query'], 100)}", detail,
                      donnees={"query": plan["query"], "place": place["name"] if place else plan.get("place"),
                               "sources": [s["url"] for s in search["sources"]]},
                      session=self.session_id)

    # ------------------------------------------------------------------ recherche web
    def reglage_recherche(self) -> dict:
        """{enabled, url} : dans les réglages de la console si la TUI y est reliée, sinon dans ses préférences."""
        return recherche.lire_reglage(self.politique.lien)

    def client_recherche(self, reglage: dict | None = None) -> recherche.Searxng:
        lien = self.politique.lien or {}
        return recherche.Searxng((reglage or self.reglage_recherche())["url"], str(lien.get("racine") or "") or None)

    @work(thread=True, group="plateforme")
    def cmd_recherche(self, arg: str = "") -> None:
        word = arg.strip().lower()
        lien = self.politique.lien
        fichier = recherche.fichier_partage(lien)
        where = f"réglage partagé avec la console : {fichier}" if fichier else "réglage gardé dans les préférences de la TUI"
        if word in ("on", "oui", "activer", "active"):
            enabled = True
        elif word in ("off", "non", "couper", "coupe", "desactiver", "désactiver"):
            enabled = False
        elif word:
            self.call_from_thread(self.add_notice, "Usage : /recherche · /recherche on · /recherche off", YELLOW)
            return
        else:
            reglage = self.reglage_recherche()
            self.call_from_thread(self._montrer_recherche, reglage, self.client_recherche(reglage).health(), where)
            return
        try:
            reglage = recherche.ecrire_reglage(lien, enabled=enabled)
        except (OSError, ValueError, recherche.ErreurRecherche) as err:
            self.call_from_thread(self.add_notice, f"Recherche web inchangée : {err}", RED)
            return
        journal.noter("settings", "info", f"Recherche web {'activée' if enabled else 'coupée'}", session=self.session_id,
                      search=reglage)
        if not enabled:
            self.call_from_thread(self.add_notice, f"Recherche web coupée : aucune requête ne part sur internet ({where}). "
                                  "/recherche on pour la rétablir.")
            return
        self.call_from_thread(self.add_notice, "Recherche web activée : quand une question le demande, Prométhée cherche "
                              f"sur internet par SearXNG et te montre la requête et les sources ({where}).", GREEN)
        sante = self.client_recherche(reglage).health()
        if not sante["available"]:
            self.call_from_thread(self.add_notice, f"Attention : {sante['error']}", YELLOW)

    def _montrer_recherche(self, reglage: dict, sante: dict, where: str) -> None:
        """/recherche seul : active ou non, l'adresse de SearXNG, et s'il répond."""
        text = Text()
        text.append("Recherche web : ", style="bold")
        text.append("active" if reglage["enabled"] else "coupée", style=GREEN if reglage["enabled"] else YELLOW)
        text.append(f" · {where}", style=DIM)
        if sante["available"]:
            text.append(f"\n  ● SearXNG {reglage['url']} répond en {sante['latencyMs']} ms", style=GREEN)
        else:
            text.append(f"\n  ✕ SearXNG {reglage['url']} ne répond pas : {sante['error']}", style=RED)
        text.append("\n  Quand une question demande une information récente ou un lieu, Prométhée cherche de lui-même, te "
                    "montre la requête et les sources, puis répond sans proposer de commande.", style=DIM)
        text.append("\n  /recherche on · /recherche off", style=f"italic {DIM}")
        self.chat.mount(Static(text, classes="notice"))
        self.call_after_refresh(self._follow)

    # ------------------------------------------------------------------ /politique
    @work(thread=True, group="plateforme")
    def cmd_politique(self, arg: str = "") -> None:
        politique = self.politique
        word = arg.strip().lower()
        if word in MODES:
            if word != politique.mode:
                politique.mode = word
                try:
                    preferences.ecrire(politique=word)
                except OSError:
                    pass
                journal.noter("settings", "info", f"Politique de la TUI : {word}", session=self.session_id, policy=word)
            self.call_from_thread(self.update_status)
            self.call_from_thread(self.add_notice, (
                "Politique stricte : tout refus de la liste blanche est appliqué, comme dans la console."
                if word == "stricte" else
                "Politique souple : ce que l'analyse ne sait pas vérifier (scripts, compilateurs, programmes lancés par "
                "leur chemin) t'est montré comme « hors politique » et tu le valides. Restent refusés : commande "
                "destructrice non débloquée, cible hors périmètre, protections de Windows, chemin réseau."),
                GREEN if word == "stricte" else YELLOW)
            return
        if word in ("relancer", "restart"):
            politique.fermer()
            politique._retenter_a = 0.0
            ready = politique.demarrer()
            self.call_from_thread(self.update_status)
            self.call_from_thread(self.add_notice, "Moteur de politique relancé." if ready
                                  else f"Le moteur de politique ne démarre pas : {politique.raison}", GREEN if ready else RED)
            return
        if word:
            self.call_from_thread(self.add_notice, "Usage : /politique · /politique stricte · /politique souple · "
                                  "/politique relancer", YELLOW)
            return
        resume = politique.resume()
        self.call_from_thread(self.update_status)
        if resume is None:
            self.call_from_thread(self.add_notice_md, (
                f"**Politique : validation manuelle**\n\nLe moteur de la console n'est pas disponible "
                f"({politique.raison or 'raison inconnue'}). Chaque commande t'est montrée et tu la valides, sans liste "
                "blanche ni contrôle du périmètre.\n\n*`/politique relancer` pour réessayer · `/etat` pour le détail*"))
            return
        counts = resume.get("counts") or {}
        custom = ", ".join(f"`{c.get('name')}`" for c in resume.get("custom") or []) or "aucune"
        unlocked = ", ".join(f"`{u}`" for u in resume.get("unlocked") or []) or "aucune"
        self.call_from_thread(self.add_notice_md, (
            f"**Politique {politique.mode}** (moteur de la console {politique.version})\n\n"
            f"- Liste blanche : {counts.get('read', 0)} commandes de lecture, {counts.get('sensitive', 0)} sensibles, "
            f"{counts.get('destructive', 0)} destructrices, {counts.get('forbidden', 0)} interdites.\n"
            f"- Débloquées par toi : {unlocked} · ajoutées par toi : {custom}\n"
            f"- Écriture permise dans : {', '.join(f'`{r}`' for r in resume.get('roots') or [])}\n"
            f"- Cibles réseau déclarées : {len(resume.get('targets') or [])} (`/perimetre`)\n\n"
            "`stricte` : tout refus de la liste blanche est appliqué. `souple` : le hors-liste passe à ta validation ; "
            "commande destructrice non débloquée, cible hors périmètre, protections de Windows et chemin réseau restent "
            "refusés.\n\n"
            "*`/politique stricte` · `/politique souple` · `/permissions autoriser <commande>` · `/perimetre ajouter <hôte>`*"))

    # ------------------------------------------------------------------ /permissions
    @work(thread=True, group="plateforme")
    def cmd_permissions(self, arg: str = "") -> None:
        action, _, rest = arg.partition(" ")
        action, names = action.lower(), rest.split()
        if action in ("reset", "effacer", "clear"):
            self.allowed.clear()
            self.allowed_lines.clear()
            self.allow_edits = False
            self.call_from_thread(self.add_notice, "Toutes les commandes et toutes les écritures de fichiers demanderont "
                                  "de nouveau ta validation.", GREEN)
            return
        if action in ("autoriser", "allow", "ajouter", "debloquer", "débloquer") and names:
            self._changer_liste(names, True)
            return
        if action in ("retirer", "revoke", "verrouiller", "enlever") and names:
            self._changer_liste(names, False)
            return
        if action:
            self.call_from_thread(self.add_notice, "Usage : /permissions · /permissions reset · /permissions autoriser "
                                  "<commande…> · /permissions retirer <commande…>", YELLOW)
            return
        session = sorted(self.allowed) + [f"« {line} »" for line in sorted(self.allowed_lines)]
        if session:
            self.call_from_thread(self.add_notice, "Autorisées sans validation (session) : " + ", ".join(session)
                                  + "   ·  /permissions reset pour tout redemander")
        else:
            self.call_from_thread(self.add_notice, "Aucune commande autorisée automatiquement : chaque commande demande "
                                  "ta validation.")
        if self.allow_edits:
            self.call_from_thread(self.add_notice, "Écritures de fichiers autorisées pour la session (sauf fichiers sensibles "
                                  "ou hors de ton dossier)   ·  /permissions reset pour tout redemander")
        resume = self.politique.resume()
        if resume is not None:
            custom = [str(c.get("name")) for c in resume.get("custom") or []]
            unlocked = [str(u) for u in resume.get("unlocked") or []]
            self.call_from_thread(self.add_notice, "Liste blanche (partagée avec la console) : débloquées "
                                  + (", ".join(unlocked) or "aucune") + " · ajoutées " + (", ".join(custom) or "aucune")
                                  + "   ·  /permissions autoriser <commande> · /permissions retirer <commande>")

    def _changer_liste(self, names: list[str], allow: bool) -> None:
        try:
            result = self.politique.autoriser(names) if allow else self.politique.retirer(names)
        except (Indisponible, Refus) as err:
            self.call_from_thread(self.add_notice, f"Liste blanche inchangée : {err}", RED)
            return
        if not allow:
            removed = result.get("removed") or []
            self.call_from_thread(self.add_notice, ("Autorisation retirée : " + ", ".join(removed) + ".") if removed
                                  else "Aucune de ces commandes n'était autorisée par toi.", GREEN if removed else YELLOW)
            return
        if result.get("unlocked"):
            self.call_from_thread(self.add_notice, "Débloquée : " + ", ".join(result["unlocked"]) + ". Chaque exécution "
                                  "te sera montrée et signalée en rouge. /permissions retirer pour la reverrouiller.", YELLOW)
        if result.get("added"):
            self.call_from_thread(self.add_notice, "Ajoutée à ta liste blanche : " + ", ".join(result["added"])
                                  + ". Ses arguments ne sont pas contrôlés : chaque exécution te sera montrée.", YELLOW)
        if result.get("already"):
            self.call_from_thread(self.add_notice, "Déjà autorisée : " + ", ".join(result["already"]) + ".")
        for refused in result.get("refused") or []:
            self.call_from_thread(self.add_notice, f"Non autorisée : {refused.get('name')} ({refused.get('reason')}).", RED)

    # ------------------------------------------------------------------ /perimetre
    def cmd_perimetre(self, arg: str = "") -> None:
        action, _, rest = arg.partition(" ")
        action, rest = action.lower(), rest.strip()
        if action in ("ajouter", "add", "declarer", "déclarer") and rest:
            host, _, note = rest.partition(" ")
            self._demander_attestation(host.strip().lower(), note.strip())
        elif action in ("retirer", "remove", "enlever", "supprimer") and rest:
            self._retirer_cible(rest.split()[0].lower())
        elif action:
            self.add_notice("Usage : /perimetre · /perimetre ajouter <hôte> [note] · /perimetre retirer <hôte>", YELLOW)
        else:
            self._montrer_perimetre()

    @work(thread=True, group="plateforme")
    def _montrer_perimetre(self) -> None:
        resume = self.politique.resume()
        if resume is None:
            self.call_from_thread(self.add_notice, "Périmètre non contrôlé : la politique n'est pas disponible "
                                  f"({self.politique.raison or 'raison inconnue'}).", YELLOW)
            return
        targets = resume.get("targets") or []
        lines = "\n".join(f"- `{t.get('host')}`" + (" (sous-domaines compris)" if t.get("includeSubdomains") else "")
                          + (f" · {t.get('note')}" if t.get("note") else "") + f" · attestée le {str(t.get('attestedAt') or '')[:10]}"
                          for t in targets)
        self.call_from_thread(self.add_notice_md, (
            "**Périmètre autorisé**\n\n"
            "Les tests de ports et les audits ne sont permis que sur cette machine et sur les cibles que tu as déclarées, "
            "parce qu'elles t'appartiennent ou que tu as une autorisation écrite.\n\n"
            + (lines if lines else "Aucune cible déclarée : seuls les tests sur cette machine (127.0.0.1) sont permis.")
            + "\n\n*`/perimetre ajouter <hôte> [note]` · `/perimetre retirer <hôte>` · la console web montre la même liste*"))

    def _demander_attestation(self, host: str, note: str) -> None:
        if not HOTE.match(host) or "/" in host:
            self.add_notice(f"« {host} » n'est pas un hôte unique (nom ou adresse IP, sans plage ni masque).", RED)
            return
        domain = not re.fullmatch(r"[0-9.]+|[0-9a-fA-F:]+", host)
        body = Text.assemble((f"  {host}\n", "bold"), (f"  {note}\n" if note else "", DIM),
                             ("\n  Les tests ne sont permis que sur des systèmes qui t'appartiennent ou pour lesquels tu as une\n"
                              "  autorisation écrite. Cette attestation est datée et inscrite au journal.", DIM))
        options = [("yes", "J'atteste que cette cible m'appartient ou que j'ai une autorisation écrite")]
        if domain:
            options.append(("sub", "J'atteste la même chose pour ce domaine et ses sous-domaines"))
        options.append(("no", "Annuler (Esc)"))

        def chosen(decision: str) -> None:
            if decision in ("yes", "sub"):
                self._ajouter_cible(host, note, decision == "sub")

        self.ask("Déclarer une cible", body, "Ajouter cette cible à ton périmètre ?", options, chosen)

    @work(thread=True, group="plateforme")
    def _ajouter_cible(self, host: str, note: str, subdomains: bool) -> None:
        try:
            self.politique.ajouter_cible(host, note, subdomains)
        except (Indisponible, Refus) as err:
            self.call_from_thread(self.add_notice, f"Cible non ajoutée : {err}", RED)
            return
        self.call_from_thread(self.add_notice, f"Cible ajoutée au périmètre : {host}"
                              + (" et ses sous-domaines" if subdomains else "") + ". /perimetre retirer pour l'enlever.", GREEN)

    @work(thread=True, group="plateforme")
    def _retirer_cible(self, host: str) -> None:
        try:
            self.politique.retirer_cible(host)
        except (Indisponible, Refus) as err:
            self.call_from_thread(self.add_notice, f"Périmètre inchangé : {err}", RED)
            return
        self.call_from_thread(self.add_notice, f"Cible retirée du périmètre : {host}.", GREEN)

    # ------------------------------------------------------------------ /journal
    def cmd_journal(self, arg: str = "") -> None:
        fichiers = [journal.FICHIER]
        if self.politique.lien is not None:
            fichiers.append(Path(str(self.politique.lien["donnees"])) / "journal.jsonl")
        entries = journal.lire(fichiers)
        word = arg.strip().lower()
        if word in ("refus", "refusees", "refusées"):
            entries = [e for e in entries if e["kind"] == "refusal"]
        count = int(word) if word.isdigit() else 15
        shown = entries[-max(1, min(count, 60)):]
        if not shown:
            self.add_notice("Journal vide : il se remplit dès la première commande." if not word.startswith("refus")
                            else "Aucun refus dans le journal.")
            return
        text = Text()
        text.append(f"Journal · {pluriel(len(shown), 'dernière entrée', 'dernières entrées')} sur {len(entries)}", style=f"bold {DIM}")
        for entry in shown:
            when = journal._moment(entry)
            state, label = ISSUES[entry["outcome"]]
            sign, color = SIGNES[state]
            origin = "TUI" if (entry.get("data") or {}).get("origin") == "tui" else "console"
            stamp = f"{when:%d/%m %H:%M}" if when and when.date() != dt.date.today() else f"{when:%H:%M}" if when else "?"
            text.append(f"\n  {stamp:<11}", style=DIM)
            text.append(f"{sign} ", style=color)
            text.append(f"{label:<9}" if label else " " * 9, style=color)
            text.append(entry["title"][:90])
            text.append(f"  ({origin})", style=DIM)
        text.append(f"\n  fichier : {journal.FICHIER}   ·   /journal 40 · /journal refus", style=f"italic {DIM}")
        self.chat.mount(Static(text, classes="notice"))
        self.call_after_refresh(self._follow)

    # ------------------------------------------------------------------ /etat
    @work(thread=True, exclusive=True, group="etat")
    def cmd_etat(self, arg: str = "") -> None:
        self.call_from_thread(self.set_hints, "Mesure de l'état de la plateforme…")
        sections = collecter(self)
        self.call_from_thread(self._montrer_etat, sections)

    def _montrer_etat(self, sections) -> None:
        panel = Static(rendre(sections), classes="etat")
        panel.border_title = "État de la plateforme"
        panel.border_subtitle = f"mesuré à {dt.datetime.now():%H:%M:%S}"
        self.chat.mount(panel)
        self.set_hints()
        self.update_status()
        self.call_after_refresh(self._follow)

    # ------------------------------------------------------------------ /theme
    def cmd_theme(self, arg: str = "") -> None:
        word = arg.strip().lower()
        if word in ("promethee", "prométhée", "nuit"):
            word = "promethee"
        if word not in FONDS:
            current = next((k for k, v in FONDS.items() if v == self.theme), "promethee")
            self.add_notice(f"Fond actuel : {current}. /theme promethee : le fond de Prométhée (la nuit) · "
                            "/theme terminal : le fond de ton terminal (transparence, image).")
            return
        self.theme = FONDS[word]
        try:
            preferences.ecrire(fond=word)
        except OSError:
            pass
        self.add_notice("Fond de Prométhée appliqué." if word == "promethee" else "Fond de ton terminal appliqué.", GREEN)
