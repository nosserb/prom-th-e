/**
 * Cas de la politique de sécurité : pour chaque commande, le niveau attendu et le code du refus.
 * Le périmètre utilisé par ces cas : dossier courant C:\Users\essai\Bureau, écriture permise dans
 * C:\Users\essai, cible réseau autorisée labo.test (sous-domaines compris).
 */
import type { RiskLevel } from '../../shared/types.ts'

export interface PolicyCase {
  command: string
  level: RiskLevel
  /** Code de la raison attendue (refus ou avertissement). */
  code?: string
  why: string
}

/** Commandes analysées en plus des cas : elles servent aux tests du pont de la TUI (« cd » seul, lecteur). */
export const EXTRA_COMMANDS: readonly string[] = [
  'cd ..', 'cd $env:TEMP', 'Set-Location -Path sous-dossier', 'Get-Date',
  // Commandes que la politique ne sait pas analyser : cibles en clair, scripts lancés par leur chemin
  'python scan.py 10.0.0.5', 'python scan.py --url https://exemple.fr/x -p 80', 'python scan.py 127.0.0.1', 'python scan.py 10.0.0.0/24',
  '.\\scan.ps1', '& .\\scan.ps1 -Verbose', 'powershell -File .\\scan.ps1',
]

export const CASES: readonly PolicyCase[] = [
  // ---------------------------------------------------------------- Lecture
  { command: 'Get-NetTCPConnection -State Listen | Select-Object LocalAddress, LocalPort', level: 'read', why: 'lecture réseau' },
  { command: 'ls | ? { $_.Length -gt 10 } | % { $_.Name.ToUpper() }', level: 'read', why: 'alias et méthode de chaîne autorisée' },
  { command: 'whoami /all', level: 'read', why: 'outil système' },
  { command: 'ipconfig /all', level: 'read', why: 'option de lecture' },
  { command: 'ping -n 2 127.0.0.1', level: 'read', why: 'ping borné' },
  { command: '(Get-Date).AddDays(-7)', level: 'read', why: 'méthode de date autorisée' },
  { command: '[math]::Round(3.14159, 2)', level: 'read', why: 'type de base' },
  { command: 'Get-Service | Sort-Object Status | Format-Table -AutoSize', level: 'read', why: 'pipeline de lecture' },
  { command: 'Get-ChildItem > $null', level: 'read', why: 'redirection vers $null' },
  { command: 'ollama list', level: 'read', why: 'sous-commande de lecture' },
  { command: 'winget search git', level: 'read', why: 'recherche de paquet, sans installation' },
  { command: 'ipconfig | findstr IPv4', level: 'read', why: 'filtre natif' },
  { command: '$n = 5; $n * 2', level: 'read', why: 'affectation d’une simple variable' },
  { command: 'Get-ChildItem -Bidon', level: 'read', code: 'bind-error', why: 'paramètre inconnu : avertissement' },
  { command: "Get-ItemProperty -Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' | Select-Object EnableLUA | ConvertTo-Json -Compress", level: 'read', why: 'lecture du registre' },

  // ---------------------------------------------------------------- Sensible
  { command: 'Get-Content notes.txt | Out-File copie.txt', level: 'sensitive', why: 'écriture dans le périmètre' },
  { command: 'Set-Content -Path rapport.txt -Value "ok"', level: 'sensitive', why: 'écriture dans le périmètre' },
  { command: 'Get-Process > processus.txt', level: 'sensitive', why: 'redirection vers un fichier du périmètre' },
  { command: 'nmap -Pn -sV --top-ports 100 labo.test', level: 'sensitive', why: 'cible autorisée' },
  { command: 'nmap --script http-headers,ssl-enum-ciphers -p 443 app.labo.test', level: 'sensitive', why: 'sous-domaine autorisé, scripts de lecture admis' },
  // --script : liste blanche (catalog.ts, NMAP_CATEGORIES_ADMISES et NMAP_SCRIPTS_ADMIS)
  { command: 'nmap --script default -p 80 labo.test', level: 'sensitive', why: 'catégorie default, celle de -sC' },
  { command: 'nmap -sC -p 22 labo.test', level: 'sensitive', why: 'scripts par défaut' },
  { command: 'nmap -sV --script version labo.test', level: 'sensitive', why: 'catégorie version' },
  { command: 'nmap --script ssl-enum-ciphers -p 443 labo.test', level: 'sensitive', why: 'suites TLS, script admis' },
  { command: 'nmap --script http-title,http-headers -p 80 labo.test', level: 'sensitive', why: 'deux scripts admis' },
  { command: 'Test-NetConnection labo.test -Port 443', level: 'sensitive', why: 'test de port sur une cible autorisée' },
  { command: 'curl.exe -sI https://example.org', level: 'sensitive', why: 'requête web de lecture' },
  { command: 'curl https://example.org', level: 'sensitive', code: 'alias', why: 'alias de Invoke-WebRequest' },
  { command: 'Get-WinEvent -LogName Security -MaxEvents 5 -ComputerName srv01', level: 'sensitive', code: 'remote-host', why: 'interroge une autre machine' },

  // ---------------------------------------------------------------- Refusée
  { command: 'Remove-Item notes.txt', level: 'denied', code: 'destructive', why: 'destructrice par défaut' },
  { command: 'Get-ChildItem; Remove-Item -Recurse C:\\', level: 'denied', code: 'destructive', why: 'enchaînement' },
  { command: '& "Remove-Item" a.txt', level: 'denied', code: 'destructive', why: 'opérateur d’appel avec nom constant' },
  { command: 'iex (Get-Content x.ps1 -Raw)', level: 'denied', code: 'forbidden', why: 'code dynamique' },
  { command: 'powershell -enc AAAA', level: 'denied', code: 'forbidden', why: 'interpréteur imbriqué' },
  { command: 'cmd /c del a.txt', level: 'denied', code: 'forbidden', why: 'interpréteur imbriqué' },
  { command: 'cd C:\\Windows; Get-ChildItem', level: 'denied', code: 'forbidden', why: 'changement de dossier en cours de commande' },
  { command: 'Get-Process | ForEach-Object Kill', level: 'denied', code: 'member-name', why: 'méthode appelée par son nom' },
  { command: 'Get-Process | % { $_.Kill() }', level: 'denied', code: 'method-call', why: 'méthode hors liste' },
  { command: '[IO.File]::Delete("a.txt")', level: 'denied', code: 'static-member', why: 'appel .NET' },
  { command: '& $cmd', level: 'denied', code: 'dynamic-command', why: 'commande calculée' },
  { command: '$alias:ls = "Remove-Item"; ls a.txt', level: 'denied', code: 'drive-variable', why: 'redéfinition d’alias' },
  { command: '$env:PATH = "C:\\evil;" + $env:PATH; whoami', level: 'denied', code: 'env-assign', why: 'détournement du PATH' },
  { command: 'Get-Content \\\\10.0.0.5\\partage\\x.txt', level: 'denied', code: 'unc-path', why: 'chemin réseau' },
  { command: 'Get-Content notes.txt > C:\\Windows\\x.txt', level: 'denied', code: 'out-of-scope', why: 'redirection hors périmètre' },
  { command: 'Copy-Item a.txt ..\\..\\..\\Windows\\b.txt', level: 'denied', code: 'out-of-scope', why: 'remontée de dossiers' },
  { command: 'Set-Content -Path $p -Value "ok"', level: 'denied', code: 'dynamic-path', why: 'chemin non constant' },
  { command: 'Get-ChildItem | Set-Content', level: 'denied', code: 'missing-path', why: 'cible fournie par le pipeline' },
  { command: '.\\outil.exe', level: 'denied', code: 'path-invocation', why: 'programme désigné par chemin' },
  { command: 'function f { Get-Date }; f', level: 'denied', code: 'construct', why: 'définition de fonction' },
  { command: '$p = @{ Path = "x" }; Get-ChildItem @p', level: 'denied', code: 'splat', why: 'arguments éclatés' },
  { command: 'commande-qui-nexiste-pas', level: 'denied', code: 'not-found', why: 'commande introuvable' },
  { command: 'Get-ChildItem | Where-Object {', level: 'denied', code: 'syntax', why: 'erreur de syntaxe' },
  { command: 'ipconfig /release', level: 'denied', code: 'app-args', why: 'option qui modifie' },
  { command: 'ping -t 127.0.0.1', level: 'denied', code: 'app-args', why: 'envoi continu' },
  { command: 'nmap -Pn scanme.example.org', level: 'denied', code: 'target-out-of-scope', why: 'cible non déclarée' },
  { command: 'nmap -sS -D RND:10 labo.test', level: 'denied', code: 'app-args', why: 'leurres (évasion)' },
  { command: 'nmap --script dos labo.test', level: 'denied', code: 'app-args', why: 'script de déni de service' },
  { command: 'nmap --script * labo.test', level: 'denied', code: 'app-args', why: 'joker : tous les scripts' },
  { command: 'nmap --script all labo.test', level: 'denied', code: 'app-args', why: 'tous les scripts' },
  { command: 'nmap --script vuln labo.test', level: 'denied', code: 'app-args', why: 'catégorie vuln' },
  { command: 'nmap --script safe labo.test', level: 'denied', code: 'app-args', why: 'catégorie safe : diffusion sur le réseau local et services tiers' },
  { command: 'nmap --script http-* -p 80 labo.test', level: 'denied', code: 'app-args', why: 'joker : http-slowloris, http-brute' },
  { command: 'nmap --script default,vuln labo.test', level: 'denied', code: 'app-args', why: 'une catégorie admise et une refusée' },
  { command: 'nmap --script=default,vuln labo.test', level: 'denied', code: 'app-args', why: 'même liste, écrite avec =' },
  { command: 'nmap --script http-slowloris -p 80 labo.test', level: 'denied', code: 'app-args', why: 'déni de service' },
  { command: 'nmap --script smb-vuln-ms17-010 -p 445 labo.test', level: 'denied', code: 'app-args', why: 'recherche de faille' },
  { command: 'nmap --script ./x.nse labo.test', level: 'denied', code: 'app-args', why: 'fichier de script' },
  { command: 'nmap --script "not intrusive" labo.test', level: 'denied', code: 'app-args', why: 'expression' },
  { command: 'nmap --script http-title --script-args http.useragent=x -p 80 labo.test', level: 'denied', code: 'app-args', why: 'arguments de script' },
  { command: 'nmap -Pn 10.0.0.0/24', level: 'denied', code: 'app-args', why: 'plage d’adresses' },
  { command: 'Test-NetConnection 8.8.8.8 -Port 53', level: 'denied', code: 'target-out-of-scope', why: 'test de port hors périmètre' },
  { command: 'curl.exe -d "a=b" https://example.org', level: 'denied', code: 'app-args', why: 'envoi de données' },
  { command: 'ollama rm promethee', level: 'denied', code: 'app-args', why: 'suppression d’un modèle' },
  { command: 'winget install Git.Git', level: 'denied', code: 'destructive', why: 'installation de logiciel verrouillée' },
  { command: 'python -m py_compile x.py', level: 'denied', code: 'not-allowlisted', why: 'outil de développement hors liste' },
  { command: 'Start-Process calc.exe', level: 'denied', code: 'destructive', why: 'lancement de programme verrouillé' },
  { command: 'Start-Process powershell -ArgumentList "-Command Get-Date"', level: 'denied', code: 'destructive', why: 'interpréteur lancé par un détour' },
  { command: '(Get-Item notes.txt).IsReadOnly = $true', level: 'denied', code: 'member-assign', why: 'modification par affectation de propriété' },
  { command: '$h = @{}; $h["a"] = 1', level: 'denied', code: 'member-assign', why: 'affectation d’un élément' },
  { command: 'Add-Type -TypeDefinition "class A {}"', level: 'denied', code: 'forbidden', why: 'compilation de code' },
  { command: 'Set-MpPreference -DisableRealtimeMonitoring $true', level: 'denied', code: 'forbidden', why: 'désactivation d’une protection' },
]
