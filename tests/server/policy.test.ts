import { describe, expect, it } from 'vitest'
import { curlArgs, nmapArgs } from '../../server/engine/catalog.ts'
import { classifyPath, hostFromUrl, hostInScope, isInside, isLoopback, isSingleHost } from '../../server/engine/paths.ts'
import { evaluate, modulesToPreload } from '../../server/engine/policy.ts'
import { CONFIG_CHECKS } from '../../server/audits/modules/local.ts'
import { CASES } from './cases.ts'
import { HOME, context, fixture } from './helpers.ts'

describe('politique : cas enregistrés avec le vrai parseur de PowerShell', () => {
  for (const c of CASES) {
    it(`${c.level.padEnd(9)} ${c.command}  (${c.why})`, () => {
      const verdict = evaluate(fixture(c.command), context())
      expect(verdict.level, verdict.reasons.map((r) => `${r.code}: ${r.message}`).join('\n')).toBe(c.level)
      if (c.code) expect(verdict.reasons.map((r) => r.code)).toContain(c.code)
      if (c.level !== 'denied') expect(verdict.reasons.filter((r) => r.severity === 'block')).toEqual([])
    })
  }

  it('refuse par défaut : aucun cas refusé ne délivre un niveau exécutable', () => {
    const denied = CASES.filter((c) => c.level === 'denied')
    expect(denied.length).toBeGreaterThan(25)
    for (const c of denied) expect(evaluate(fixture(c.command), context()).level).toBe('denied')
  })
})

describe('politique souple : liste blanche désactivée', () => {
  it('un refus de liste blanche (interpréteur) devient sensible, à valider', () => {
    const commande = 'iex (Get-Content x.ps1 -Raw)'
    expect(evaluate(fixture(commande), context()).level).toBe('denied')
    const verdict = evaluate(fixture(commande), context({ soft: true }))
    expect(verdict.level).toBe('sensitive')
    // Plus aucun refus bloquant : le refus de liste blanche est conservé, mais en avertissement à lire avant de valider.
    expect(verdict.reasons.filter((r) => r.severity === 'block')).toEqual([])
    expect(verdict.reasons.some((r) => r.code === 'forbidden' && r.severity === 'warn')).toBe(true)
  })

  it('les planchers refusent toujours : destruction et cible hors périmètre', () => {
    expect(evaluate(fixture('Remove-Item notes.txt'), context({ soft: true })).level).toBe('denied')
    expect(evaluate(fixture('nmap -Pn -sV --top-ports 100 labo.test'), context({ soft: true, targets: [] })).level).toBe('denied')
  })

  it('ne change rien à une commande déjà autorisée', () => {
    const lecture = CASES.find((c) => c.level === 'read')
    expect(lecture).toBeDefined()
    if (lecture) expect(evaluate(fixture(lecture.command), context({ soft: true })).level).toBe('read')
  })
})

describe('politique : réglages de l’utilisateur', () => {
  it('une commande destructrice débloquée devient sensible, dans le périmètre seulement', () => {
    const unlocked = context({ unlocked: ['remove-item'] })
    const inScope = evaluate(fixture('Remove-Item notes.txt'), unlocked)
    expect(inScope.level).toBe('sensitive')
    expect(inScope.writes).toEqual([`${HOME}\\Bureau\\notes.txt`])
    expect(inScope.reasons.map((r) => r.code)).toContain('unlocked')

    const outside = evaluate(fixture('Get-ChildItem; Remove-Item -Recurse C:\\'), unlocked)
    expect(outside.level).toBe('denied')
    expect(outside.reasons.map((r) => r.code)).toContain('out-of-scope')
  })

  it('Start-Process débloqué lance un programme, jamais un interpréteur', () => {
    const unlocked = context({ unlocked: ['start-process'] })
    expect(evaluate(fixture('Start-Process calc.exe'), unlocked).level).toBe('sensitive')
    const detour = evaluate(fixture('Start-Process powershell -ArgumentList "-Command Get-Date"'), unlocked)
    expect(detour.level).toBe('denied')
    expect(detour.reasons.map((r) => r.code)).toContain('forbidden')
  })

  it('une commande interdite reste refusée même ajoutée à la liste personnelle', () => {
    const verdict = evaluate(fixture('iex (Get-Content x.ps1 -Raw)'), context({ custom: [{ name: 'Invoke-Expression', level: 'read' }], unlocked: ['invoke-expression'] }))
    expect(verdict.level).toBe('denied')
    expect(verdict.reasons.map((r) => r.code)).toContain('forbidden')
  })

  it('sans cible déclarée, tout test de port vers l’extérieur est refusé', () => {
    const verdict = evaluate(fixture('nmap -Pn -sV --top-ports 100 labo.test'), context({ targets: [] }))
    expect(verdict.level).toBe('denied')
    expect(verdict.reasons.map((r) => r.code)).toContain('target-out-of-scope')
  })

  it('un outil système trouvé ailleurs que dans System32 est refusé', () => {
    const analysis = fixture('whoami /all')
    const moved = { ...analysis, commands: analysis.commands.map((c) => ({ ...c, source: 'C:\\Outils\\whoami.exe' })) }
    const verdict = evaluate(moved, context())
    expect(verdict.level).toBe('denied')
    expect(verdict.reasons.map((r) => r.code)).toContain('app-location')
  })

  it('écrit les chemins résolus et les hôtes contactés dans le verdict', () => {
    expect(evaluate(fixture('Get-Content notes.txt | Out-File copie.txt'), context()).writes).toEqual([`${HOME}\\Bureau\\copie.txt`])
    expect(evaluate(fixture('curl.exe -sI https://example.org'), context()).network).toEqual(['example.org'])
  })

  it('les modules de fonctions sont chargés avant le mode contraint', () => {
    expect(modulesToPreload(fixture('Get-NetTCPConnection -State Listen | Select-Object LocalAddress, LocalPort'))).toEqual(['NetTCPIP'])
    expect(modulesToPreload(fixture('whoami /all'))).toEqual([])
  })
})

describe('audit de configuration : ses commandes fixes passent par la même politique', () => {
  for (const check of CONFIG_CHECKS) {
    it(`lecture : ${check.label}`, () => {
      const verdict = evaluate(fixture(check.command), context())
      expect(verdict.level, verdict.reasons.map((r) => r.message).join('\n')).toBe('read')
    })
  }
})

describe('périmètre des chemins', () => {
  const ctx = { cwd: `${HOME}\\Bureau`, roots: [HOME], home: HOME, realpath: () => null }

  it('résout les chemins relatifs, le tilde et les remontées', () => {
    expect(classifyPath('notes.txt', ctx)).toMatchObject({ kind: 'file', absolute: `${HOME}\\Bureau\\notes.txt`, inScope: true })
    expect(classifyPath('~\\Documents\\a.txt', ctx)).toMatchObject({ absolute: `${HOME}\\Documents\\a.txt`, inScope: true })
    expect(classifyPath('..\\..\\..\\Windows\\b.txt', ctx)).toMatchObject({ absolute: 'C:\\Windows\\b.txt', inScope: false })
    expect(classifyPath('C:\\Users\\essai-bis\\x', ctx).inScope).toBe(false)
  })

  it('distingue les chemins réseau et les lecteurs PowerShell', () => {
    expect(classifyPath('\\\\serveur\\partage\\x', ctx).kind).toBe('unc')
    expect(classifyPath('\\\\?\\C:\\x', ctx).kind).toBe('unc')
    expect(classifyPath('HKLM:\\SOFTWARE\\x', ctx).kind).toBe('provider')
    expect(classifyPath('Env:PATH', ctx).kind).toBe('provider')
    expect(classifyPath('C:\\x', ctx).kind).toBe('file')
  })

  it('suit les jonctions : un lien du périmètre qui pointe dehors est hors périmètre', () => {
    const linked = { ...ctx, realpath: (p: string) => (p.toLowerCase() === `${HOME}\\lien`.toLowerCase() ? 'D:\\Ailleurs' : p.toLowerCase() === HOME.toLowerCase() ? HOME : null) }
    expect(classifyPath(`${HOME}\\lien\\secret.txt`, linked).inScope).toBe(false)
    expect(classifyPath(`${HOME}\\normal.txt`, linked).inScope).toBe(true)
  })

  it('compare sans tenir compte de la casse', () => {
    expect(isInside('c:\\users\\ESSAI\\x', HOME)).toBe(true)
    expect(isInside(HOME, HOME)).toBe(true)
    expect(isInside('C:\\Users', HOME)).toBe(false)
  })
})

describe('périmètre réseau', () => {
  const targets = [
    { id: 'a', host: 'labo.test', note: '', includeSubdomains: true, attestedAt: '' },
    { id: 'b', host: 'exact.test', note: '', includeSubdomains: false, attestedAt: '' },
  ]

  it('accepte toujours la machine locale', () => {
    for (const h of ['localhost', '127.0.0.1', '127.8.9.10', '::1', '[::1]']) expect(isLoopback(h)).toBe(true)
    expect(isLoopback('128.0.0.1')).toBe(false)
    expect(hostInScope('LOCALHOST', [])).toBe(true)
  })

  it('n’accepte les sous-domaines que si la cible le prévoit', () => {
    expect(hostInScope('labo.test', targets)).toBe(true)
    expect(hostInScope('app.labo.test', targets)).toBe(true)
    expect(hostInScope('faux-labo.test', targets)).toBe(false)
    expect(hostInScope('labo.test.evil.org', targets)).toBe(false)
    expect(hostInScope('sous.exact.test', targets)).toBe(false)
    expect(hostInScope('example.org', targets)).toBe(false)
  })

  it('reconnaît un hôte unique et extrait l’hôte d’une URL', () => {
    expect(isSingleHost('exemple.fr')).toBe(true)
    expect(isSingleHost('10.0.0.5')).toBe(true)
    expect(isSingleHost('10.0.0.0/24')).toBe(false)
    expect(isSingleHost('10.0.0.1-50')).toBe(false)
    expect(isSingleHost('300.1.1.1')).toBe(false)
    expect(isSingleHost('*.exemple.fr')).toBe(false)
    expect(hostFromUrl('https://Exemple.FR:8443/chemin')).toBe('exemple.fr')
    expect(hostFromUrl('exemple.fr/x')).toBe('exemple.fr')
    expect(hostFromUrl('ftp://exemple.fr')).toBeNull()
    expect(hostFromUrl('file:///C:/x')).toBeNull()
    expect(hostFromUrl('https://a=b/')).toBeNull()
  })
})

describe('validation des arguments de nmap et curl', () => {
  const codes = (r: { reasons: { code: string; message: string }[] }): string[] => r.reasons.map((x) => x.message)

  it('nmap : découverte autorisée sur une cible unique', () => {
    const ok = nmapArgs(['-Pn', '-sV', '--top-ports', '100', 'labo.test'])
    expect(ok.reasons).toEqual([])
    expect(ok.scanHosts).toEqual(['labo.test'])
    expect(nmapArgs(['-p80,443', '--script=http-headers', 'labo.test']).reasons).toEqual([])
    expect(nmapArgs(['--version']).level).toBe('read')
  })

  it('nmap : refuse l’évasion, les scripts offensifs, les cibles multiples et les sorties fichier', () => {
    for (const argv of [
      ['-D', 'RND:10', 'labo.test'],
      ['-sI', 'zombie.test', 'labo.test'],
      ['-f', 'labo.test'],
      ['--spoof-mac', '0', 'labo.test'],
      ['-iR', '100'],
      ['-iL', 'cibles.txt'],
      ['-oN', 'sortie.txt', 'labo.test'],
      ['--script', 'vuln,exploit', 'labo.test'],
      ['--script=http-brute', 'labo.test'],
      ['-T5', 'labo.test'],
      ['labo.test', 'autre.test'],
      ['10.0.0.0/8'],
      ['--top-ports', '65535', 'labo.test'],
      [],
    ])
      expect(codes(nmapArgs(argv)).length, argv.join(' ')).toBeGreaterThan(0)
  })

  it('nmap --script : une liste blanche élément par élément, les catégories default et version et des scripts de lecture nommés', () => {
    const raisons = (valeur: string) => nmapArgs(['--script', valeur, 'labo.test']).reasons
    for (const valeur of ['default', 'version', 'ssl-enum-ciphers', 'http-title,http-headers', 'banner,ssh-hostkey,ssh2-enum-algos', 'ssl-cert', 'http-methods', 'http-server-header', 'default,version'])
      expect(raisons(valeur), valeur).toEqual([])
    expect(nmapArgs(['--script=http-title,http-headers', 'labo.test']).reasons).toEqual([])
    expect(nmapArgs(['--script', 'default', 'labo.test']).level).toBe('sensitive')
    // Une catégorie s'étend à tous ses scripts : safe et discovery en ont de diffusion, d'intrusifs ou qui écrivent à un tiers.
    for (const valeur of [
      '*', 'all', 'vuln', 'safe', 'discovery', 'intrusive', 'external', 'broadcast', 'http-*', 'ssl-*', 'default,vuln', 'http-slowloris', 'http-brute', 'smb-vuln-ms17-010',
      './x.nse', 'http-title.nse', 'C:\\scripts\\x.nse', 'scripts/', 'not intrusive', 'default and safe', 'default or vuln', '(default)', '+http-title', 'DEFAULT', 'Http-Title',
      'default,', ',default', 'default,,version', ' default', '',
    ])
      expect(raisons(valeur).map((r) => r.code), JSON.stringify(valeur)).toEqual(['app-args'])
    // Le refus dit ce qui est accepté.
    const message = raisons('vuln')[0]?.message ?? ''
    expect(message).toContain('« vuln » est refusé')
    expect(message).toContain('catégories default et version')
    for (const nom of ['banner', 'http-headers', 'http-title', 'ssl-cert', 'ssl-enum-ciphers']) expect(message).toContain(nom)
    // --script-args et les autres options --script-* restent refusées, sous les deux formes, même avec une valeur courte
    // (newtargets ajouterait des cibles hors de la ligne de commande).
    for (const argv of [
      ['--script', 'http-title', '--script-args', 'newtargets', 'labo.test'],
      ['--script', 'http-title', '--script-args=newtargets', 'labo.test'],
      ['--script', 'http-title', '--script-args', 'http.useragent=x', 'labo.test'],
      ['--script', 'http-title', '--script-args=http.useragent=x', 'labo.test'],
      ['--script-args-file', 'args.txt', 'labo.test'],
      ['--script-help', 'default'],
      ['--script-trace', 'labo.test'],
      ['--script-updatedb'],
    ])
      expect(codes(nmapArgs(argv)).length, argv.join(' ')).toBeGreaterThan(0)
  })

  it('curl : lecture seulement', () => {
    expect(curlArgs(['-sI', 'https://exemple.fr']).reasons).toEqual([])
    expect(curlArgs(['-s', '-o', 'page.html', 'https://exemple.fr']).writes).toEqual(['page.html'])
    expect(curlArgs(['-X', 'OPTIONS', 'https://exemple.fr']).reasons).toEqual([])
    for (const argv of [['-d', 'a=b', 'https://exemple.fr'], ['-X', 'DELETE', 'https://exemple.fr'], ['-T', 'secret.txt', 'https://exemple.fr'], ['-x', 'http://proxy', 'https://exemple.fr'], ['file:///C:/Windows/win.ini'], ['-K', 'config'], []])
      expect(codes(curlArgs(argv)).length, argv.join(' ')).toBeGreaterThan(0)
  })
})
