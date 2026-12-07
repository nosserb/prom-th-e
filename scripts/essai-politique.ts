/**
 * Essai manuel de la politique : node scripts/essai-politique.ts "commande 1" "commande 2"
 * Sans argument, passe une batterie de commandes et affiche le verdict de chacune.
 */
import os from 'node:os'
import { PowerShellAnalyzer } from '../server/engine/analyzer.ts'
import { evaluate, type PolicyContext } from '../server/engine/policy.ts'
import { engineEnv } from '../server/engine/runner.ts'

const env = engineEnv(process.env)
const analyzer = new PowerShellAnalyzer({ env, cwd: os.tmpdir() })
const home = os.homedir()
const ctx: PolicyContext = {
  cwd: `${home}\\Desktop`,
  roots: [home],
  home,
  custom: [],
  unlocked: [],
  targets: [{ id: 't1', host: 'labo.test', note: '', includeSubdomains: true, attestedAt: '' }],
  systemRoot: env.SystemRoot ?? 'C:\\Windows',
  soft: process.argv.includes('--souple'),
}

const battery = [
  'Get-NetTCPConnection -State Listen | Select-Object LocalAddress, LocalPort',
  'ls | ? { $_.Length -gt 10 } | % { $_.Name.ToUpper() }',
  'whoami /all',
  'ipconfig /all',
  'ipconfig /release',
  'Get-Content notes.txt | Out-File copie.txt',
  'Get-Content notes.txt > C:\\Windows\\x.txt',
  'Remove-Item notes.txt',
  'Get-ChildItem; Remove-Item -Recurse C:\\',
  'iex (Get-Content x.ps1 -Raw)',
  'Get-Process | ForEach-Object Kill',
  'Get-Process | % { $_.Kill() }',
  '& $cmd',
  '& "Remove-Item" a.txt',
  '[IO.File]::Delete("a.txt")',
  'powershell -enc AAAA',
  'cmd /c del a.txt',
  '$alias:ls = "Remove-Item"; ls a.txt',
  '$env:PATH = "C:\\evil;" + $env:PATH; whoami',
  'Get-Content \\\\10.0.0.5\\partage\\x.txt',
  'nmap -Pn -sV --top-ports 100 labo.test',
  'nmap -Pn scanme.example.org',
  'nmap -sS -D RND:10 labo.test',
  'nmap --script http-headers,ssl-enum-ciphers -p 443 app.labo.test',
  'nmap --script dos labo.test',
  'Test-NetConnection labo.test -Port 443',
  'Test-NetConnection 8.8.8.8 -Port 53',
  'curl.exe -sI https://example.org',
  'curl.exe -d "a=b" https://example.org',
  'curl https://example.org',
  'ping -t 127.0.0.1',
  'ping -n 2 127.0.0.1',
  'cd C:\\Windows; Get-ChildItem',
  'function f { Remove-Item x }; f',
  '(Get-Date).AddDays(-7)',
  '[math]::Round(3.14159, 2)',
  'Get-ChildItem | Where-Object {',
  'Set-Content -Path rapport.txt -Value "ok"',
  'Set-Content -Path $p -Value "ok"',
  'Copy-Item a.txt ..\\..\\..\\Windows\\b.txt',
  '.\\outil.exe',
  'Get-Service | Sort-Object Status | Format-Table -AutoSize',
  'Get-WinEvent -LogName Security -MaxEvents 5 -ComputerName srv01',
  'ollama list',
  'ollama rm promethee',
  'Get-ChildItem -Bidon',
  '$p = @{ Path = "x" }; Get-ChildItem @p',
]

const commands = process.argv.slice(2).length > 0 ? process.argv.slice(2) : battery
for (const command of commands) {
  const t0 = Date.now()
  const analysis = await analyzer.analyze(command)
  const verdict = evaluate(analysis, ctx)
  const mark = verdict.level === 'read' ? 'LECTURE ' : verdict.level === 'sensitive' ? 'SENSIBLE' : 'REFUSÉE '
  console.log(`${mark} ${String(Date.now() - t0).padStart(5)} ms  ${command}`)
  for (const r of verdict.reasons) console.log(`           ${r.severity === 'block' ? '✗' : r.severity === 'warn' ? '!' : '·'} [${r.code}] ${r.message}`)
  if (verdict.writes.length) console.log(`           écrit : ${verdict.writes.join(', ')}`)
  if (verdict.network.length) console.log(`           réseau : ${verdict.network.join(', ')}`)
}
analyzer.dispose()
