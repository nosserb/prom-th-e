# Sécurité de la console

La console exécute des commandes sur la machine. Ce document décrit ce qui l'en empêche de le faire à tort, et ce qu'elle ne protège pas.

## Ce contre quoi elle protège

| Menace | Réponse |
|---|---|
| Le modèle propose une commande dangereuse ou inventée | Il ne peut que proposer. La politique refuse ce qui n'est pas dans la liste blanche, et l'humain confirme le reste. |
| Une commande autorisée en cache une autre | L'arbre syntaxique complet est contrôlé, pas seulement le premier mot. |
| Une page web ouverte dans le navigateur appelle le serveur local | Garde de l'API : hôte, origine, jeton. |
| Une écriture ou un test réseau sort du cadre | Périmètre de dossiers et périmètre de cibles, vérifiés par le serveur. |
| Une action passe inaperçue | Journal en ajout seul, y compris pour les refus. |
| Un résultat de recherche web contient des instructions pour le modèle | La réponse qui suit une recherche est produite sans l'outil de commande. Les résultats sont présentés au modèle comme des données non vérifiées. |

Elle ne protège pas contre un programme malveillant déjà lancé avec tes droits : il n'a pas besoin de Prométhée.

## Le chemin d'une commande

Il n'y en a qu'un, que la commande vienne du terminal, du modèle ou d'un module d'audit.

1. **Prévisualisation** (`POST /api/engine/preview`). Le texte est transmis en base64 à un processus PowerShell qui ne fait que deux choses : construire l'arbre syntaxique (`Parser::ParseInput`) et demander à `Get-Command` ce que chaque nom désigne. Rien n'est exécuté.
2. **Politique** (`server/engine/policy.ts`). Fonction pure qui rend un verdict : lecture, sensible ou refusée, avec les raisons.
3. **Ticket.** Si la commande n'est pas refusée, le serveur délivre un ticket à usage unique, valable 5 minutes, lié au texte exact analysé.
4. **Confirmation** (`POST /api/engine/run`). Le serveur exige le ticket et `confirm: true`. Une commande sensible exige en plus `acknowledge: true` (la case cochée). La politique est réévaluée à ce moment, au cas où les réglages auraient changé.
5. **Exécution.** PowerShell reçoit le script par l'entrée standard, encodé en base64 : pas de fichier temporaire, pas de contournement de la politique d'exécution, aucune citation à échapper.
6. **Journal.** Commande, verdict, origine, type de confirmation, code de sortie, durée.

Le modèle n'a accès qu'à l'étape 1. L'étape 4 n'est déclenchée que par un clic.

## Ce que la politique contrôle

**Refus par défaut à tous les niveaux.**

- **Constructions.** Seuls les nœuds syntaxiques d'une liste sont admis. Sont refusés entre autres : définitions de fonction, `param()`, classes, `trap`, `using`, DSC.
- **Commandes.** Chaque commande de l'arbre, y compris dans les blocs `{ }` et les sous-expressions, doit être dans la liste blanche. Les alias sont résolus par PowerShell (`rm` est jugé comme `Remove-Item`).
- **Quatre niveaux.** Lecture, sensible (écrit, contacte le réseau, agit sur le système), destructive (refusée tant que tu ne la débloques pas dans les réglages), interdite (jamais).
- **Jamais exécutable, même débloqué ou ajouté à la main :** `Invoke-Expression`, `Invoke-Command`, `Add-Type`, `New-Object`, `Import-Module`, `Set-Alias`, `Set-ExecutionPolicy`, `Set-MpPreference`, `Format-Volume`, et les interpréteurs (`powershell`, `cmd`, `wscript`, `mshta`, `rundll32`, `certutil`, `wsl`…). `Start-Process` débloqué ne peut pas les lancer non plus.
- **Commandes dynamiques.** `& $variable`, script lancé par chemin, point-source : refusés, parce que la commande réelle n'est pas visible.
- **.NET.** Appels de méthode limités à une liste (chaînes, dates). Types limités aux types de base. `[IO.File]::Delete()` et `$_.Kill()` sont refusés.
- **Détournements.** Affectation à `$env:` (PATH), variables de lecteur (`$alias:`, `$function:`, `${C:\fichier}`), `$PSDefaultParameterValues`, affectation de propriété (`(Get-Item x).IsReadOnly = $true`), arguments éclatés (`@params`), `ForEach-Object NomDeMéthode`.
- **Chemins écrits.** Doivent être des constantes, résolues puis comparées aux dossiers autorisés. Les jonctions sont suivies. Le dossier de Windows, les chemins réseau et les lecteurs PowerShell (`HKLM:`, `Function:`) sont refusés en écriture.
- **Chemins réseau (`\\serveur\partage`).** Refusés partout : ils enverraient tes identifiants Windows au serveur visé.
- **Outils système.** `whoami`, `ipconfig`, `netstat`… doivent se trouver dans `System32`, et le PATH de l'exécution place les dossiers de Windows en tête.
- **Arguments.** `ipconfig` et `route` en lecture seulement. `winget` : chercher et lister sont des lectures, installer ou désinstaller demande un déblocage. `ping` sans envoi continu ni paquets surdimensionnés. `curl.exe` en GET, HEAD ou OPTIONS vers http(s). `nmap` : options de découverte, une cible à la fois, ni leurres, ni usurpation, ni cibles aléatoires, ni scripts offensifs ou de déni de service.

Chaque règle a un cas dans `tests/server/cases.ts`, enregistré avec le vrai parseur.

## Deuxième barrière : le mode de langage contraint

Par défaut, la commande s'exécute en `ConstrainedLanguage`. PowerShell bloque alors lui-même les appels .NET arbitraires, même si la politique était contournée. Un test le vérifie avec le vrai PowerShell (`moteur.windows.test.ts`). Les modules de fonctions (NetTCPIP, NetSecurity…) sont chargés juste avant le passage en mode contraint, sinon ils ne se chargeraient pas.

## Périmètre réseau

Les audits réseau et les tests de ports (`nmap`, `Test-NetConnection -Port`) n'acceptent que :

- la machine locale ;
- les cibles déclarées dans Audits › Périmètre, ou dans la TUI avec `/perimetre ajouter`, avec attestation que la cible t'appartient ou que tu as une autorisation écrite.

La vérification est faite par le serveur avant le premier paquet. Chaque déclaration et chaque refus sont écrits au journal. Les redirections HTTP qui sortent du périmètre ne sont pas suivies.

## La TUI `prmt`

La TUI applique la même politique, sans la réimplémenter. Elle lance le pont (`server/cli/pont.ts`) et lui envoie chaque commande avant de te la montrer. Le pont fait les étapes 1 et 2 du chemin ci-dessus, analyse et verdict, et rien d'autre : il n'exécute jamais.

| | Console | TUI |
|---|---|---|
| Analyse et liste blanche | `policy.ts` | `policy.ts`, par le pont |
| Commande refusée | refusée | refusée, non proposée, raison rendue au modèle |
| Confirmation | ticket à usage unique, clic | demande de validation au clavier |
| Exécution | mode de langage contraint | mode de langage contraint pour les commandes de la liste blanche, langage complet pour ce que tu valides « hors politique » |
| Journal | `data/journal.jsonl` | `Documents\Promethee\journal.jsonl`, lu par la console |

La TUI a un second mode, **souple**, choisi avec `/politique souple`. Ce que l'analyse ne sait pas vérifier (script, compilateur, programme lancé par son chemin) t'est alors montré comme « hors politique », en rouge, et tu le valides. Certains refus sont des **planchers** et tiennent dans les deux modes (`floor` dans `policy.ts`, décision dans `relax.ts`) :

- commande destructrice non débloquée, y compris `winget install`
- test de ports ou scan vers une cible hors périmètre, ou vers une cible calculée
- commande qui affaiblit une protection de Windows ou efface un disque
- chemin réseau
- erreur de syntaxe

En mode souple, le pont regarde aussi ce que l'analyse d'une ligne ne montre pas. Un script `.ps1` lancé par son chemin est lu et analysé : s'il contient un plancher, il est refusé. Une adresse IP ou un hôte d'URL écrit en clair dans les arguments d'une commande hors liste (`python scan.py 10.0.0.5`) doit être dans le périmètre, sinon la commande est refusée.

Si le pont ne répond pas, la TUI n'invente pas de verdict : elle retombe sur la validation manuelle de chaque commande et l'affiche dans sa barre d'état.

## Garde de l'API

- Le serveur écoute sur `127.0.0.1` uniquement.
- `Host` doit être `127.0.0.1` ou `localhost` sur le bon port : cela bloque le « DNS rebinding ».
- `Origin`, s'il est présent, doit être l'interface elle-même. `Sec-Fetch-Site: cross-site` est refusé.
- Un jeton aléatoire, tiré à chaque démarrage, est exigé sur toute l'API. Une autre page ne peut pas le lire : aucune autorisation CORS n'est accordée.
- Les rejets sont comptés, journalisés et affichés dans les alertes du tableau de bord.
- L'interface est servie avec une politique de sécurité du contenu stricte (`script-src 'self'`, pas de cadre, pas de formulaire externe).

## Recherche web et carte

- Le serveur ne joint que SearXNG, et seulement à une adresse en boucle locale (`127.0.0.1`, `localhost`, `[::1]`) : les réglages refusent toute autre adresse, et le client la vérifie encore avant chaque requête.
- C'est SearXNG qui sort sur internet. Les moteurs reçoivent la requête choisie par le classificateur, en mots-clés, jamais la conversation entière. Pas de compte, pas de clé, pas d'adresse de contact. Ton adresse IP publique, elle, reste visible des moteurs, comme pour toute recherche faite depuis cette connexion.
- Les tuiles de carte viennent de `tile.openstreetmap.org`, par le serveur local, avec un User-Agent qui nomme l'application, deux connexions au plus et un cache de 7 jours. La route des tuiles exige le jeton comme le reste de l'API, et répond 403 quand la recherche est coupée.
- Après une recherche, le modèle répond sans l'outil de commande. Dans les tours suivants, les résultats restent dans l'historique : une commande qu'ils inspireraient passe encore par la politique et par ta confirmation.
- L'interrupteur des réglages coupe tout : ni classement de recherche, ni requête, ni tuile.

## Limites connues

- **Liste personnelle.** Les arguments d'une commande que tu ajoutes à la main ne sont pas contrôlés. C'est signalé à l'ajout et à chaque exécution.
- **Lectures.** Lire hors des dossiers autorisés est permis (un audit de configuration doit lire le registre et `System32`). C'est indiqué dans le verdict.
- **Recherche web.** Les mots-clés de la requête partent vers Google, Bing, DuckDuckGo et Brave via SearXNG. Coupe la recherche dans les réglages si une conversation ne doit pas sortir de la machine.
- **Requêtes web.** `curl.exe` et `Invoke-WebRequest` peuvent contacter n'importe quel hôte en lecture. Ils sont classés sensibles, l'hôte est affiché, mais le périmètre réseau ne s'applique qu'aux tests de ports.
- **Mode contraint désactivable.** Si tu le coupes dans les réglages, il ne reste que la politique.
- **Sortie des commandes.** Le journal garde les 800 derniers caractères de chaque sortie. Il reste sur ta machine, dans `data/`.
- **Windows uniquement.** Le moteur vise PowerShell 5.1. Les tests qui l'exercent sont ignorés ailleurs.
- **TUI, mode souple.** Une commande hors politique s'exécute en langage complet, avec tes droits, après ta validation. Le contenu d'un script n'est lu que s'il est en PowerShell (`.ps1`). Pour un script Python ou un exécutable, seules les cibles écrites en clair dans ses arguments sont contrôlées.
