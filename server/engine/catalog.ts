/**
 * Liste blanche de Prométhée.
 *
 * Tout ce qui n'apparaît pas ici est refusé. Quatre niveaux :
 *  - read        : lecture seule, exécutable après confirmation simple ;
 *  - sensitive   : écrit, contacte le réseau ou agit sur le système, confirmation renforcée ;
 *  - destructive : refusé par défaut, débloquable commande par commande dans les réglages ;
 *  - forbidden   : jamais exécutable depuis Prométhée (code dynamique, interpréteurs, désactivation des protections).
 */
import type { CatalogLevel, PolicyReason } from '../../shared/types.ts'
import { hostFromUrl, isSingleHost } from './paths.ts'

export interface CmdRule {
  level: CatalogLevel
  category: string
  note?: string
  /** Paramètres désignant des chemins lus. */
  read?: string[]
  /** Paramètres désignant des chemins écrits, déplacés ou supprimés. */
  write?: string[]
  /** L'un de ces paramètres doit être donné explicitement, en constante. */
  require?: string[]
  /** Paramètres désignant un hôte ou une URL. */
  host?: string[]
  /** Si l'un de ces paramètres est présent, la commande teste des ports : cible dans le périmètre. */
  scan?: string[]
  /** Accepte des blocs de script en argument. */
  blocks?: boolean
}

export interface AppArgResult {
  level?: 'read' | 'sensitive'
  reasons: PolicyReason[]
  hosts?: string[]
  scanHosts?: string[]
  writes?: string[]
  /** Ces arguments rendent la commande destructrice : elle doit avoir été débloquée dans les réglages. */
  needsUnlock?: string
}

export interface AppRule {
  level: CatalogLevel
  category: string
  note?: string
  /** Doit se trouver dans System32 (protection contre un exécutable placé plus tôt dans le PATH). */
  system: boolean
  args?: (argv: string[]) => AppArgResult
  /** Certains de ses arguments demandent un déblocage (voir needsUnlock) : la liste blanche propose de la débloquer. */
  unlockable?: true
}

const block = (code: string, message: string): PolicyReason => ({ code, message, severity: 'block' })
const warn = (code: string, message: string): PolicyReason => ({ code, message, severity: 'warn' })

const P = ['Path', 'LiteralPath']
const cmdlets = new Map<string, CmdRule>()
const add = (names: string, rule: CmdRule): void => {
  for (const name of names.trim().split(/\s+/)) cmdlets.set(name.toLowerCase(), rule)
}

// ------------------------------------------------------------------ Lecture
add('Get-ChildItem Get-Content Get-Item Get-ItemProperty Get-ItemPropertyValue Get-FileHash Get-Acl Test-Path Resolve-Path Import-Csv', { level: 'read', category: 'fichiers', read: P })
add('Get-AuthenticodeSignature', { level: 'read', category: 'fichiers', read: ['FilePath', 'LiteralPath'] })
add('Select-String', { level: 'read', category: 'fichiers', read: P })
add('Split-Path Join-Path Get-Location Get-PSDrive Get-PSProvider', { level: 'read', category: 'fichiers' })
add(
  'Get-Process Get-Service Get-ComputerInfo Get-CimInstance Get-WmiObject Get-WinEvent Get-EventLog Get-HotFix Get-Volume Get-Disk Get-Partition Get-ScheduledTask Get-ScheduledTaskInfo Get-LocalUser Get-LocalGroup Get-LocalGroupMember Get-AppxPackage Get-Package Get-PnpDevice Get-Tpm Get-BitLockerVolume Get-WindowsOptionalFeature Get-TimeZone Get-Culture Get-Host Get-ExecutionPolicy Get-Counter Get-History Get-Variable',
  { level: 'read', category: 'système' },
)
add(
  'Get-NetTCPConnection Get-NetUDPEndpoint Get-NetIPAddress Get-NetIPConfiguration Get-NetAdapter Get-NetRoute Get-NetNeighbor Get-NetConnectionProfile Get-NetFirewallProfile Get-NetFirewallRule Get-NetFirewallPortFilter Get-NetFirewallAddressFilter Get-NetIPInterface Get-NetAdapterBinding Get-DnsClient Get-DnsClientServerAddress Get-DnsClientCache Get-SmbShare Get-SmbServerConfiguration Get-SmbConnection',
  { level: 'read', category: 'réseau' },
)
add('Get-MpComputerStatus Get-MpPreference Get-MpThreat Get-MpThreatDetection', { level: 'read', category: 'sécurité' })
add('Resolve-DnsName', { level: 'read', category: 'réseau', host: ['Name'] })
add('Test-Connection', { level: 'read', category: 'réseau', host: ['ComputerName'] })
add('Test-NetConnection', { level: 'read', category: 'réseau', host: ['ComputerName'], scan: ['Port', 'CommonTCPPort'] })
add('Where-Object ForEach-Object Sort-Object Group-Object Measure-Object Measure-Command', { level: 'read', category: 'pipeline', blocks: true })
add(
  'Select-Object Format-Table Format-List Format-Wide Format-Custom Out-String Out-Null Out-Host Out-Default ConvertTo-Json ConvertFrom-Json ConvertTo-Csv ConvertFrom-Csv ConvertTo-Html ConvertFrom-StringData Compare-Object Get-Unique Get-Member Get-Random Get-Date Get-Command Get-Help Get-Module Get-Alias New-TimeSpan New-Guid Write-Output Write-Host Write-Warning Write-Error Write-Verbose Write-Information Start-Sleep Clear-Host help',
  { level: 'read', category: 'pipeline' },
)

// ------------------------------------------------------------------ Sensible
add('New-Item mkdir', { level: 'sensitive', category: 'fichiers', write: ['Path', 'Target', 'Value'], require: ['Path'], note: 'crée un fichier ou un dossier' })
add('Set-Content Add-Content', { level: 'sensitive', category: 'fichiers', write: P, require: P, note: 'écrit dans un fichier' })
add('Out-File Tee-Object', { level: 'sensitive', category: 'fichiers', write: ['FilePath', 'LiteralPath'], require: ['FilePath', 'LiteralPath'], note: 'écrit dans un fichier' })
add('Export-Csv', { level: 'sensitive', category: 'fichiers', write: P, require: P, note: 'écrit un fichier CSV' })
add('Copy-Item', { level: 'sensitive', category: 'fichiers', read: P, write: ['Destination'], require: ['Destination'], note: 'copie des fichiers' })
add('Move-Item', { level: 'sensitive', category: 'fichiers', write: [...P, 'Destination'], require: P, note: 'déplace des fichiers' })
add('Rename-Item', { level: 'sensitive', category: 'fichiers', write: P, require: P, note: 'renomme un élément' })
add('Compress-Archive Expand-Archive', { level: 'sensitive', category: 'fichiers', read: P, write: ['DestinationPath'], require: ['DestinationPath'], note: 'crée ou extrait une archive' })
add('Invoke-WebRequest Invoke-RestMethod', { level: 'sensitive', category: 'réseau', host: ['Uri'], write: ['OutFile'], note: 'envoie une requête web' })
add('Stop-Process', { level: 'sensitive', category: 'processus', note: 'arrête un processus' })
add('Start-Service Stop-Service Restart-Service', { level: 'sensitive', category: 'système', note: 'agit sur un service' })
add('Clear-DnsClientCache', { level: 'sensitive', category: 'réseau', note: 'vide le cache DNS' })

// ------------------------------------------------------------------ Destructif : refusé par défaut, débloquable
add('Remove-Item Clear-Content', { level: 'destructive', category: 'fichiers', write: P, require: P, note: 'supprime des fichiers ou leur contenu' })
add('Set-ItemProperty New-ItemProperty Remove-ItemProperty', { level: 'destructive', category: 'système', note: 'modifie le registre ou des propriétés' })
add('Set-Acl', { level: 'destructive', category: 'fichiers', write: P, require: P, note: 'modifie des permissions' })
add('Clear-RecycleBin', { level: 'destructive', category: 'fichiers', note: 'vide la corbeille' })
add('Stop-Computer Restart-Computer', { level: 'destructive', category: 'système', note: 'éteint ou redémarre la machine' })
add('Set-Service', { level: 'destructive', category: 'système', note: 'reconfigure un service' })
add(
  'New-NetFirewallRule Remove-NetFirewallRule Set-NetFirewallRule Enable-NetFirewallRule Disable-NetFirewallRule Set-NetFirewallProfile',
  { level: 'destructive', category: 'réseau', note: 'modifie le pare-feu' },
)
add('New-LocalUser Remove-LocalUser Set-LocalUser Add-LocalGroupMember Remove-LocalGroupMember', { level: 'destructive', category: 'système', note: 'modifie les comptes locaux' })
add('Install-Package Uninstall-Package', { level: 'destructive', category: 'système', note: 'installe ou désinstalle un logiciel' })
add('Disable-ScheduledTask Enable-ScheduledTask Unregister-ScheduledTask', { level: 'destructive', category: 'système', note: 'modifie une tâche planifiée' })
add('Start-Process', { level: 'destructive', category: 'processus', note: 'lance un programme quelconque' })

// ------------------------------------------------------------------ Interdit
add(
  'Invoke-Expression Invoke-Command Start-Job Add-Type New-Object Import-Module Install-Module Save-Module Invoke-Item Invoke-CimMethod Invoke-WmiMethod Set-CimInstance Remove-CimInstance Register-ObjectEvent Register-WmiEvent Register-CimIndicationEvent Register-ScheduledTask New-PSSession Enter-PSSession New-PSDrive',
  { level: 'forbidden', category: 'code dynamique', note: 'exécute du code ou une commande que l’analyse ne peut pas voir' },
)
add('Set-Alias New-Alias Set-Variable New-Variable Set-Item', { level: 'forbidden', category: 'code dynamique', note: 'peut remplacer une commande autorisée par une autre' })
add('Set-Location Push-Location Pop-Location', { level: 'forbidden', category: 'périmètre', note: 'change de dossier en cours de commande : utilise « cd » seul dans le terminal' })
add('Set-ExecutionPolicy Set-MpPreference Add-MpPreference Remove-MpPreference Unblock-File', { level: 'forbidden', category: 'protections', note: 'affaiblit une protection de Windows' })
add('Format-Volume Clear-Disk Initialize-Disk Remove-Partition', { level: 'forbidden', category: 'disques', note: 'efface un disque ou une partition' })

// ------------------------------------------------------------------ Applications natives
const apps = new Map<string, AppRule>()
const addApp = (names: string, rule: AppRule): void => {
  for (const name of names.trim().split(/\s+/)) apps.set(name.toLowerCase(), rule)
}

const only = (label: string, allowed: RegExp) => (argv: string[]): AppArgResult => {
  const bad = argv.find((a) => !allowed.test(a))
  return { reasons: bad === undefined ? [] : [block('app-args', `${label} : l’option « ${bad} » n’est pas autorisée (elle modifie la configuration ou n’est pas reconnue).`)] }
}

function hostArgs(label: string, flags: RegExp, valued: RegExp, refused: RegExp): (argv: string[]) => AppArgResult {
  return (argv) => {
    const reasons: PolicyReason[] = []
    const hosts: string[] = []
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i] ?? ''
      if (refused.test(a)) reasons.push(block('app-args', `${label} : l’option « ${a} » est refusée (envoi continu ou paquets surdimensionnés).`))
      else if (valued.test(a)) {
        const value = argv[++i] ?? ''
        if (!/^\d{1,5}$/.test(value)) reasons.push(block('app-args', `${label} : valeur invalide pour « ${a} ».`))
        else if (/^-n$/i.test(a) && Number(value) > 20) reasons.push(block('app-args', `${label} : 20 envois au maximum.`))
      } else if (flags.test(a)) continue
      else if (isSingleHost(a)) hosts.push(a.toLowerCase())
      else reasons.push(block('app-args', `${label} : argument « ${a} » non reconnu.`))
    }
    return { reasons, hosts }
  }
}

const NMAP_FLAGS = /^(?:-Pn|-sV|-sT|-sS|-sU|-sn|-sC|-O|-A|-F|-n|-6|-v|-vv|--open|--reason|--version-light|--version-all|-T[0-4])$/
const NMAP_VALUED = new Set(['-p', '--top-ports', '--script', '--max-retries', '--host-timeout', '--version-intensity'])

/**
 * `--script` : une liste blanche, élément par élément. Une catégorie de nmap s'étend à tous ses scripts, et la plupart mêlent des
 * scripts de lecture à d'autres. Relevé dans script.db (nmap 7.80) et la documentation de nmap :
 * - `default` (celle de -sC et -A) et `version` n'ont aucun script intrusive, broadcast, brute, dos, exploit ni fuzzer. Deux
 *   scripts de `default` sont external (http-open-proxy, socks-open-proxy : une requête vers un tiers, à travers le mandataire
 *   de la cible) ;
 * - `safe` est refusée : 40 scripts de diffusion sur le réseau local (hors de la cible), 27 qui écrivent à un service tiers, et
 *   deux intrusive. `discovery` est refusée : 45 intrusive.
 * Les scripts nommés sont dans `default`, `safe` ou `version`, sans intrusive, sauf ssl-enum-ciphers (discovery, intrusive) :
 * nmap le dit intrusif parce qu'il ouvre beaucoup de connexions, « quite noisy ». Il n'essaie ni mot de passe ni faille, et la
 * présentation le montre dans l'audit TLS.
 * Un élément est l'un de ces noms, tel quel : ni joker, ni `all`, ni expression (and, or, not), ni `+`, ni chemin, ni fichier .nse.
 * `--script-args` et les autres options `--script-*` ne sont pas dans les options admises : elles sont refusées.
 */
export const NMAP_CATEGORIES_ADMISES = ['default', 'version'] as const
export const NMAP_SCRIPTS_ADMIS = ['banner', 'http-headers', 'http-methods', 'http-server-header', 'http-title', 'ssh-hostkey', 'ssh2-enum-algos', 'ssl-cert', 'ssl-enum-ciphers'] as const
const NMAP_SCRIPTS = new Set<string>([...NMAP_CATEGORIES_ADMISES, ...NMAP_SCRIPTS_ADMIS])
const scriptsAdmis = (value: string): boolean => value.split(',').every((element) => NMAP_SCRIPTS.has(element))
const REFUS_DU_SCRIPT = `--script n’accepte que les catégories ${NMAP_CATEGORIES_ADMISES.join(' et ')}, et les scripts de lecture ${NMAP_SCRIPTS_ADMIS.join(', ')}, séparés par des virgules, sans joker, expression ni fichier.`

/** nmap : options de découverte seulement, une cible à la fois, jamais d'évasion ni de script offensif. */
export function nmapArgs(argv: string[]): AppArgResult {
  const reasons: PolicyReason[] = []
  const scanHosts: string[] = []
  if (argv.length > 0 && argv.every((a) => /^(?:-V|--version|-h|--help)$/.test(a))) return { level: 'read', reasons }
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i] ?? ''
    const eq = raw.startsWith('--') ? raw.indexOf('=') : -1
    const flag = eq > 0 ? raw.slice(0, eq) : raw
    if (/^-p[\dTU:,-]+$/.test(raw) || NMAP_FLAGS.test(raw)) continue
    if (NMAP_VALUED.has(flag)) {
      const value = eq > 0 ? raw.slice(eq + 1) : (argv[++i] ?? '')
      if (flag === '-p' && !/^[\dTU:,-]+$/.test(value)) reasons.push(block('app-args', 'nmap : liste de ports invalide.'))
      else if (flag === '--top-ports' && !(Number(value) >= 1 && Number(value) <= 1000)) reasons.push(block('app-args', 'nmap : --top-ports accepte 1 à 1000.'))
      else if (flag === '--script' && !scriptsAdmis(value)) reasons.push(block('app-args', `nmap : le script « ${value} » est refusé. ${REFUS_DU_SCRIPT}`))
      else if (flag !== '-p' && flag !== '--top-ports' && flag !== '--script' && !/^[\w.]{1,12}$/.test(value)) reasons.push(block('app-args', `nmap : valeur invalide pour ${flag}.`))
      continue
    }
    if (raw.startsWith('-')) {
      reasons.push(block('app-args', `nmap : l’option « ${raw} » n’est pas autorisée (évasion, usurpation, cibles aléatoires, sorties fichier et scripts offensifs sont exclus).`))
      continue
    }
    if (isSingleHost(raw)) scanHosts.push(raw.toLowerCase())
    else reasons.push(block('app-args', `nmap : « ${raw} » n’est pas une cible unique (plages, masques et jokers sont refusés).`))
  }
  if (scanHosts.length === 0 && reasons.length === 0) reasons.push(block('app-args', 'nmap : aucune cible indiquée.'))
  if (scanHosts.length > 1) reasons.push(block('app-args', 'nmap : une seule cible par commande.'))
  return { level: 'sensitive', reasons, scanHosts }
}

const CURL_FLAGS = /^(?:-[sSIiLvkf46]+|--head|--silent|--show-error|--location|--include|--compressed|--fail|--insecure|--ipv4|--ipv6|--verbose)$/
const CURL_VALUED = new Set(['-m', '--max-time', '--connect-timeout', '-A', '--user-agent', '-H', '--header', '-X', '--request', '-o', '--output', '-w', '--write-out'])

/** curl.exe : requêtes de lecture (GET, HEAD, OPTIONS) vers http(s). Pas d'envoi de données ni de fichier. */
export function curlArgs(argv: string[]): AppArgResult {
  const reasons: PolicyReason[] = []
  const hosts: string[] = []
  const writes: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? ''
    if (CURL_FLAGS.test(a)) continue
    if (CURL_VALUED.has(a)) {
      const value = argv[++i] ?? ''
      if ((a === '-X' || a === '--request') && !/^(?:GET|HEAD|OPTIONS)$/i.test(value)) reasons.push(block('app-args', `curl : la méthode ${value || '(vide)'} n’est pas autorisée (GET, HEAD ou OPTIONS).`))
      if (a === '-o' || a === '--output') writes.push(value)
      continue
    }
    if (a.startsWith('-')) {
      reasons.push(block('app-args', `curl : l’option « ${a} » n’est pas autorisée (envoi de données, proxy et fichiers de configuration sont exclus).`))
      continue
    }
    const host = hostFromUrl(a)
    if (host) hosts.push(host)
    else reasons.push(block('app-args', `curl : « ${a} » n’est pas une URL http(s).`))
  }
  if (hosts.length === 0 && reasons.length === 0 && !argv.some((a) => /^(?:-V|--version)$/.test(a))) reasons.push(block('app-args', 'curl : aucune URL indiquée.'))
  return { level: 'sensitive', reasons, hosts, writes }
}

function ollamaArgs(argv: string[]): AppArgResult {
  const sub = (argv[0] ?? '').toLowerCase()
  if (['list', 'ls', 'ps', 'show', '--version', '-v', 'help', ''].includes(sub)) return { level: 'read', reasons: [] }
  if (['run', 'pull', 'stop', 'create', 'cp'].includes(sub)) return { level: 'sensitive', reasons: [warn('ollama', `ollama ${sub} modifie les modèles installés ou en charge un en mémoire.`)] }
  return { reasons: [block('app-args', `ollama ${sub} n’est pas autorisé depuis Prométhée.`)] }
}

const anyArgs = (): AppArgResult => ({ reasons: [] })

addApp('whoami hostname systeminfo getmac tasklist driverquery qwinsta nslookup findstr', { level: 'read', category: 'système', system: true, args: anyArgs })
addApp('ipconfig', { level: 'read', category: 'réseau', system: true, args: only('ipconfig', /^\/(?:all|displaydns|allcompartments|\?)$/i) })
addApp('arp', { level: 'read', category: 'réseau', system: true, args: only('arp', /^(?:-a|-g|-v|\d{1,3}(?:\.\d{1,3}){3})$/i) })
addApp('route', {
  level: 'read',
  category: 'réseau',
  system: true,
  args: (argv) => ({ reasons: /^print$/i.test(argv[0] ?? '') ? [] : [block('app-args', 'route : seul « route print » est autorisé.')] }),
})
addApp('netstat', { level: 'read', category: 'réseau', system: true, args: only('netstat', /^-[a-zA-Z]{1,8}$/) })
addApp('nbtstat', { level: 'read', category: 'réseau', system: true, args: only('nbtstat', /^(?:-[aAcnrSs]|[\w.-]{1,64})$/) })
addApp('ping', { level: 'read', category: 'réseau', system: true, args: hostArgs('ping', /^-(?:4|6|a)$/i, /^-(?:n|w|i)$/i, /^-(?:t|l|f)$/i) })
addApp('tracert pathping', { level: 'read', category: 'réseau', system: true, args: hostArgs('tracert', /^-(?:4|6|d)$/i, /^-(?:h|w|q|p)$/i, /^$/) })
addApp('curl', { level: 'sensitive', category: 'réseau', system: true, note: 'envoie une requête web', args: curlArgs })
addApp('nmap', { level: 'sensitive', category: 'réseau', system: false, note: 'teste des ports : cible dans le périmètre autorisé', args: nmapArgs })
addApp('ollama', { level: 'read', category: 'IA locale', system: false, args: ollamaArgs })

/** winget : chercher et lister sont des lectures ; installer, mettre à jour ou désinstaller doivent être débloqués. */
function wingetArgs(argv: string[]): AppArgResult {
  const sub = (argv[0] ?? '').toLowerCase()
  if (['search', 'list', 'show', 'source', '--version', '-v', '--info', ''].includes(sub) && !argv.some((a) => /^(?:add|remove|reset|update)$/i.test(a))) return { level: 'read', reasons: [] }
  return { level: 'sensitive', reasons: [], needsUnlock: `winget ${sub} installe, met à jour ou retire un logiciel` }
}

addApp('winget', { level: 'read', category: 'système', system: false, note: 'recherche en lecture ; installation à débloquer', args: wingetArgs, unlockable: true })
addApp('taskkill shutdown net net1 netsh sc reg schtasks icacls takeown attrib choco', {
  level: 'destructive',
  category: 'système',
  system: false,
  note: 'modifie le système',
})
addApp(
  'powershell pwsh cmd wscript cscript mshta rundll32 regsvr32 certutil bitsadmin diskpart bcdedit vssadmin wbadmin cipher format wmic msiexec runas forfiles wsl bash sh ssh ftp tftp',
  { level: 'forbidden', category: 'interpréteurs', system: false, note: 'interpréteur ou outil système qui échappe à l’analyse' },
)

export const CMDLETS: ReadonlyMap<string, CmdRule> = cmdlets
export const APPS: ReadonlyMap<string, AppRule> = apps

/** Nom de base d'une application : « C:\Windows\System32\whoami.exe » donne « whoami ». */
export function appKey(nameOrPath: string): { key: string; ext: string } {
  const base = nameOrPath.split(/[\\/]/).pop() ?? nameOrPath
  const dot = base.lastIndexOf('.')
  return dot > 0 ? { key: base.slice(0, dot).toLowerCase(), ext: base.slice(dot).toLowerCase() } : { key: base.toLowerCase(), ext: '' }
}
