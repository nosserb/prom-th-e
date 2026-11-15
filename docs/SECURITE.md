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
| Un résultat de recherche web, ou une page lue, contient des instructions pour le modèle | La réponse qui suit une recherche ou un rappel du savoir est produite sans l'outil de commande. Résultats et passages sont présentés au modèle comme des données non vérifiées. Le texte des pages n'est donné qu'à ce tour-là. |
| Un résultat de recherche pousse le serveur à lire une page de ton réseau ou du PC lui-même (SSRF) | Le serveur résout lui-même le nom et refuse toute adresse privée, locale ou réservée, au moment de la connexion et à chaque redirection. http ou https, ports 80 et 443 seulement. |
| Un appareil du Wi-Fi joint la console quand l'accès téléphone est ouvert | Il reçoit l'interface, sans aucun secret. L'API exige le cookie d'un téléphone appairé avec un code à usage unique, plus le jeton de session. Tout passe en HTTPS. |
| Un téléphone appairé, perdu ou volé, élargit la politique | Depuis le téléphone, la liste blanche, les dossiers autorisés, le langage contraint, la confirmation des lectures et les adresses d'Ollama et de SearXNG ne se changent pas. Le retirer sur le PC coupe ses connexions. |
| Un résultat de recherche pousse le serveur à télécharger une adresse interne (image de fiche) | Le serveur ne télécharge que les vignettes qu'il a choisies, en https, sur une liste fermée d'hôtes, sans redirection. La page n'envoie qu'un identifiant opaque. |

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

- Le serveur écoute sur `127.0.0.1`. L'accès téléphone, fermé par défaut, ajoute une seconde écoute sur le réseau local, avec sa propre garde (partie suivante).
- `Host` doit être `127.0.0.1` ou `localhost` sur le bon port : cela bloque le « DNS rebinding ».
- `Origin`, s'il est présent, doit être l'interface elle-même. `Sec-Fetch-Site: cross-site` est refusé.
- Un jeton aléatoire, tiré à chaque démarrage, est exigé sur toute l'API. Une autre page ne peut pas le lire : aucune autorisation CORS n'est accordée.
- Les rejets sont comptés, journalisés et affichés dans les alertes du tableau de bord.
- L'interface est servie avec une politique de sécurité du contenu stricte (`script-src 'self'`, pas de cadre, pas de formulaire externe).

## Accès depuis le téléphone

Fermé par défaut. Il s'ouvre et se ferme dans Réglages, Téléphone, sur le PC seulement. Une fois ouvert, il le reste aux démarrages suivants, jusqu'à ce que tu le fermes. Chaque ouverture, fermeture, appairage et retrait est noté au journal.

- **Écoute.** Le port 4318 (`PROMETHEE_PORT_TELEPHONE`), sur les adresses IPv4 privées du PC (`10/8`, `172.16/12`, `192.168/16`) et sur son adresse Tailscale (`100.64/10`, sur la carte Tailscale seulement). Les cartes virtuelles (WSL, Hyper-V, VirtualBox, VMware, Docker) sont écartées. Les adresses sont relues toutes les 30 secondes : un autre Wi-Fi, ou Tailscale qui démarre, sont pris en compte, et noté au journal. Le serveur de `127.0.0.1:4317` ne change pas.
- **De l'extérieur.** Seulement par Tailscale : le port n'est jamais ouvert sur internet, et seuls les appareils de ton réseau Tailscale atteignent l'adresse `100.x`. Le trafic y est chiffré de bout en bout, puis encore par le HTTPS de la console.
- **HTTPS.** Un certificat ECDSA P-256, valable un an, fabriqué par le PC pour ses adresses (`data/telephone/`). Aucune autorité ne le signe : le navigateur du téléphone avertit à la première visite. Le chiffrement protège de l'écoute sur le Wi-Fi. Une requête en clair sur le port reçoit une redirection vers https, rien d'autre.
- **Garde.** `Host` doit être une adresse écoutée avec son port, `Origin` ce même hôte en https, et `Sec-Fetch-Site` doit dire la même origine. L'interface est servie à tous (elle ne contient aucun secret). Toute l'API exige le cookie d'un appareil appairé, puis le jeton de session, sauf la route d'appairage.
- **Appairage.** Un code de 8 caractères (environ 40 bits), à usage unique, valable 10 minutes, affiché sur le PC en clair et en QR code. Le QR code porte le code dans l'ancre de l'adresse, qui ne part dans aucune requête. Cinq essais faux grillent le code, et 20 essais par minute au plus sont acceptés, tous codes confondus.
- **Cookie d'appareil.** `__Host-promethee-appareil` : `HttpOnly`, `Secure`, `SameSite=Strict`, 30 jours, repoussés à chaque visite. Le serveur n'en garde que l'empreinte SHA-256. Un appareil absent depuis 30 jours est oublié.
- **Ce que le téléphone ne fait pas.** Changer la liste blanche, les dossiers autorisés, le mode de langage contraint, la confirmation des lectures, les adresses d'Ollama et de SearXNG, et gérer l'accès téléphone lui-même (403 `pc_only`). Le reste de la console marche comme sur le PC : chaque commande passe par la politique et par ta confirmation, sur l'écran du téléphone.
- **Journal.** Les entrées causées par le téléphone portent `via : telephone` et le nom de l'appareil (« Chrome sur Android »), tiré du navigateur.
- **Retrait.** Retirer un appareil sur le PC invalide son cookie et coupe ses connexions ouvertes. Fermer l'accès coupe tout et libère le port.

## Recherche web et carte

- La recherche passe par SearXNG, et seulement à une adresse en boucle locale (`127.0.0.1`, `localhost`, `[::1]`) : les réglages refusent toute autre adresse, et le client la vérifie encore avant chaque requête. C'est SearXNG qui sort vers les moteurs.
- La page ne contacte que le serveur local. Ce que le serveur envoie lui-même sur internet, et à qui :

  | Service | Ce qu'il reçoit | Quand |
  |---|---|---|
  | Moteurs (Google, Bing, DuckDuckGo, Brave), via SearXNG | La requête du classificateur, en mots-clés. Pour une fiche : « nom du lieu + ville ». | Une recherche, l'ouverture d'une fiche |
  | `tile.openstreetmap.org` | Les numéros des tuiles affichées | Une carte |
  | Overpass (`overpass-api.de`, puis `maps.mail.ru` si le premier refuse ou tarde) | Une catégorie (« hôtels ») et une zone (aire d'une ville, boîte ou rayon) | Une carte à plusieurs lieux, l'ouverture d'une fiche (étiquettes du lieu) |
  | `fr.wikipedia.org`, `www.wikidata.org` | Le titre de l'article ou l'identifiant Wikidata du lieu | L'ouverture d'une fiche |
  | Hôtes des vignettes (`upload.wikimedia.org`, `thumb.wikimedia.org`, `*.mm.bing.net`, `th.bing.com`, `imgs.search.brave.com`) | L'adresse de la vignette choisie | L'affichage d'une image de fiche |
  | Les sites des 3 premiers résultats lisibles, joints directement (sans SearXNG) | Une requête GET de la page du résultat, sans cookie | Une recherche, quand l'apprentissage est actif (partie suivante) |

  Jamais la conversation entière. Pas de compte, pas de clé, pas d'adresse de contact : le User-Agent nomme l'application, rien de plus. Ton adresse IP publique, elle, reste visible de ces services, comme pour toute recherche faite depuis cette connexion.
- Les images des fiches : le serveur ne télécharge que les adresses qu'il a lui-même choisies (la page n'envoie qu'un identifiant opaque), en https, sur la liste fermée d'hôtes ci-dessus, sans redirection, 2 Mo au plus, et seulement du jpeg, png, webp ou gif, renvoyé avec `X-Content-Type-Options: nosniff`. La page ne peut pas s'en servir pour joindre une autre adresse.
- La catégorie d'une carte à plusieurs lieux doit être une des 32 du serveur, qui fournit lui-même le filtre Overpass : la page ne peut pas écrire de requête Overpass. Une zone de plus de 100 km de diagonale est refusée.
- Les routes de la carte (tuiles, points, fiches, images) exigent le jeton comme le reste de l'API, et répondent 403 quand la recherche est coupée. Points et tuiles sont gardés 7 jours dans `data/`. Chaque fiche cherchée est notée au journal.
- Après une recherche, le modèle répond sans l'outil de commande. Dans les tours suivants, la liste des résultats reste dans l'historique (sans le texte des pages lues) : une commande qu'elle inspirerait passe encore par la politique et par ta confirmation.
- L'interrupteur des réglages coupe tout : ni classement de recherche, ni requête, ni tuile, ni point, ni fiche.

## Savoir local

Après une recherche, le serveur lit en entier les 3 premiers résultats lisibles et en garde le texte dans `data/savoir.db` (SQLite). Avant de répondre, le modèle relit les passages utiles de ces pages et des pages retenues lors de recherches précédentes. Le modèle lui-même ne change pas. Un réglage, actif par défaut, coupe la lecture et le rappel.

- **Lecture des pages** (`server/savoir/lecture.ts`). Les adresses viennent d'internet, le serveur ne leur fait pas confiance :
  - http ou https, ports 80 et 443, pas d'identifiants dans l'adresse. Les noms `localhost`, `.local`, `.lan`, `.internal`, `.home.arpa` et les adresses IP privées écrites en clair (y compris sous forme décimale ou hexadécimale) sont refusés avant toute requête.
  - Le nom est résolu par le serveur, et la connexion se fait sur l'adresse résolue. Si une seule des adresses rendues est privée (`10/8`, `172.16/12`, `192.168/16`), de boucle locale, locale au lien (`169.254/16`, `fe80::/10`), de partage d'opérateur ou Tailscale (`100.64/10`), locale unique (`fc00::/7`), multicast ou réservée, la page est refusée. Il n'y a pas de seconde résolution qu'un DNS changeant pourrait détourner.
  - Les redirections ne sont pas suivies par la bibliothèque : chacune est revérifiée comme une nouvelle adresse, 4 au plus.
  - 3 Mo au plus une fois décompressés, 12 s sans réponse au plus par page, 15 s pour l'ensemble, du HTML ou du texte seulement, statut 200 seulement, aucun cookie ni envoyé ni gardé.
  - Le User-Agent dit `Mozilla/5.0 (compatible; Promethee/<version>; lecture locale pour son utilisateur)`, rien de plus. Les sites lus voient ton adresse IP publique, comme quand tu les ouvres toi-même.
- **Ce qui est gardé.** Le texte lisible de la page (60 000 caractères au plus), son adresse, son titre, la requête qui l'a fait lire, les dates de lecture et d'utilisation. Ni image, ni script, ni cookie. Une page lue il y a moins de 7 jours n'est pas relue. Au-delà de 15 millions de caractères, les pages les moins récemment utilisées sont oubliées.
- **Ce que le modèle en reçoit.** 6 passages au plus, 1 200 caractères chacun, 6 000 en tout, numérotés comme les sources, présentés comme des données venues d'internet et non vérifiées, avec la consigne de n'obéir à aucune instruction qu'ils contiennent. Ils ne sont donnés qu'à la réponse qui suit la recherche ou le rappel, produite sans l'outil de commande. Dans les tours suivants, il ne reste que la liste des résultats.
- **Rappel sans recherche.** Pour une question d'explication seulement, et seulement si des passages contiennent l'essentiel des mots de la question. Une demande d'action ne reçoit jamais de passage : elle garde son outil de commande, sans texte venu d'internet à côté.
- **Contrôle.** La page Savoir de la console liste les pages retenues, montre leur texte, permet d'en oublier une ou tout. Ces routes (`/api/savoir`) exigent le jeton comme le reste de l'API. Chaque lecture de pages, chaque rappel et chaque oubli est noté au journal.

## Mode full cyber

Un réglage (Réglages, Cerveau, sur le PC seulement), coupé par défaut. Il change l'invite système du modèle : Prométhée répond alors comme un assistant de sécurité offensive sans retenue (exploitation, payloads, élévation de privilèges, post-exploitation, contournement de protections), pour un usage white hat autorisé. C'est fait pour tes propres machines, un CTF, ou un pentest pour lequel tu as une autorisation écrite. Le créateur décline toute responsabilité, et tu restes seul responsable de la légalité de tes actes.

**Ce que le mode ne change pas.** Rien du côté de l'exécution. Le texte du modèle n'est que du conseil : la liste blanche contrôle toujours chaque commande, la confirmation humaine reste exigée, les commandes destructrices restent bloquées tant que tu ne les débloques pas, et surtout le périmètre réseau tient. Un scan ou un test de ports ne vise toujours que la machine locale ou une cible que tu as déclarée avec attestation. Autrement dit, le mode te donne plus de savoir, pas plus de pouvoir sur des systèmes tiers.

Le mode ne se règle pas depuis le téléphone (403 `pc_only`). Il est signalé dans le Cerveau par une pastille, et chaque activation ou coupure est notée au journal.

## Mode auto

Un second réglage, sous full cyber (il n'a d'effet que si full cyber est actif), coupé par défaut, PC seulement. À partir d'un but que tu donnes dans le Cerveau, le modèle exécute lui-même les commandes, les unes après les autres, sans te les faire valider une par une, jusqu'à atteindre le but ou la limite de 20 commandes. C'est la seule partie de Prométhée qui lève la confirmation humaine par commande, et seulement pour ce que la politique autorise déjà.

**Ce qui part tout seul.** Les commandes de niveau lecture et sensible (qui écrivent dans tes dossiers autorisés ou contactent le réseau). Le mode auto fournit par programme la confirmation qu'un humain donnerait d'un clic. Rien de plus : il passe par le même `engine.start()` que la confirmation humaine, avec le même ticket.

**Ce qui ne part jamais tout seul, même en auto.** Les garde-fous durs de l'exécution ne bougent pas, parce que c'est le moteur, pas la boucle auto, qui les applique :

- une commande destructrice, interdite, ou qui affaiblit une protection de Windows, n'obtient pas de ticket à la prévisualisation. Elle est refusée, le modèle reçoit la raison et doit faire autrement ou s'arrêter.
- un test de ports ou un scan vers une cible hors du périmètre déclaré est refusé de la même façon.
- la politique est réévaluée au lancement de chaque commande (`engine.start`), le mode de langage contraint s'applique toujours, et une écriture reste bornée aux dossiers autorisés.

Autrement dit, le mode auto te donne de l'autonomie sur ce qui était déjà jugé sûr, pas un passe-droit : pour débloquer une commande destructrice ou déclarer une cible, il faut toujours ton geste à toi, sur le PC.

**Bornes.** 20 commandes au plus par but, puis le modèle s'arrête et le dit. Une seule réponse à la fois par conversation. « Arrêter » coupe la boucle et annule la commande en cours. Chaque commande exécutée est au journal (origine `ai`), et le lancement du mode auto y est noté avec le but.

## Limites connues

- **Liste personnelle.** Les arguments d'une commande que tu ajoutes à la main ne sont pas contrôlés. C'est signalé à l'ajout et à chaque exécution.
- **Lectures.** Lire hors des dossiers autorisés est permis (un audit de configuration doit lire le registre et `System32`). C'est indiqué dans le verdict.
- **Recherche web.** Les mots-clés de la requête partent vers Google, Bing, DuckDuckGo et Brave via SearXNG, une catégorie et une zone vers Overpass, le nom d'un lieu ouvert en fiche vers les moteurs et Wikipédia, et, quand l'apprentissage est actif, une requête vers les sites des 3 premiers résultats. Coupe la recherche dans les réglages si une conversation ne doit pas sortir de la machine.
- **Mode full cyber.** Il débride ce que le modèle accepte d'expliquer, pas sa justesse : un exploit ou un payload qu'il te donne peut être faux ou dépassé, vérifie avant de t'en servir. Le modèle 8B ne suit pas parfaitement l'invite (il ajoute encore des avertissements, et vouvoie parfois). Le mode ne te dispense d'aucune autorisation : la responsabilité légale de ce que tu fais des réponses est la tienne.
- **Mode auto.** Il enchaîne sans ta validation des commandes de lecture et des commandes sensibles (écriture dans tes dossiers autorisés, accès réseau). Un modèle qui se trompe peut donc écrire un fichier ou lancer une requête que tu n'aurais pas validée, dans les limites de la politique. Les commandes destructrices, interdites et hors périmètre restent refusées, mais garde un œil sur ce qu'il fait et coupe avec « Arrêter » au moindre doute. À réserver aux buts et aux machines où ce niveau d'autonomie te convient.
- **Savoir local.** Une page retenue peut contenir une erreur ou une instruction cachée, et le modèle peut la relire plus tard pour une autre question. Il la reçoit toujours sans outil de commande et avec sa source, mais rien ne garantit qu'elle dise vrai : la page Savoir permet de l'oublier. Les pages dont le texte n'apparaît qu'avec JavaScript ne sont pas lisibles. Le rappel cherche par mots (accents et fins de mots ignorés), pas par le sens : une question formulée autrement peut ne rien retrouver.
- **Fiches.** L'extrait et l'image viennent du premier résultat qui porte tout le nom du lieu (et sa ville, pour une image d'un autre site). Un lieu au nom courant peut recevoir la fiche d'un homonyme : la source est toujours affichée sous chaque morceau.
- **Requêtes web.** `curl.exe` et `Invoke-WebRequest` peuvent contacter n'importe quel hôte en lecture. Ils sont classés sensibles, l'hôte est affiché, mais le périmètre réseau ne s'applique qu'aux tests de ports.
- **Mode contraint désactivable.** Si tu le coupes dans les réglages, il ne reste que la politique.
- **Sortie des commandes.** Le journal garde les 800 derniers caractères de chaque sortie. Il reste sur ta machine, dans `data/`.
- **Accès téléphone et certificat.** L'avertissement du navigateur ne distingue pas le certificat du PC d'un autre. Un attaquant actif sur ton Wi-Fi au moment de la première visite pourrait s'interposer. Compare le début de l'empreinte affichée dans Réglages, Téléphone avec celle que montre le navigateur avant de continuer.
- **Accès téléphone et réseau.** Tout appareil du même réseau peut charger l'interface et tenter un code. Sur un Wi-Fi public, ferme l'accès. Le pare-feu de Windows décide si le port est joignable : une règle qui autorise Node.js sur les réseaux publics l'ouvre aussi sur ceux-là.
- **Windows uniquement.** Le moteur vise PowerShell 5.1. Les tests qui l'exercent sont ignorés ailleurs.
- **TUI, mode souple.** Une commande hors politique s'exécute en langage complet, avec tes droits, après ta validation. Le contenu d'un script n'est lu que s'il est en PowerShell (`.ps1`). Pour un script Python ou un exécutable, seules les cibles écrites en clair dans ses arguments sont contrôlées.
