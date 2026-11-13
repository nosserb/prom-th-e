/** Palette de commandes de la TUI, filtrée au clavier. */
import { useMemo, useState, type KeyboardEvent } from 'react'
import { cx } from '@/lib/format.ts'
import { COMMANDS } from '../data.ts'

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
