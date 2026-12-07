/**
 * Politique de sécurité : décide, à partir de l'arbre syntaxique d'une commande, si elle est
 * autorisée en lecture, sensible, ou refusée. Fonction pure : aucune exécution, aucun accès disque
 * en dehors de la résolution des chemins.
 *
 * Principe : refus par défaut. Une commande passe seulement si chaque construction, chaque
 * commande, chaque appel de méthode et chaque chemin écrit est explicitement autorisé.
 */
import type { Analysis, AnalyzedCommand, Element } from '../../shared/analysis.ts'
import type { CommandFinding, CommandKind, CustomCommand, PolicyReason, RiskLevel, ScopeTarget, Verdict } from '../../shared/types.ts'
import { APPS, CMDLETS, appKey, type CmdRule } from './catalog.ts'
import { classifyPath, hostFromUrl, hostInScope, isInside, isSingleHost, type PathContext } from './paths.ts'

export interface PolicyContext extends PathContext {
  custom: readonly CustomCommand[]
  unlocked: readonly string[]
  targets: readonly ScopeTarget[]
  /** Dossier de Windows, pour vérifier l'emplacement des outils système. */
  systemRoot: string
  /**
   * Politique souple (liste blanche désactivée). false : stricte, tout refus de la liste blanche tient (défaut).
   * true : un refus qui n'est PAS un plancher devient « sensible » (à valider) au lieu de « refusé ». Les planchers
   * (destruction, cible hors périmètre, protections de Windows, chemins réseau, syntaxe) refusent dans les deux cas.
   */
  soft: boolean
}

const ALLOWED_NODES = new Set([
  'ScriptBlockAst', 'NamedBlockAst', 'StatementBlockAst', 'PipelineAst', 'CommandAst', 'CommandExpressionAst', 'CommandParameterAst',
  'StringConstantExpressionAst', 'ExpandableStringExpressionAst', 'ConstantExpressionAst', 'VariableExpressionAst', 'MemberExpressionAst',
  'InvokeMemberExpressionAst', 'TypeExpressionAst', 'ConvertExpressionAst', 'TypeConstraintAst', 'ArrayLiteralAst', 'ArrayExpressionAst',
  'HashtableAst', 'ParenExpressionAst', 'SubExpressionAst', 'BinaryExpressionAst', 'UnaryExpressionAst', 'IndexExpressionAst',
  'ScriptBlockExpressionAst', 'AssignmentStatementAst', 'IfStatementAst', 'ForEachStatementAst', 'ForStatementAst', 'WhileStatementAst',
  'DoWhileStatementAst', 'DoUntilStatementAst', 'SwitchStatementAst', 'TryStatementAst', 'CatchClauseAst', 'ThrowStatementAst',
  'ReturnStatementAst', 'BreakStatementAst', 'ContinueStatementAst', 'ExitStatementAst', 'FileRedirectionAst', 'MergingRedirectionAst',
])

const NODE_LABELS: Record<string, string> = {
  FunctionDefinitionAst: 'définition de fonction',
  ParamBlockAst: 'bloc param()',
  ParameterAst: 'bloc param()',
  AttributeAst: 'attribut',
  TrapStatementAst: 'instruction trap',
  DataStatementAst: 'section data',
  TypeDefinitionAst: 'définition de classe',
  UsingStatementAst: 'instruction using',
  UsingExpressionAst: 'variable $using:',
  DynamicKeywordStatementAst: 'mot-clé dynamique',
  ConfigurationDefinitionAst: 'configuration DSC',
  BlockStatementAst: 'bloc parallel/sequence',
}

const normType = (t: string): string => t.toLowerCase().replace(/^system\./, '').replace(/\[\]$/, '')

const SAFE_TYPES = new Set([
  'int', 'int32', 'int64', 'long', 'uint32', 'uint64', 'double', 'single', 'float', 'decimal', 'bool', 'boolean', 'string', 'char', 'byte',
  'datetime', 'timespan', 'version', 'guid', 'ipaddress', 'net.ipaddress', 'uri', 'regex', 'text.regularexpressions.regex', 'math', 'convert',
  'array', 'hashtable', 'pscustomobject', 'psobject', 'object', 'void', 'ordered', 'switch',
])

/** Méthodes statiques autorisées, par type. « * » : toutes. */
const STATIC_MEMBERS: Record<string, ReadonlySet<string> | '*'> = {
  math: '*',
  char: '*',
  datetime: new Set(['now', 'utcnow', 'today', 'parse', 'parseexact', 'minvalue', 'maxvalue']),
  timespan: new Set(['fromseconds', 'fromminutes', 'fromhours', 'fromdays', 'frommilliseconds', 'parse', 'zero']),
  string: new Set(['isnullorempty', 'isnullorwhitespace', 'join', 'format', 'concat', 'empty']),
  convert: new Set(['toint32', 'toint64', 'tostring', 'todouble', 'toboolean', 'tobyte', 'tochar', 'tobase64string', 'frombase64string']),
  regex: new Set(['match', 'matches', 'ismatch', 'replace', 'escape', 'split']),
  'text.regularexpressions.regex': new Set(['match', 'matches', 'ismatch', 'replace', 'escape', 'split']),
  guid: new Set(['newguid', 'parse', 'empty']),
  ipaddress: new Set(['parse', 'loopback', 'any']),
  'net.ipaddress': new Set(['parse', 'loopback', 'any']),
  version: new Set(['parse']),
  int: new Set(['parse', 'maxvalue', 'minvalue']),
  int32: new Set(['parse', 'maxvalue', 'minvalue']),
  int64: new Set(['parse', 'maxvalue', 'minvalue']),
  double: new Set(['parse', 'maxvalue', 'minvalue']),
}

const INSTANCE_METHODS = new Set([
  'tostring', 'toupper', 'tolower', 'toupperinvariant', 'tolowerinvariant', 'trim', 'trimstart', 'trimend', 'split', 'replace', 'contains',
  'startswith', 'endswith', 'substring', 'indexof', 'lastindexof', 'padleft', 'padright', 'equals', 'compareto', 'adddays', 'addhours',
  'addminutes', 'addseconds', 'addmonths', 'addyears', 'tolocaltime', 'touniversaltime', 'toshortdatestring', 'toshorttimestring',
])

const FORBIDDEN_VARIABLES = new Set(['executioncontext', 'psdefaultparametervalues', 'psmoduleautoloadingpreference'])
const VARIABLE_SCOPES = new Set(['global', 'local', 'script', 'private'])

const SCRIPT_HOST_EXTENSIONS = new Set(['.bat', '.cmd', '.ps1', '.psm1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.hta', '.msi', '.lnk'])

const block = (code: string, message: string): PolicyReason => ({ code, message, severity: 'block' })
/** Refus qui tient même en politique souple : destruction, cible hors périmètre, protections de Windows. */
const floor = (code: string, message: string): PolicyReason => ({ code, message, severity: 'block', floor: true })
/** Catégories interdites qui sont aussi des planchers. Les interpréteurs n'en sont pas : la politique souple les laisse à ta validation. */
const FLOOR_CATEGORIES = new Set(['protections', 'disques'])
const warn = (code: string, message: string): PolicyReason => ({ code, message, severity: 'warn' })
const info = (code: string, message: string): PolicyReason => ({ code, message, severity: 'info' })

/** Valeurs constantes d'un élément (une chaîne, ou une liste de chaînes). null : non vérifiable. */
function constants(el: Element | null | undefined): string[] | null {
  if (!el) return null
  if (el.k === 'p') return el.a ? constants(el.a) : null
  if (el.k === 's' || el.k === 'n') return [el.v ?? '']
  if (el.k === 'l' && el.i) {
    const out: string[] = []
    for (const item of el.i) {
      const values = constants(item)
      if (!values) return null
      out.push(...values)
    }
    return out
  }
  return null
}

function boundParam(cmd: AnalyzedCommand, names: readonly string[]): { name: string; el: Element | null }[] {
  const wanted = new Set(names.map((n) => n.toLowerCase()))
  return cmd.bound.filter((b) => wanted.has(b.name.toLowerCase()))
}

/** Arguments d'une application, en texte. null si l'un d'eux n'est pas une constante. */
function appArgv(cmd: AnalyzedCommand): string[] | null {
  const argv: string[] = []
  for (const el of cmd.elements) {
    if (el.k === 's' || el.k === 'n') argv.push(el.v ?? '')
    else if (el.k === 'p') {
      const raw = el.t ?? `-${el.n ?? ''}`
      if (el.a) {
        const values = constants(el.a)
        if (!values) return null
      }
      argv.push(raw)
    } else if (el.k === 'l') {
      const values = constants(el)
      if (!values) return null
      argv.push(values.join(','))
    } else return null
  }
  return argv
}

interface Draft {
  reasons: PolicyReason[]
  writes: string[]
  network: string[]
  sensitive: boolean
}

function checkWritePath(value: string, label: string, ctx: PolicyContext, draft: Draft): void {
  const resolved = classifyPath(value, ctx)
  if (resolved.kind === 'unc') draft.reasons.push(floor('unc-path', `${label} : les chemins réseau (\\\\serveur\\partage) sont refusés.`))
  else if (resolved.kind === 'provider') draft.reasons.push(block('provider-write', `${label} : écriture hors du système de fichiers (« ${value} ») refusée.`))
  else if (!resolved.inScope) draft.reasons.push(block('out-of-scope', `${label} : « ${resolved.absolute} » est en dehors des dossiers autorisés en écriture.`))
  else if (isInside(resolved.absolute, ctx.systemRoot)) draft.reasons.push(block('out-of-scope', `${label} : écriture dans le dossier de Windows refusée.`))
  else draft.writes.push(resolved.absolute)
}

function checkReadPath(value: string, label: string, ctx: PolicyContext, draft: Draft): void {
  const resolved = classifyPath(value, ctx)
  // Les chemins réseau sont déjà refusés pour toute la commande (voir evaluateCmdlet).
  if (resolved.kind === 'file' && !resolved.inScope) draft.reasons.push(info('read-outside', `${label} lit en dehors de tes dossiers autorisés : ${resolved.absolute}`))
}

function checkScanHost(host: string, label: string, ctx: PolicyContext, draft: Draft): void {
  draft.network.push(host)
  if (!hostInScope(host, ctx.targets))
    draft.reasons.push({ ...floor('target-out-of-scope', `${label} : « ${host} » n’est pas dans ton périmètre autorisé. Déclare cette cible dans Audits › Périmètre si elle t’appartient ou si tu as une autorisation écrite.`), plain: `${label} : « ${host} » n’est pas dans ton périmètre autorisé.`, subject: host })
}

function evaluateCmdlet(cmd: AnalyzedCommand, rule: CmdRule, label: string, ctx: PolicyContext, draft: Draft): void {
  const writing = rule.level !== 'read'
  const resolvedName = (cmd.resolved ?? '').toLowerCase()
  if (cmd.bindErrors.length > 0) {
    const text = `${label} : paramètres non reconnus ou ambigus (${cmd.bindErrors[0]}).`
    draft.reasons.push(writing ? block('bind-error', text) : warn('bind-error', text))
  }
  if (cmd.elements.some((el) => el.k === 'v' && el.splat)) draft.reasons.push(block('splat', `${label} : les arguments éclatés (@variable) ne sont pas vérifiables.`))
  if (!rule.blocks && cmd.elements.some((el) => el.k === 'b' || (el.k === 'p' && el.a?.k === 'b')))
    draft.reasons.push(block('scriptblock-arg', `${label} : cette commande ne doit pas recevoir de bloc de script.`))

  // « ForEach-Object Kill » ou « -MemberName Delete » appellerait une méthode sans que l'analyse la voie.
  if (resolvedName === 'foreach-object') {
    const blockParam = (n: string): boolean => ['process', 'begin', 'end'].some((full) => n.length > 0 && full.startsWith(n.toLowerCase()))
    const onlyBlocks = cmd.elements.every((el) => el.k === 'b' || (el.k === 'p' && blockParam(el.n ?? '') && (!el.a || el.a.k === 'b')))
    if (!onlyBlocks) draft.reasons.push(block('member-name', 'ForEach-Object : seul un bloc de script { … } est accepté (pas de nom de propriété ou de méthode).'))
  }

  // Chemins réseau, où qu'ils apparaissent : ils enverraient les identifiants Windows au serveur visé.
  const everyConstant = cmd.elements.flatMap((el) => constants(el) ?? [])
  if (everyConstant.some((v) => /^[\\/]{2}/.test(v))) draft.reasons.push(floor('unc-path', `${label} : les chemins réseau (\\\\serveur\\partage) sont refusés, ils enverraient tes identifiants Windows au serveur visé.`))

  // Interrogation d'une autre machine par un paramètre générique.
  for (const b of boundParam(cmd, ['ComputerName', 'CimSession']).filter((x) => !(rule.host ?? []).includes(x.name))) {
    const values = constants(b.el)
    draft.sensitive = true
    if (!values) draft.reasons.push(floor('dynamic-target', `${label} : la machine visée par -${b.name} n’est pas une constante.`))
    else {
      draft.network.push(...values.map((v) => v.toLowerCase()))
      draft.reasons.push(warn('remote-host', `${label} interroge une autre machine : ${values.join(', ')}.`))
    }
  }

  for (const b of boundParam(cmd, rule.write ?? [])) {
    const values = constants(b.el)
    if (!values) draft.reasons.push(block('dynamic-path', `${label} : le chemin de -${b.name} n’est pas une constante, il ne peut pas être vérifié.`))
    else for (const v of values) checkWritePath(v, `${label} -${b.name}`, ctx, draft)
  }
  if (writing && rule.require && boundParam(cmd, rule.require).length === 0)
    draft.reasons.push(block('missing-path', `${label} : la cible doit être donnée explicitement (-${rule.require[0]}), pas par le pipeline.`))
  for (const b of boundParam(cmd, rule.read ?? [])) {
    const values = constants(b.el)
    if (values) for (const v of values) checkReadPath(v, label, ctx, draft)
  }
  if (resolvedName === 'rename-item') {
    const newName = constants(boundParam(cmd, ['NewName'])[0]?.el)
    if (!newName || newName.some((n) => /[\\/:]/.test(n))) draft.reasons.push(block('dynamic-path', 'Rename-Item : -NewName doit être un simple nom de fichier constant.'))
  }

  const scanning = (rule.scan ?? []).length > 0 && boundParam(cmd, rule.scan ?? []).length > 0
  if (scanning) draft.sensitive = true
  for (const b of boundParam(cmd, rule.host ?? [])) {
    const values = constants(b.el)
    if (!values) {
      if (scanning) draft.reasons.push(floor('dynamic-target', `${label} : la cible n’est pas une constante, elle ne peut pas être vérifiée.`))
      else if (writing) draft.reasons.push(warn('dynamic-target', `${label} : la cible est calculée, vérifie-la avant de confirmer.`))
      continue
    }
    for (const v of values) {
      const host = b.name.toLowerCase() === 'uri' ? hostFromUrl(v) : isSingleHost(v) ? v.toLowerCase() : null
      if (!host) draft.reasons.push(floor('bad-target', `${label} : « ${v} » n’est pas ${b.name.toLowerCase() === 'uri' ? 'une URL http(s)' : 'un hôte unique'}.`))
      else if (scanning) checkScanHost(host, label, ctx, draft)
      else draft.network.push(host)
    }
  }
  if (scanning && boundParam(cmd, rule.host ?? []).length === 0) draft.reasons.push(floor('dynamic-target', `${label} : indique la cible avec -ComputerName.`))
  // Start-Process débloqué : il ne doit quand même jamais lancer un interpréteur interdit ni un script.
  if (resolvedName === 'start-process') {
    const programs = constants(boundParam(cmd, ['FilePath'])[0]?.el)
    if (!programs) draft.reasons.push(block('dynamic-args', 'Start-Process : le programme à lancer doit être une constante.'))
    else
      for (const program of programs) {
        const { key, ext } = appKey(program)
        if (APPS.get(key)?.level === 'forbidden' || SCRIPT_HOST_EXTENSIONS.has(ext)) draft.reasons.push(block('forbidden', `Start-Process : « ${program} » est un interpréteur ou un script, interdit même par ce détour.`))
      }
    if (boundParam(cmd, ['Verb']).length > 0) draft.reasons.push(warn('elevation', 'Start-Process -Verb peut demander une élévation de privilèges.'))
  }
  if (boundParam(cmd, ['InFile', 'Body', 'Form']).length > 0) draft.reasons.push(warn('web-upload', `${label} envoie des données ou un fichier au serveur.`))
  const method = constants(boundParam(cmd, ['Method'])[0]?.el)
  if (method && method.some((m) => !/^(get|head|options|default)$/i.test(m))) draft.reasons.push(warn('web-method', `${label} : la méthode ${method.join(', ')} envoie ou modifie des données sur le serveur.`))
}

function evaluateCommand(cmd: AnalyzedCommand, ctx: PolicyContext, draft: Draft): CommandFinding {
  const kind = (['Cmdlet', 'Function', 'Application', 'ExternalScript', 'Alias', 'NotFound', 'Dynamic'].includes(cmd.kind) ? cmd.kind : 'Other') as CommandKind
  const finding: CommandFinding = { name: cmd.name ?? cmd.text.slice(0, 60), resolved: cmd.resolved, kind, source: cmd.source, level: 'denied', note: '' }
  const refuse = (code: string, message: string, note: string, hard = false, extra: Pick<PolicyReason, 'plain' | 'subject'> = {}): CommandFinding => {
    draft.reasons.push({ ...(hard ? floor(code, message) : block(code, message)), ...extra })
    // En politique souple, un refus qui n'est pas un plancher devient « sensible » (à valider) au lieu de « refusé ».
    return { ...finding, level: hard || !ctx.soft ? 'denied' : 'sensitive', note }
  }
  if (!cmd.name) return refuse('dynamic-command', `Commande calculée à l’exécution (« ${cmd.text.slice(0, 80)} ») : elle ne peut pas être vérifiée.`, 'commande dynamique')
  const label = cmd.resolved ?? cmd.name
  if (cmd.op === 'Dot') return refuse('dot-source', `« ${cmd.name} » : le chargement de script (point-source) est refusé.`, 'script chargé')
  if (/[\\/]/.test(cmd.name) || kind === 'ExternalScript') return refuse('path-invocation', `« ${cmd.name} » : lancer un programme ou un script par son chemin est refusé.`, 'programme désigné par chemin')
  if (kind === 'NotFound') return refuse('not-found', `« ${cmd.name} » n’est ni installé sur cette machine ni une commande PowerShell.`, 'introuvable')
  if (kind === 'Other' || kind === 'Alias') return refuse('not-allowlisted', `« ${cmd.name} » : type de commande non pris en charge.`, 'hors liste blanche')

  const isApp = kind === 'Application'
  const { key, ext } = isApp ? appKey(cmd.source ?? cmd.resolved ?? cmd.name) : { key: label.toLowerCase(), ext: '' }
  if (isApp && SCRIPT_HOST_EXTENSIONS.has(ext)) return refuse('script-host', `« ${cmd.name} » est un script (${ext}) : il lancerait un interpréteur.`, 'script')

  const rule = isApp ? APPS.get(key) : CMDLETS.get(key)
  const custom = ctx.custom.find((c) => c.name.toLowerCase() === key)
  const unlocked = ctx.unlocked.some((u) => u.toLowerCase() === key)

  if (rule?.level === 'forbidden') return refuse('forbidden', `${label} est interdit : ${rule.note ?? rule.category}.`, `interdit · ${rule.category}`, FLOOR_CATEGORIES.has(rule.category))
  if (rule?.level === 'destructive' && !unlocked)
    return refuse('destructive', `${label} est une commande destructrice (${rule.note ?? rule.category}), refusée par défaut. Tu peux la débloquer dans Réglages › Liste blanche.`, `destructif · ${rule.category}`, true, { plain: `${label} est une commande destructrice (${rule.note ?? rule.category}), refusée par défaut.`, subject: key })
  if (!rule && !custom) return refuse('not-allowlisted', `${label} n’est pas dans la liste blanche. Tu peux l’ajouter dans Réglages › Liste blanche.`, 'hors liste blanche', false, { plain: `${label} n’est pas dans la liste blanche.`, subject: key })

  let level: RiskLevel = rule ? (rule.level === 'read' ? 'read' : 'sensitive') : custom?.level === 'read' ? 'read' : 'sensitive'
  const before = draft.reasons.length
  const wasSensitive = draft.sensitive
  draft.sensitive = false

  if (rule?.level === 'destructive') draft.reasons.push(warn('unlocked', `${label} est une commande destructrice que tu as débloquée : ${rule.note ?? ''}.`))
  if (!rule && custom) draft.reasons.push(info('custom', `${label} vient de ta liste blanche personnelle : ses arguments ne sont pas contrôlés.`))
  if (cmd.alias && /^(curl|wget)$/i.test(cmd.name)) draft.reasons.push(warn('alias', `Dans PowerShell 5.1, « ${cmd.name} » est un alias d’Invoke-WebRequest. Pour le vrai curl, écris curl.exe.`))

  if (isApp) {
    const appRule = APPS.get(key)
    if (appRule?.system && !isInside(cmd.source ?? '', `${ctx.systemRoot}\\System32`))
      draft.reasons.push(block('app-location', `${cmd.name} : l’exécutable trouvé (${cmd.source ?? 'inconnu'}) n’est pas celui de Windows.`))
    const argv = appArgv(cmd)
    if (!argv) draft.reasons.push(block('dynamic-args', `${cmd.name} : ses arguments doivent être des constantes pour être vérifiés.`))
    else if (appRule?.args) {
      const result = appRule.args(argv)
      draft.reasons.push(...result.reasons)
      if (result.level) level = result.level
      if (result.needsUnlock) {
        if (unlocked) draft.reasons.push(warn('unlocked', `${cmd.name} : ${result.needsUnlock} (commande que tu as débloquée).`))
        else draft.reasons.push({ ...floor('destructive', `${cmd.name} : ${result.needsUnlock}, refusé par défaut. Tu peux débloquer « ${key} » dans Réglages › Liste blanche.`), plain: `${cmd.name} : ${result.needsUnlock}, refusé par défaut.`, subject: key })
      }
      for (const host of result.hosts ?? []) draft.network.push(host)
      for (const host of result.scanHosts ?? []) checkScanHost(host, cmd.name, ctx, draft)
      for (const file of result.writes ?? []) checkWritePath(file, `${cmd.name} (fichier de sortie)`, ctx, draft)
    }
    if (argv?.some((a) => /^[\\/]{2}/.test(a))) draft.reasons.push(floor('unc-path', `${cmd.name} : les chemins réseau sont refusés.`))
  } else if (rule) {
    evaluateCmdlet(cmd, rule as CmdRule, label, ctx, draft)
  } else if (cmd.elements.some((el) => el.k === 'b')) {
    draft.reasons.push(block('scriptblock-arg', `${label} : cette commande ne doit pas recevoir de bloc de script.`))
  }

  if (draft.sensitive) level = 'sensitive'
  draft.sensitive = wasSensitive || level === 'sensitive'
  const slice = draft.reasons.slice(before)
  // Un plancher (ou la politique stricte) refuse ; en souple, un simple refus de liste blanche passe en « sensible ».
  if (slice.some((r) => r.severity === 'block' && (r.floor === true || !ctx.soft))) level = 'denied'
  else if (ctx.soft && slice.some((r) => r.severity === 'block')) level = 'sensitive'
  const note = rule ? `${rule.category}${rule.note ? ` · ${rule.note}` : ''}` : 'liste personnelle'
  return { ...finding, level, note }
}

export function evaluate(analysis: Analysis, ctx: PolicyContext): Verdict {
  const draft: Draft = { reasons: [], writes: [], network: [], sensitive: false }
  if (!analysis.ok) {
    const first = analysis.errors[0] ?? 'erreur inconnue'
    draft.reasons.push(floor('syntax', `Erreur de syntaxe PowerShell : ${first}`))
    return { level: 'denied', reasons: draft.reasons, commands: [], writes: [], network: [] }
  }

  for (const node of analysis.nodes) {
    if (!ALLOWED_NODES.has(node)) draft.reasons.push(block('construct', `Construction non autorisée : ${NODE_LABELS[node] ?? node}.`))
  }

  for (const type of analysis.types) {
    if (!SAFE_TYPES.has(normType(type))) draft.reasons.push(block('type', `Le type [${type}] n’est pas autorisé : seuls les types de base le sont.`))
  }
  for (const m of analysis.members) {
    const member = m.member?.toLowerCase() ?? null
    if (m.static) {
      const allowed = m.type ? STATIC_MEMBERS[normType(m.type)] : undefined
      if (!member || !allowed || (allowed !== '*' && !allowed.has(member)))
        draft.reasons.push(block('static-member', `L’accès statique [${m.type ?? '?'}]::${m.member ?? '?'} n’est pas autorisé.`))
    } else if (m.call && (!member || !INSTANCE_METHODS.has(member))) {
      draft.reasons.push(block('method-call', `L’appel de méthode .${m.member ?? '(calculée)'}() n’est pas autorisé : il échapperait à la liste blanche.`))
    }
  }

  for (const v of analysis.variables) {
    const name = v.name.toLowerCase()
    const drive = v.drive?.toLowerCase() ?? null
    if (FORBIDDEN_VARIABLES.has(name)) draft.reasons.push(block('variable', `La variable $${v.name} est réservée au moteur.`))
    else if (drive === 'env') {
      if (v.assigned) draft.reasons.push(block('env-assign', `Modifier $${v.name} est refusé : cela pourrait changer le programme réellement lancé.`))
    } else if (drive !== null && !VARIABLE_SCOPES.has(drive)) {
      draft.reasons.push(block('drive-variable', `La variable \${${v.name}} lit ou écrit directement dans un lecteur PowerShell : refusé.`))
    }
  }

  // « (Get-Item x).IsReadOnly = $true » modifie un fichier sans passer par une commande d'écriture.
  if (analysis.assignTargets.length > 0)
    draft.reasons.push(block('member-assign', 'Affecter une propriété ou un élément d’objet est refusé : cela peut modifier le système sans passer par une commande contrôlée.'))

  for (const r of analysis.redirections) {
    const target = r.target
    if (target.k === 'v' && target.n?.toLowerCase() === 'null') continue
    const values = constants(target)
    if (!values) {
      draft.reasons.push(block('dynamic-path', 'Redirection vers un fichier calculé : le chemin ne peut pas être vérifié.'))
      continue
    }
    draft.sensitive = true
    for (const v of values) checkWritePath(v, 'Redirection', ctx, draft)
  }

  const commands = analysis.commands.map((cmd) => evaluateCommand(cmd, ctx, draft))

  const seen = new Set<string>()
  const deduped = draft.reasons.filter((r) => {
    const key = `${r.code}|${r.message}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  // Politique souple : la liste blanche est désactivée. Les refus qui ne sont pas des planchers deviennent des
  // avertissements (à lire avant de valider) au lieu de bloquer ; les planchers refusent toujours.
  const relaxed = ctx.soft && deduped.some((r) => r.severity === 'block' && r.floor !== true)
  const reasons = ctx.soft
    ? deduped.map((r) => (r.severity === 'block' && r.floor !== true ? { ...r, severity: 'warn' as const } : r))
    : deduped
  const blocked = reasons.some((r) => r.severity === 'block')
  const level: RiskLevel = blocked ? 'denied' : draft.sensitive || relaxed || commands.some((c) => c.level === 'sensitive') ? 'sensitive' : 'read'
  return { level, reasons, commands, writes: [...new Set(draft.writes)], network: [...new Set(draft.network)] }
}

/** Modules à charger avant de passer en mode contraint (les modules de fonctions ne s'y chargent pas seuls). */
export function modulesToPreload(analysis: Analysis): string[] {
  const names = new Set<string>()
  for (const cmd of analysis.commands) {
    if (cmd.kind === 'Function' && cmd.module && /^[A-Za-z0-9._-]{1,80}$/.test(cmd.module)) names.add(cmd.module)
  }
  return [...names]
}
