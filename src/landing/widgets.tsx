/** Éléments interactifs de la présentation : validation de la TUI, banc d'essai, modes, palette de commandes. */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { cx, fr } from '@/lib/format.ts'
import { BENCH, COMMANDS, MODES, type BenchRow } from './data.ts'

// ------------------------------------------------------------------ Validation d'une commande (TUI)

const OPT_NO = 'Non, et dire à Prométhée quoi faire autrement (Esc)'
/**
 * Trois commandes et ce que la TUI en fait, en politique stricte, sans rien avoir débloqué.
 * Les verdicts et les messages sont ceux que rend le moteur de politique pour ces commandes.
 */
const PERMS = {
  safe: {
    cmd: 'Get-ChildItem .\\logs -Filter *.log',
    why: 'Liste les fichiers .log du dossier logs.',
    prefix: 'get-childitem',
    out: ['    Répertoire : C:\\Users\\toi\\Desktop\\logs', '', 'Mode     LastWriteTime        Length Name', '----     -------------        ------ ----', '-a----   12/11/2026  09:14     48213 auth.log', '-a----   11/11/2026  22:47      9120 ancien.log'],
  },
  write: { cmd: 'Set-Content .\\notes.txt "scan du 12/11"', why: 'Écrit la note dans notes.txt.', prefix: '', out: [] as string[] },
  refused: { cmd: 'Remove-Item .\\logs\\ancien.log', why: 'Supprime l’ancien journal.', prefix: '', out: [] as string[] },
} as const
const REFUSAL = 'Remove-Item est une commande destructrice (supprime des fichiers ou leur contenu), refusée par défaut.'
const REFUSAL_ADVICE = '/permissions autoriser remove-item'

type PermKind = keyof typeof PERMS
type Choice = 'yes' | 'always' | 'no'

export function PermissionDemo() {
  const [kind, setKind] = useState<PermKind>('safe')
  const [selected, setSelected] = useState(0)
  const [choice, setChoice] = useState<Choice | null>(null)
  const [ran, setRan] = useState(false)
  const perm = PERMS[kind]
  const danger = kind === 'write'
  const refused = kind === 'refused'
  const options: readonly (readonly [Choice, string])[] = danger
    ? [['yes', 'Oui'], ['no', OPT_NO]]
    : [['yes', 'Oui'], ['always', `Oui, et ne plus demander pour « ${perm.prefix} » pendant cette session`], ['no', OPT_NO]]

  const reset = (next: PermKind = kind): void => {
    setKind(next)
    setSelected(0)
    setChoice(null)
    setRan(false)
  }
  useEffect(() => {
    if (!choice || choice === 'no') return
    const timer = setTimeout(() => setRan(true), 700)
    return () => clearTimeout(timer)
  }, [choice])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (choice) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setSelected((s) => (s + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      setChoice(options[selected]?.[0] ?? 'no')
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setChoice('no')
    } else if (/^[1-9]$/.test(e.key) && Number(e.key) <= options.length) {
      e.preventDefault()
      setChoice(options[Number(e.key) - 1]?.[0] ?? 'no')
    }
  }

  const state = refused ? 'refus' : !choice ? 'wait' : choice === 'no' ? 'wait' : ran ? 'ok' : 'run'
  return (
    <div className="tui tui-compact">
      <div className="perm-haut" role="group" aria-label="Type de commande">
        <button type="button" className="btn btn-nu btn-s" aria-pressed={kind === 'safe'} onClick={() => reset('safe')}>
          <i style={{ background: 'var(--ok)' }} /> Commande en lecture
        </button>
        <button type="button" className="btn btn-nu btn-s" aria-pressed={kind === 'write'} onClick={() => reset('write')}>
          <i style={{ background: 'var(--alerte)' }} /> Commande qui écrit
        </button>
        <button type="button" className="btn btn-nu btn-s" aria-pressed={kind === 'refused'} onClick={() => reset('refused')}>
          <i style={{ background: 'var(--danger)' }} /> Commande qui supprime
        </button>
        <span className="espace" />
        <button type="button" className="btn btn-nu btn-s" onClick={() => reset()}>
          Recommencer
        </button>
      </div>
      <div className="perm-corps">
        <div className="tui-outil" data-state={state}>
          <div className="tui-outil-tete">
            <span className="tui-pastille">⏺</span> <b>PowerShell</b>
            <span className="tui-dim">(</span>
            {perm.cmd}
            <span className="tui-dim">)</span>
          </div>
          <div className="tui-sortie">
            <span className="tui-dim">⎿</span>
            {refused ? (
              <pre className="tui-pli">
                <b className="tui-rouge">✕ Refusée par la politique</b> : {REFUSAL}
                {'\n'}
                <span className="tui-dim">Pour la permettre : {REFUSAL_ADVICE}</span>
              </pre>
            ) : !choice ? (
              <pre className="tui-dim">En attente de ta validation…</pre>
            ) : choice === 'no' ? (
              <pre style={{ color: 'var(--alerte)' }}>Refusée</pre>
            ) : !ran ? (
              <pre className="tui-dim">Exécution…{choice === 'always' ? '  (autorisée pour la session)' : ''}</pre>
            ) : perm.out.length > 0 ? (
              <pre>{perm.out.join('\n')}</pre>
            ) : (
              <pre className="tui-dim">(aucune sortie)</pre>
            )}
          </div>
        </div>
        {refused ? (
          <div className="tui-dim">Elle ne t’est pas proposée et rien ne s’exécute. Prométhée reçoit la raison du refus, et te dit quoi taper si tu veux la permettre.</div>
        ) : !choice ? (
          <div className={cx('tui-invite', danger && 'danger')} tabIndex={0} role="listbox" aria-label="Veux-tu exécuter cette commande ?" onKeyDown={onKeyDown}>
            <div className={danger ? 'tui-rouge' : 'tui-o'}>
              <b>Exécuter une commande</b>
            </div>
            {'\n'}
            <div>
              {'  '}
              <b>{perm.cmd}</b>
            </div>
            <div className="tui-dim">
              {'  '}
              {perm.why}
            </div>
            {'\n'}
            <div>
              {'  '}
              <b className={danger ? 'tui-alerte' : 'tui-ok'}>{danger ? '▲ sensible' : '● lecture'}</b>
              <span className="tui-dim"> · politique stricte</span>
            </div>
            {danger ? <div className="tui-dim">{'    '}écrit : C:\Users\toi\Desktop\notes.txt</div> : null}
            {danger ? (
              <div className="tui-rouge">
                {'\n  '}
                <b>⚠ Cette commande peut modifier ou supprimer des choses sur ta machine : lis-la bien.</b>
              </div>
            ) : null}
            <div className="tui-question">
              <b>Veux-tu exécuter cette commande ?</b>
            </div>
            {options.map(([value, label], i) => (
              <div key={value} role="option" aria-selected={i === selected} className={cx('tui-choix', 'cliquable', i === selected && 'sel')} onClick={() => setChoice(value)} onMouseEnter={() => setSelected(i)}>
                {i === selected ? '❯' : ' '} {i + 1}. {label}
              </div>
            ))}
          </div>
        ) : (
          <div className="tui-dim">
            {choice === 'no' ? 'Prométhée attend que tu lui dises quoi faire autrement.' : choice === 'always' && ran ? `Les prochaines commandes ${perm.prefix} passeront sans question jusqu’à la fin de la session.` : ''}
          </div>
        )}
      </div>
      {refused ? (
        <p className="perm-aide">Rien à valider ici : choisis une autre commande au-dessus pour essayer les réponses.</p>
      ) : (
        <p className="perm-aide">
          Essaie : clique une option, ou mets le focus sur l’encadré et tape <kbd>1</kbd>, <kbd>2</kbd>, <kbd>3</kbd> ou <kbd>↑</kbd> <kbd>↓</kbd> puis <kbd>Entrée</kbd>.
        </p>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ Banc d'essai

export function BenchChart() {
  const [focus, setFocus] = useState<BenchRow | null>(null)
  return (
    <figure className="banc">
      <div className="banc-tete">
        <h3>Note moyenne sur 3</h3>
        <p>{fr('Moyenne des seeds 42 et 7 quand le modèle a tourné deux fois. Survole une barre pour le détail.')}</p>
      </div>
      <div className="banc-barres" role="list">
        {BENCH.map((row) => (
          <div
            key={row.name}
            className={cx('banc-ligne', row.pick && 'choisi')}
            role="listitem"
            tabIndex={0}
            style={{ '--v': row.score } as CSSProperties}
            aria-label={`${row.name} : ${row.shown} sur 3. ${row.tip.join('. ')}`}
            onPointerEnter={() => setFocus(row)}
            onPointerLeave={() => setFocus(null)}
            onFocus={() => setFocus(row)}
            onBlur={() => setFocus(null)}
          >
            <span className="banc-nom">
              {row.pick ? <small>Prométhée</small> : null}
              {row.name}
            </span>
            <span className="banc-piste">
              <span className="banc-barre" />
              <span className="banc-valeur">{row.shown}</span>
              {focus === row ? (
                <span className="banc-bulle" role="tooltip">
                  <b>{row.name}</b>
                  {row.tip.map((line) => (
                    <span key={line}>{fr(line)}</span>
                  ))}
                </span>
              ) : null}
            </span>
          </div>
        ))}
      </div>
      <div className="banc-axe" aria-hidden="true">
        <span />
        <div>
          {[0, 1, 2, 3].map((n) => (
            <span key={n} style={{ left: `${(n / 3) * 100}%` }}>
              {n}
            </span>
          ))}
        </div>
      </div>
      <p className="banc-pied">{fr('Entre deux seeds, la note d’un même modèle bouge jusqu’à 0,4. RedSage et qwen3.5:4b sont donc à égalité.')}</p>
    </figure>
  )
}

// ------------------------------------------------------------------ Modes de saisie de la TUI

export function ModeSwitcher() {
  const [index, setIndex] = useState(0)
  const [typed, setTyped] = useState(MODES[0]?.example ?? '')
  const [auto, setAuto] = useState(true)
  const root = useRef<HTMLDivElement>(null)
  const visible = useRef(false)
  const mode = MODES[index] ?? MODES[0]

  useEffect(() => {
    const el = root.current
    if (!el || typeof IntersectionObserver !== 'function') return
    const observer = new IntersectionObserver(([entry]) => {
      visible.current = entry?.isIntersecting ?? false
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Défilement automatique tant que tu n'as pas choisi un mode.
  useEffect(() => {
    if (!auto || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const timer = setInterval(() => {
      if (visible.current && !document.hidden) setIndex((i) => (i + 1) % MODES.length)
    }, 4200)
    return () => clearInterval(timer)
  }, [auto])

  useEffect(() => {
    const example = MODES[index]?.example ?? ''
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !visible.current) {
      setTyped(example)
      return
    }
    let n = 0
    setTyped('')
    const timer = setInterval(() => {
      n++
      setTyped(example.slice(0, n))
      if (n >= example.length) clearInterval(timer)
    }, 38)
    return () => clearInterval(timer)
  }, [index])

  if (!mode) return null
  return (
    <div className="carte carte-reflet modes" ref={root}>
      <div className="rangee" role="group" aria-label="Modes de la zone de saisie">
        {MODES.map((m, i) => (
          <button
            key={m.label}
            type="button"
            className="mode-puce"
            style={{ '--c': m.color } as CSSProperties}
            aria-pressed={i === index}
            onClick={() => {
              setAuto(false)
              setIndex(i)
            }}
          >
            <span className="mono">{m.key}</span>
            {m.label}
          </button>
        ))}
      </div>
      <div className="mode-saisie" style={{ '--c': mode.color } as CSSProperties} aria-live="polite">
        <span className="mono">{mode.char}</span>
        <span className="mono">
          {typed}
          <span className="tui-caret" />
        </span>
      </div>
      <p className="t2 mode-texte">{fr(mode.text)}</p>
    </div>
  )
}

// ------------------------------------------------------------------ Palette de commandes de la TUI

export function CommandPalette() {
  const [value, setValue] = useState('/')
  const [selected, setSelected] = useState(0)
  const typed = value.trim().toLowerCase().replace(/^\//, '')
  const items = useMemo(() => COMMANDS.filter(([name, aliases]) => name.slice(1).startsWith(typed) || aliases.some((a) => a.startsWith(typed))), [typed])
  const index = Math.min(selected, Math.max(0, items.length - 1))

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (items.length === 0) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setSelected((index + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length)
    } else if (e.key === 'Tab' && value.trim() !== items[index]?.[0]) {
      e.preventDefault()
      setValue(items[index]?.[0] ?? value)
    }
  }

  return (
    <div className="tui tui-compact palette">
      <label className="tui-saisie">
        <span className="tui-o">
          <b>❯</b>
        </span>
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            setSelected(0)
          }}
          onKeyDown={onKeyDown}
          spellCheck={false}
          autoComplete="off"
          aria-label="Filtrer les commandes de la TUI"
          aria-controls="palette-liste"
        />
      </label>
      <ul id="palette-liste" role="listbox" aria-label="Commandes de la TUI">
        {items.length === 0 ? (
          <li className="tui-dim">Aucune commande ne commence par «&nbsp;{typed}&nbsp;».</li>
        ) : (
          items.map(([name, aliases, text], i) => {
            const alias = typed && !name.slice(1).startsWith(typed) ? aliases.find((a) => a.startsWith(typed)) : undefined
            return (
              <li key={name} role="option" aria-selected={i === index} className={cx(i === index && 'sel')} onMouseEnter={() => setSelected(i)} onClick={() => setValue(name)}>
                <span>{name}</span>
                <span>
                  {text}
                  {alias ? <span className="tui-dim"> ({alias})</span> : null}
                </span>
              </li>
            )
          })
        )}
      </ul>
    </div>
  )
}
