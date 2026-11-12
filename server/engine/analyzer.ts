/**
 * Analyse d'une commande par le vrai parseur de PowerShell, sans l'exécuter.
 *
 * Un processus PowerShell reste ouvert et ne fait que deux choses : construire l'arbre
 * syntaxique de la commande, et demander à Get-Command ce que chaque nom désigne.
 * Le texte de la commande ne voyage qu'en base64 : il n'est jamais interprété ici.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { analysisSchema, type Analysis } from '../../shared/analysis.ts'
import { AppError } from '../errors.ts'

export interface Analyzer {
  analyze(command: string): Promise<Analysis>
  dispose(): void
}

const L = 'System.Management.Automation.Language.'

/** Script d'analyse. Aucun accent grave ni « ${ » : il est écrit dans un gabarit brut. */
export const ANALYZER_SCRIPT = String.raw`param($id, $b64)
$r = [ordered]@{ ok = $true; errors = @(); nodes = @(); commands = @(); members = @(); types = @(); redirections = @(); variables = @(); assignTargets = @() }
function PrmElem($e) {
  if ($null -eq $e) { return $null }
  $t = $e.GetType().Name
  $raw = [string]$e.Extent.Text
  if ($raw.Length -gt 400) { $raw = $raw.Substring(0, 400) }
  switch ($t) {
    'CommandParameterAst' {
      $o = [ordered]@{ k = 'p'; n = [string]$e.ParameterName; t = $raw }
      if ($e.Argument) { $o.a = PrmElem $e.Argument }
      return $o }
    'StringConstantExpressionAst' { return [ordered]@{ k = 's'; v = [string]$e.Value; t = $raw; bare = ($e.StringConstantType -eq 'BareWord') } }
    'ConstantExpressionAst' { return [ordered]@{ k = 'n'; v = [string]$e.Value; t = $raw } }
    'ExpandableStringExpressionAst' { return [ordered]@{ k = 'x'; t = $raw } }
    'ScriptBlockExpressionAst' { return [ordered]@{ k = 'b' } }
    'VariableExpressionAst' { return [ordered]@{ k = 'v'; n = [string]$e.VariablePath.UserPath; t = $raw; splat = [bool]$e.Splatted } }
    'HashtableAst' { return [ordered]@{ k = 'h' } }
    'ArrayLiteralAst' { return [ordered]@{ k = 'l'; t = $raw; i = @($e.Elements | ForEach-Object { PrmElem $_ }) } }
    default { return [ordered]@{ k = 'e'; t = $t } }
  }
}
try {
  $src = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64))
  $tokens = $null; $errs = $null
  $ast = [@L@Parser]::ParseInput($src, [ref]$tokens, [ref]$errs)
  if ($errs.Count -gt 0) { $r.ok = $false; $r.errors = @($errs | ForEach-Object { [string]$_.Message }) }
  else {
    $all = @($ast.FindAll({ $true }, $true))
    $r.nodes = @($all | ForEach-Object { $_.GetType().Name } | Sort-Object -Unique)
    $assigned = @{}
    foreach ($a in $all) {
      if ($a -is [@L@AssignmentStatementAst]) {
        foreach ($v in @($a.Left.FindAll({ $args[0] -is [@L@VariableExpressionAst] }, $true))) { $assigned[[string]$v.VariablePath.UserPath] = $true }
        $left = $a.Left
        while ($left -is [@L@AttributedExpressionAst]) { $left = $left.Child }
        $targets = @($left)
        if ($left -is [@L@ArrayLiteralAst]) { $targets = @($left.Elements) }
        foreach ($t in $targets) {
          $inner = $t
          while ($inner -is [@L@AttributedExpressionAst]) { $inner = $inner.Child }
          if ($inner -isnot [@L@VariableExpressionAst]) { $r.assignTargets += [string]$inner.GetType().Name }
        }
      }
    }
    foreach ($c in $all) {
      if ($c -is [@L@CommandAst]) {
        $name = $c.GetCommandName()
        $o = [ordered]@{ name = $name; resolved = $null; kind = 'Dynamic'; source = $null; module = $null; alias = $false; op = [string]$c.InvocationOperator; text = [string]$c.Extent.Text; elements = @(); bound = @(); bindErrors = @() }
        $info = $null
        if ($name) {
          $o.kind = 'NotFound'
          $lookup = [System.Management.Automation.WildcardPattern]::Escape($name)
          $info = Get-Command $lookup -ErrorAction SilentlyContinue | Select-Object -First 1
          if ($info -and $info.CommandType -eq 'Alias') {
            $o.alias = $true
            $target = $info.ResolvedCommand
            if (-not $target -and $info.Definition) { $target = Get-Command $info.Definition -ErrorAction SilentlyContinue | Select-Object -First 1 }
            $info = $target
          }
          if ($info) {
            $o.resolved = [string]$info.Name; $o.kind = [string]$info.CommandType
            if ($info.CommandType -eq 'Application' -or $info.CommandType -eq 'ExternalScript') { $o.source = [string]$info.Source }
            else { $o.module = [string]$info.ModuleName }
          }
        }
        $els = @($c.CommandElements)
        if ($els.Count -gt 1) { $o.elements = @($els[1..($els.Count - 1)] | ForEach-Object { PrmElem $_ }) }
        if ($info -and ($info.CommandType -eq 'Cmdlet' -or $info.CommandType -eq 'Function')) {
          try {
            $b = [@L@StaticParameterBinder]::BindCommand($c, $true)
            foreach ($k in @($b.BoundParameters.Keys)) { $o.bound += [ordered]@{ name = [string]$k; el = (PrmElem $b.BoundParameters[$k].Value) } }
            foreach ($k in @($b.BindingExceptions.Keys)) { $o.bindErrors += ([string]$k + ' : ' + [string]$b.BindingExceptions[$k].BindingException.Message) }
          } catch { $o.bindErrors += ('liaison : ' + [string]$_.Exception.Message) }
        }
        $r.commands += $o
      }
      elseif ($c -is [@L@MemberExpressionAst]) {
        $member = $null
        if ($c.Member -is [@L@StringConstantExpressionAst]) { $member = [string]$c.Member.Value }
        $type = $null
        if ($c.Expression -is [@L@TypeExpressionAst]) { $type = [string]$c.Expression.TypeName.FullName }
        $r.members += [ordered]@{ member = $member; call = ($c -is [@L@InvokeMemberExpressionAst]); static = [bool]$c.Static; type = $type }
      }
      elseif ($c -is [@L@TypeExpressionAst]) { $r.types += [string]$c.TypeName.FullName }
      elseif ($c -is [@L@ConvertExpressionAst]) { $r.types += [string]$c.Type.TypeName.FullName }
      elseif ($c -is [@L@TypeConstraintAst]) { $r.types += [string]$c.TypeName.FullName }
      elseif ($c -is [@L@FileRedirectionAst]) { $r.redirections += [ordered]@{ target = (PrmElem $c.Location); append = [bool]$c.Append; stream = [string]$c.FromStream } }
      elseif ($c -is [@L@VariableExpressionAst]) {
        $vp = $c.VariablePath
        $drive = $null
        if ($vp.IsDriveQualified) { $drive = [string]$vp.DriveName }
        $r.variables += [ordered]@{ name = [string]$vp.UserPath; drive = $drive; assigned = $assigned.ContainsKey([string]$vp.UserPath); splat = [bool]$c.Splatted }
      }
    }
    $r.types = @($r.types | Sort-Object -Unique)
  }
} catch { $r.ok = $false; $r.errors = @('ANALYSE ' + [string]$_.Exception.Message) }
$json = $r | ConvertTo-Json -Depth 10 -Compress
[Console]::Out.WriteLine('PRM|' + $id + '|' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)))
`.replaceAll('@L@', L)

const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64')

export interface AnalyzerOptions {
  env: NodeJS.ProcessEnv
  cwd: string
  timeoutMs?: number
  executable?: string
}

/** Analyseur réel : garde un processus PowerShell ouvert, les demandes passent une par une. */
export class PowerShellAnalyzer implements Analyzer {
  private child: ChildProcessWithoutNullStreams | null = null
  private buffer = ''
  private waiting: { id: string; resolve: (line: string) => void; reject: (err: Error) => void } | null = null
  private chain: Promise<unknown> = Promise.resolve()
  private readonly options: AnalyzerOptions

  constructor(options: AnalyzerOptions) {
    this.options = options
  }

  analyze(command: string): Promise<Analysis> {
    const next = this.chain.then(() => this.request(command))
    this.chain = next.catch(() => undefined)
    return next
  }

  dispose(): void {
    this.child?.kill()
    this.child = null
  }

  private start(): ChildProcessWithoutNullStreams {
    const child = spawn(this.options.executable ?? 'powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '-'], {
      cwd: this.options.cwd,
      env: this.options.env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => this.onData(chunk))
    child.stderr.resume()
    const fail = (message: string): void => {
      if (this.child === child) this.child = null
      this.waiting?.reject(new AppError('analyzer_down', 503, message))
      this.waiting = null
    }
    child.on('error', (err) => fail(`PowerShell est introuvable : ${err.message}`))
    child.on('exit', () => fail('Le processus d’analyse s’est arrêté.'))
    child.stdin.on('error', () => undefined)
    child.stdin.write(`$global:PrmA = [scriptblock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64(ANALYZER_SCRIPT)}')))\n`)
    this.buffer = ''
    return child
  }

  private onData(chunk: string): void {
    this.buffer += chunk
    let index = this.buffer.indexOf('\n')
    while (index >= 0) {
      const line = this.buffer.slice(0, index).trim()
      this.buffer = this.buffer.slice(index + 1)
      const w = this.waiting
      if (w && line.startsWith(`PRM|${w.id}|`)) {
        this.waiting = null
        w.resolve(line.slice(w.id.length + 5))
      }
      index = this.buffer.indexOf('\n')
    }
  }

  private async request(command: string): Promise<Analysis> {
    if (!this.child) this.child = this.start()
    const child = this.child
    const id = randomBytes(8).toString('hex')
    const timeoutMs = this.options.timeoutMs ?? 25_000
    const line = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting = null
        child.kill()
        if (this.child === child) this.child = null
        reject(new AppError('analyzer_timeout', 504, 'L’analyse de la commande a dépassé le délai.'))
      }, timeoutMs)
      this.waiting = {
        id,
        resolve: (value) => { clearTimeout(timer); resolve(value) },
        reject: (err) => { clearTimeout(timer); reject(err) },
      }
      child.stdin.write(`& $global:PrmA '${id}' '${b64(command)}'\n`)
    })
    let raw: unknown
    try {
      raw = JSON.parse(Buffer.from(line, 'base64').toString('utf8'))
    } catch {
      throw new AppError('analyzer_output', 502, 'Réponse illisible de l’analyseur PowerShell.')
    }
    const parsed = analysisSchema.safeParse(raw)
    if (!parsed.success) throw new AppError('analyzer_output', 502, 'Réponse inattendue de l’analyseur PowerShell.')
    return parsed.data
  }
}
