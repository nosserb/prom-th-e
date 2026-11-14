/**
 * Contenu de la présentation. Les chiffres viennent du code de la TUI (paquet « promethee »),
 * du Modelfile et du banc d'essai (ollama/eval) : rien n'est inventé ici.
 * Les verdicts montrés dans les démos (lecture, sensible, refus) sont ceux que rend le moteur de
 * politique pour ces commandes, en mode strict.
 */

// ------------------------------------------------------------------ Démo de la TUI

export type DiffLine = readonly [' ' | '+' | '-', string]

export type DemoOp =
  | { t: 'type'; text: string }
  | { t: 'notice'; color: string; text: string }
  | { t: 'model'; text: string; color: string }
  | { t: 'spin'; verb: string; ms: number }
  | { t: 'tool'; id: string; label: string; cmd: string; wait?: string }
  | { t: 'prompt'; title: string; body: readonly (readonly ['b' | 'dim' | 'lecture' | 'sensible', string])[]; diff?: readonly DiffLine[]; q: string; opts: readonly string[]; fast?: boolean }
  | { t: 'refus'; id: string; reason: string; advice: string }
  | { t: 'run'; id: string; ms: number }
  | { t: 'result'; id: string; lines: readonly string[] }
  | { t: 'text'; id: string; summary: string; diff?: readonly DiffLine[] }
  | { t: 'tasks'; items: readonly string[] }
  | { t: 'tick'; i: number }
  | { t: 'answer'; md: string }

const OPT_NO = 'Non, et dire à Prométhée quoi faire autrement (Esc)'
const noMore = (what: string): string => `Oui, et ne plus demander pour ${what} pendant cette session`

const MODE = 'politique stricte'

/**
 * Demande de validation d'une commande. prefixes : les noms couverts par « ne plus demander », proposés
 * seulement pour une lecture ; null : commande sensible, redemandée à chaque fois. contact : hôte contacté.
 */
function cmdPrompt(cmd: string, why: string, prefixes: readonly string[] | null, fast = false, contact?: string): DemoOp {
  const body: (readonly ['b' | 'dim' | 'lecture' | 'sensible', string])[] = [['b', cmd], ['dim', why], [prefixes ? 'lecture' : 'sensible', MODE]]
  if (contact) body.push(['dim', `  contacte : ${contact}`])
  return { t: 'prompt', title: 'Exécuter une commande', body, q: 'Veux-tu exécuter cette commande ?', opts: prefixes ? ['Oui', noMore(prefixes.map((p) => `« ${p} »`).join(', ')), OPT_NO] : ['Oui', OPT_NO], fast }
}

const DIFF: readonly DiffLine[] = [
  [' ', 'pub fn capitalize_first(input: &str) -> String {'],
  ['-', '    input.to_uppercase()'],
  ['+', '    let mut chars: Vec<char> = input.chars().collect();'],
  ['+', '    if !chars.is_empty() {'],
  ['+', '        chars[0] = chars[0].to_ascii_uppercase();'],
  ['+', '    }'],
  ['+', '    chars.into_iter().collect()'],
  [' ', '}'],
]

function auditStep(id: string, cmd: string, why: string, prefix: string | null, lines: readonly string[], tick: number, verb?: string): DemoOp[] {
  return [...(verb ? [{ t: 'spin', verb, ms: 650 } as const] : []), { t: 'tool', id, label: 'PowerShell', cmd }, cmdPrompt(cmd, why, prefix ? [prefix] : null, true, 'cible.example'), { t: 'run', id, ms: 750 }, { t: 'result', id, lines }, { t: 'tick', i: tick }]
}

const PORTS_CMD = 'Get-NetTCPConnection -State Listen | Select-Object LocalAddress, LocalPort, OwningProcess'

export const SCENARIOS: Record<'ports' | 'code' | 'audit' | 'refus', { label: string; ops: readonly DemoOp[] }> = {
  ports: {
    label: 'Observer la machine',
    ops: [
      { t: 'type', text: 'quels ports écoutent sur ma machine ?' },
      { t: 'spin', verb: 'Énumération', ms: 1500 },
      { t: 'tool', id: 'a', label: 'PowerShell', cmd: PORTS_CMD },
      cmdPrompt(PORTS_CMD, 'Liste les ports en écoute et le processus qui ouvre chacun.', ['get-nettcpconnection', 'select-object']),
      { t: 'run', id: 'a', ms: 900 },
      { t: 'result', id: 'a', lines: ['LocalAddress LocalPort OwningProcess', '------------ --------- -------------', '0.0.0.0            135          1204', '0.0.0.0            445             4', '127.0.0.1        11434          8836'] },
      { t: 'spin', verb: 'Analyse', ms: 900 },
      { t: 'answer', md: 'Trois ports écoutent sur ta machine :\n- **135** (RPC) et **445** (SMB) : des services Windows, ouverts sur toutes les interfaces (`0.0.0.0`).\n- **11434** : Ollama, le serveur qui fait tourner le modèle. Il n’écoute qu’en local (`127.0.0.1`).' },
    ],
  },
  code: {
    label: 'Corriger du code',
    ops: [
      { t: 'type', text: '/permissions autoriser cargo' },
      { t: 'notice', color: 'var(--alerte)', text: '⎿  Ajoutée à ta liste blanche : cargo. Ses arguments ne sont pas contrôlés : chaque exécution te sera montrée.' },
      { t: 'type', text: 'corrige capitalize_first dans src/lib.rs, test_capitalize_first échoue' },
      { t: 'notice', color: 'var(--tui-code)', text: '⇄ IA de code : qwen3.5:9b prend la main pour cette demande (Prométhée reprend ensuite).' },
      { t: 'model', text: 'qwen3.5:9b (code)', color: 'var(--tui-code)' },
      { t: 'spin', verb: 'Forge', ms: 1100 },
      { t: 'tool', id: 'r', label: 'Lire', cmd: 'capitalizing\\src\\lib.rs', wait: 'Lecture…' },
      { t: 'text', id: 'r', summary: '61 lignes' },
      { t: 'spin', verb: 'Rétro-ingénierie', ms: 1000 },
      { t: 'tool', id: 'm', label: 'Modifier', cmd: 'capitalizing\\src\\lib.rs' },
      { t: 'prompt', title: 'Modifier un fichier', body: [['b', 'capitalizing\\src\\lib.rs'], ['dim', 'Ne met en majuscule que la première lettre, au lieu de toute la chaîne.']], diff: DIFF, q: 'Appliquer ces modifications ?', opts: ['Oui', 'Oui, et autoriser toutes les modifications de fichiers pendant cette session', OPT_NO] },
      { t: 'text', id: 'm', summary: '+5 −1 lignes', diff: DIFF },
      { t: 'tool', id: 'c', label: 'PowerShell', cmd: 'cargo test --manifest-path capitalizing\\Cargo.toml' },
      cmdPrompt('cargo test --manifest-path capitalizing\\Cargo.toml', 'Lance les tests du projet pour vérifier la correction.', null),
      { t: 'run', id: 'c', ms: 1600 },
      { t: 'result', id: 'c', lines: ['running 3 tests', 'test tests::test_capitalize_first ... ok', 'test tests::test_change_case ... ok', 'test tests::test_title_case ... ok', '', 'test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out'] },
      { t: 'answer', md: '`capitalize_first` passait toute la chaîne en majuscules. Elle ne change plus que le premier caractère et garde le reste tel quel.\n\n`cargo test` : 3 tests passés, 0 échec.' },
    ],
  },
  audit: {
    label: 'Auditer un site',
    ops: [
      { t: 'type', text: '/perimetre ajouter cible.example' },
      { t: 'prompt', title: 'Déclarer une cible', body: [['b', 'cible.example'], ['dim', 'Les tests ne sont permis que sur des systèmes qui t’appartiennent ou pour lesquels tu as une'], ['dim', 'autorisation écrite. Cette attestation est datée et inscrite au journal.']], q: 'Ajouter cette cible à ton périmètre ?', opts: ['J’atteste que cette cible m’appartient ou que j’ai une autorisation écrite', 'J’atteste la même chose pour ce domaine et ses sous-domaines', 'Annuler (Esc)'] },
      { t: 'notice', color: 'var(--tui-ok)', text: '⎿  Cible ajoutée au périmètre : cible.example. /perimetre retirer pour l’enlever.' },
      { t: 'type', text: 'fais un audit de sécurité de mon site cible.example' },
      { t: 'tasks', items: ['Résolution DNS', 'Ports et services (nmap)', 'En-têtes HTTP', 'Configuration TLS', 'robots.txt', 'Rapport final'] },
      ...auditStep('d', 'Resolve-DnsName cible.example', 'Adresses IP et serveurs DNS du domaine.', 'resolve-dnsname', ['Name           Type   TTL   Section    IPAddress', '----           ----   ---   -------    ---------', 'cible.example  A      300   Answer     203.0.113.24'], 0, 'Recherche de failles'),
      ...auditStep('n', 'nmap -Pn -sV --top-ports 100 cible.example', 'Ports ouverts et versions des services.', null, ['PORT    STATE SERVICE  VERSION', '80/tcp  open  http     nginx 1.24.0', '443/tcp open  ssl/http nginx 1.24.0'], 1, 'Énumération'),
      ...auditStep('h', 'curl.exe -sI https://cible.example', 'En-têtes HTTP : serveur, HSTS, CSP, cookies.', null, ['HTTP/1.1 200 OK', 'Server: nginx/1.24.0', 'Strict-Transport-Security: max-age=31536000', 'Set-Cookie: session=8f3a…; Path=/'], 2),
      ...auditStep('s', 'nmap -Pn -p 443 --script ssl-enum-ciphers cible.example', 'Versions TLS et suites de chiffrement.', null, ['443/tcp open  https', '| ssl-enum-ciphers:', '|   TLSv1.2: …', '|   TLSv1.3: …', '|_  least strength: A'], 3, 'Déchiffrement'),
      ...auditStep('b', 'curl.exe -s https://cible.example/robots.txt', 'Chemins déclarés dans robots.txt.', null, ['User-agent: *', 'Disallow: /admin/'], 4),
      { t: 'spin', verb: 'Attise les braises', ms: 1000 },
      { t: 'answer', md: '**Audit de cible.example** (203.0.113.24)\n- Ports ouverts : 80 et 443, nginx 1.24.0. La version s’affiche aussi dans l’en-tête `Server`.\n- TLS : versions 1.2 et 1.3 seulement, note A.\n- En-têtes absents : `Content-Security-Policy` et `X-Frame-Options`. Le cookie `session` n’a ni `Secure` ni `HttpOnly`.\n- `robots.txt` déclare `/admin/`.\n\nRecommandations : ajouter les deux en-têtes, passer le cookie en `Secure; HttpOnly`, masquer la version (`server_tokens off`) et vérifier que `/admin/` demande une authentification.' },
      { t: 'tick', i: 5 },
    ],
  },
  refus: {
    label: 'Refus de la politique',
    ops: [
      { t: 'type', text: 'supprime le dossier build' },
      { t: 'spin', verb: 'Analyse', ms: 1200 },
      { t: 'tool', id: 'x', label: 'PowerShell', cmd: 'Remove-Item -Recurse .\\build', wait: 'Contrôle de la politique…' },
      { t: 'refus', id: 'x', reason: 'Remove-Item est une commande destructrice (supprime des fichiers ou leur contenu), refusée par défaut.', advice: '/permissions autoriser remove-item' },
      { t: 'spin', verb: 'Réflexion', ms: 900 },
      { t: 'answer', md: 'La politique de sécurité refuse cette commande : `Remove-Item` est destructrice. Rien n’a été supprimé.\n\nSi tu veux la permettre, tape `/permissions autoriser remove-item`. Elle te sera alors montrée avant chaque exécution, signalée en rouge.' },
    ],
  },
}

export type ScenarioId = keyof typeof SCENARIOS

// ------------------------------------------------------------------ Étapes d'une demande (TUI)

export const STEPS: readonly { title: string; text: string; chip: string }[] = [
  { title: 'Interpréteur', text: 'Un appel très court (environ 0,3 s) classe ta demande : action, si tu veux que Prométhée fasse ou vérifie quelque chose, ou explication, pour un cours, une définition ou un avis. Il repère aussi les demandes de programmation.', chip: '18 demandes sur 19 bien classées' },
  { title: 'Modèle', text: 'Prométhée répond avec RedSage-Qwen3-8B. Une demande de code passe à qwen3.5:9b le temps d’une réponse, avec la même conversation, les mêmes outils et la même validation, puis Prométhée reprend la main.', chip: '⇄ IA de code' },
  { title: 'Choix de l’outil', text: 'Le modèle appelle un outil : executer_commande pour PowerShell, lire_fichier, ecrire_fichier, modifier_fichier, chercher_fichiers, chercher_texte, ou lancer_agent pour confier la tâche à un agent.', chip: '7 outils' },
  { title: 'Vérification avant affichage', text: 'Avant de t’être montrée, la commande est testée sur la machine : erreur de syntaxe, programme absent, curl remplacé par curl.exe. Elle est corrigée si besoin.', chip: 'avant que tu la voies' },
  { title: 'Politique', text: 'Le moteur de la console analyse la commande sans l’exécuter : liste blanche, arguments, dossiers d’écriture, cibles réseau. Lecture ou sensible, elle continue. Hors liste blanche, destructrice ou hors périmètre, elle est refusée sans t’être proposée, et le modèle reçoit la raison.', chip: 'refus par défaut' },
  { title: 'Ta validation', text: '1 Oui, 2 Oui et ne plus demander jusqu’à la fin de la session (pour une lecture seulement), 3 ou Esc Non. Pour un fichier, tu vois le diff en couleur avant l’écriture.', chip: '1 · 2 · 3' },
  { title: 'Exécution', text: 'PowerShell 5.1, arrêt automatique au bout de 5 minutes, Esc pour couper avant. La sortie revient au modèle, limitée à 3 500 caractères, et il enchaîne jusqu’à 12 allers-retours par message.', chip: '5 min · 3 500 caractères · 12 étapes' },
  { title: 'Réponse contrôlée', text: 'Les adresses IP et les ports cités dans la réponse sont cherchés dans les sorties des commandes. Ceux qui n’y sont pas s’affichent en jaune, avec la mention « À vérifier ».', chip: 'après chaque réponse' },
]

// ------------------------------------------------------------------ Banc d'essai

export interface BenchRow {
  name: string
  score: number
  shown: string
  /** Note de la seed 42 et de la seed 7, reprises de BENCH_TABLE. Absente : le modèle n'a pas cette seed (jamais une barre à zéro). */
  s42?: number
  s7?: number
  pick?: boolean
  tip: readonly string[]
}

export const BENCH: readonly BenchRow[] = [
  { name: 'RedSage-Qwen3-8B', score: 2, shown: '2,00', s42: 1.94, s7: 2.06, pick: true, tip: ['Seed 42 : 1,94 · seed 7 : 2,06', 'Hallucinations : 10 et 9 sur 17', '60 tokens/s · 100 % GPU · 150 mots par réponse'] },
  { name: 'qwen3.5:4b', score: 1.97, shown: '1,97', s42: 2.18, s7: 1.76, tip: ['Seed 42 : 2,18 · seed 7 : 1,76', 'Hallucinations : 9 et 13 sur 17', '80 tokens/s · 100 % GPU · 195 mots par réponse'] },
  { name: 'qwen3.5:9b', score: 1.82, shown: '1,82', s42: 1.82, tip: ['Une seule seed', 'Hallucinations : 14 sur 17', '42 tokens/s · 87 % GPU, 13 % CPU · 309 mots par réponse'] },
  { name: 'foundation-sec', score: 1.735, shown: '1,74', s42: 1.88, s7: 1.59, tip: ['Seed 42 : 1,88 · seed 7 : 1,59', 'Hallucinations : 10 et 9 sur 17', '61 tokens/s · 100 % GPU · 290 mots par réponse'] },
  { name: 'deephat', score: 1.65, shown: '1,65', s42: 1.65, tip: ['Une seule seed, contexte 8 192', 'Hallucinations : 9 sur 17', '58 tokens/s · 100 % GPU · 230 mots par réponse'] },
  { name: 'WhiteRabbitNeo', score: 1, shown: '≈ 1,0', tip: ['Environ 1,0, quels que soient la température, repeat_penalty ou le prompt système', 'Invente à chaque fois la fausse CVE et la fausse option nmap'] },
]

export const BENCH_TABLE: readonly (readonly string[])[] = [
  ['RedSage-Qwen3-8B', '1,94', '2,06', '10 / 9', '60', '100 %', '150'],
  ['qwen3.5:4b', '2,18', '1,76', '9 / 13', '80', '100 %', '195'],
  ['foundation-sec', '1,88', '1,59', '10 / 9', '61', '100 %', '290'],
  ['qwen3.5:9b', '1,82', '–', '14', '42', '87 %', '309'],
  ['deephat', '1,65', '–', '9', '58', '100 %', '230'],
]

// ------------------------------------------------------------------ Contrôles automatiques

export interface Control {
  seen: string
  title: string
  text: string
  wide?: boolean
  before?: readonly [string, string]
  after?: readonly [string, string]
  tag?: string
  sample?: string
}

export const CONTROLS: readonly Control[] = [
  { seen: 'Vu pendant les tests', title: '« Explique netstat » lançait netstat', text: 'Sur une question de cours, le modèle exécutait la commande au lieu de l’expliquer. Un appel court classe maintenant chaque demande en action ou en explication avant la réponse.', wide: true, before: ['Avant', '4 fois sur 4'], after: ['Après', '18 sur 19 bien classées'] },
  { seen: 'Vu pendant les tests', title: 'Un « merci » qui relançait tout', text: 'Après une réponse de l’IA de code, un simple « merci ! » refaisait toute la demande. Un rappel ajouté au retour vers Prométhée a réglé ça.', before: ['Avant', '3 sur 4'], after: ['Après', '0 sur 4'] },
  { seen: 'Piège de PowerShell', title: 'Le faux curl', text: 'Sous PowerShell 5.1, curl est un alias d’Invoke-WebRequest. Chaque commande est vérifiée avant de t’être montrée (syntaxe, programme installé) et curl devient curl.exe.', tag: 'vérifié avant affichage' },
  { seen: 'Vu pendant les tests', title: 'Des ports qui n’existent pas', text: 'Le modèle a « listé » les ports 19444 à 19459, absents de la machine. Chaque adresse IP et chaque port d’une réponse est maintenant comparé aux sorties des commandes, et ce qui n’y figure pas t’est signalé :', wide: true, sample: 'À vérifier : ces valeurs n’apparaissent dans aucune sortie de commande (le modèle a pu les inventer) : 19444, 19445, 19446, 19447, 19448, 19449, 19450, 19451… (+8)' },
  { seen: 'Vu en Rust', title: 'Ça compile, mais ça ne marche pas', text: 'Un programme compilé, jamais lancé, ne trouvait aucune ligne : il cherchait « Failed password from » au lieu de « Failed password for root from ». Après une compilation réussie, l’IA de code doit lancer le programme sur un fichier d’exemple et comparer la sortie.', tag: 'compiler, puis lancer' },
  { seen: 'Vu en Rust', title: 'Un succès annoncé après deux erreurs', text: 'Projet jamais créé, deux commandes en échec, puis « compilé correctement ». Quand la dernière commande a échoué, ce genre de réponse est renvoyé une fois au modèle, puis un avertissement s’ajoute au rapport.', tag: 'code de sortie vérifié' },
  { seen: 'Vu pendant les tests', title: 'Lire un dossier comme un fichier', text: 'Pour « trouve les .log », le modèle essayait de lire le dossier. Deux outils de recherche en lecture seule tournent maintenant sans validation. Les 15 autres demandes testées gardent le bon outil.', before: ['Avant', '3 ratés sur 3'], after: ['Après', '3 réussis sur 3'] },
  { seen: 'Vu pendant les tests', title: 'Des commandes écrites au lieu d’être lancées', text: 'Quand tu demandes une action et que le modèle répond avec des commandes en texte, annonce « passons au scan » sans le lancer, ou demande « je l’exécute ? », il est relancé automatiquement.', tag: 'relance automatique' },
  { seen: 'Mode plan', title: 'Des cmdlets inventées', text: 'En mode plan, chaque cmdlet citée est cherchée sur le PC. Si l’une n’existe pas, le plan repart au modèle avec son nom, pour qu’il le réécrive.', tag: 'vérifié sur la machine' },
  { seen: 'Audit', title: 'Un audit qui démarre vraiment', text: 'Pour une demande d’audit, une méthode en 5 étapes (DNS, ports, en-têtes HTTP, TLS, robots.txt) s’ajoute à la demande, et la liste des tâches se coche d’après les commandes réellement exécutées.', after: ['Mesuré', '8 audits sur 8 démarrent avec l’outil'] },
]

// ------------------------------------------------------------------ Modes de saisie et commandes de la TUI

export const MODES: readonly { key: string; char: string; label: string; color: string; example: string; text: string }[] = [
  { key: '❯', char: '❯', label: 'Demande', color: '#ff9900', example: 'analyse @auth.log', text: 'Une demande normale. @fichier joint le contenu du fichier à ta question : en tapant @, la liste des fichiers du dossier s’affiche. @dossier joint la liste de son contenu.' },
  { key: '!', char: '!', label: 'Commande directe', color: '#ff5fd7', example: 'ipconfig /all', text: 'Tu tapes la commande PowerShell toi-même. Une lecture part tout de suite. Une commande sensible ou risquée te demande une confirmation, et un refus de la politique vaut aussi pour toi. Sa sortie rejoint la conversation et tu peux demander à Prométhée de l’expliquer.' },
  { key: '#', char: '#', label: 'Mémoire', color: '#5fafff', example: 'ma VM Kali est en 192.168.56.10', text: 'La note va dans PROMETHEE.md, la mémoire globale ou celle du dossier courant. Prométhée la relit à chaque message, tu n’as plus à répéter ton contexte.' },
  { key: '⇧⇥', char: '❯', label: 'Mode plan', color: '#5fd7d7', example: 'vérifie la configuration du pare-feu', text: 'Shift+Tab. Prométhée propose un plan numéroté sans rien exécuter. Tu le relis, tu l’affines, puis tu lances l’exécution et la liste des tâches se coche au fil des commandes.' },
  { key: '@', char: '❯', label: 'Agent', color: '#af87ff', example: '@agent-analyste-logs analyse @auth.log', text: 'L’agent travaille dans son propre contexte : ses longues sorties de commandes n’encombrent pas la conversation, et il renvoie seulement son rapport. Tu valides toujours ses commandes.' },
]

/** Les commandes « / » de la TUI, telles que les déclare son registre (promethee/commandes.py). */
export const COMMANDS: readonly (readonly [string, readonly string[], string])[] = [
  ['/aide', ['help', '?', 'h'], 'afficher l’aide'],
  ['/etat', ['état', 'status', 'statut'], 'état de la plateforme : IA, moteur, périmètre, activité'],
  ['/clear', ['nouveau', 'reset', 'new'], 'nouvelle conversation'],
  ['/compact', ['compacter', 'resumer', 'résumer'], 'résumer la conversation pour libérer le contexte'],
  ['/reprendre', ['resume', 'continuer', 'sessions', 'historique'], 'reprendre une conversation précédente'],
  ['/memoire', ['memory', 'mémoire'], 'voir la mémoire PROMETHEE.md (/memoire ouvrir : la modifier)'],
  ['/plan', [], 'activer ou couper le mode plan (aussi Shift+Tab)'],
  ['/agents', ['agent'], 'créer, voir et gérer les agents (sous-agents)'],
  ['/code', [], 'IA de code : bascule automatique (on / off) et modèle utilisé'],
  ['/commandes', ['commands'], 'créer, voir et gérer tes commandes personnalisées'],
  ['/init', [], 'écrire la mémoire PROMETHEE.md de ce dossier (Prométhée l’explore)'],
  ['/contexte', ['context'], 'ce qui remplit le contexte du modèle'],
  ['/modele', ['model', 'modèle', 'models', 'modeles', 'modèles'], 'lister les modèles ou en changer'],
  ['/copier', ['copy', 'cp'], 'copier la dernière réponse (/copier code : les blocs de code)'],
  ['/sortie', ['output'], 'sortie complète de la dernière commande'],
  ['/politique', ['policy'], 'politique d’exécution : stricte ou souple, liste blanche'],
  ['/permissions', ['perms', 'autorisations'], 'autorisations de la session, débloquer ou ajouter une commande'],
  ['/perimetre', ['périmètre', 'scope', 'cibles'], 'cibles réseau que tu as le droit de tester'],
  ['/journal', ['log', 'logs'], 'dernières actions : commandes exécutées, refusées, fichiers écrits'],
  ['/theme', ['thème', 'fond'], 'fond de l’interface : promethee ou terminal'],
  ['/sauver', ['save', 'enregistrer'], 'exporter la conversation en Markdown'],
  ['/quitter', ['exit', 'quit', 'bye', 'q'], 'quitter Prométhée'],
]

export const PRMT: readonly (readonly [string, string])[] = [
  ['prmt', 'interface de discussion'],
  ['prmt -c', 'reprendre la dernière conversation'],
  ['prmt -r', 'choisir une conversation à reprendre'],
  ['prmt "ta question"', 'réponse unique, puis retour au terminal'],
  ['type fichier.txt | prmt "analyse ce fichier"', 'analyser un fichier en une commande'],
  ['prmt -m deephat', 'l’interface avec un autre modèle'],
  ['prmt --classic', 'ancien mode, avec ollama run'],
]
