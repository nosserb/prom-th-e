/**
 * θ, la palette des commandes de la TUI (P8 ; MVP 2 θ ; UX 4.9 ; RESP 6). Taper / dans la TUI affiche la liste : ici aussi,
 * filtrée à chaque caractère, par nom ou par alias anglais. Tab ne complète plus (UX 4.9) : Tab quitte le champ.
 * « Essaie » : trois alias (help, log, scope) tapés dans le champ, un caractère par pas de feu, et le vrai filtre fait le
 * reste. Le champ n'est jamais rempli sans geste. Sous `reduce` ou sans IntersectionObserver, l'alias est posé d'un coup.
 * Le champ et la liste sont dans un cadre de TUI : le nom choisi y prend l'accent de la TUI. Champ à 16 px en étroit et au
 * doigt (--t-saisie), 44 px de haut. La liste défile dans sa hauteur ; ↑ et ↓ la parcourent, depuis le champ ou depuis elle.
 */
import '@/styles/presentation/tui.css'
import '@/styles/presentation/tui-detail.css'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Button } from '@/components/Button.tsx'
import { plural } from '@/lib/format.ts'
import { PAS_FEU, useReducedMotion } from '@/lib/mouvement.ts'
import { useSequence } from '@/lib/useSequence.ts'
import { COMMANDS } from '../data.ts'

/** Trois alias anglais et la commande où chacun mène : /aide, /journal, /perimetre. */
const ESSAIS = ['help', 'log', 'scope'] as const

export function CommandPalette() {
  const [value, setValue] = useState('/')
  const [selected, setSelected] = useState(0)
  const [essai, setEssai] = useState<string | null>(null)
  const [parGeste, setParGeste] = useState(false)
  const racine = useRef<HTMLDivElement>(null)
  const liste = useRef<HTMLUListElement>(null)
  const base = useId()
  const reduce = useReducedMotion()
  const anime = !reduce && typeof IntersectionObserver === 'function'

  const typed = value.trim().toLowerCase().replace(/^\//, '')
  const items = useMemo(() => COMMANDS.filter(([name, aliases]) => name.slice(1).startsWith(typed) || aliases.some((a) => a.startsWith(typed))), [typed])
  const index = Math.min(selected, Math.max(0, items.length - 1))

  // Un alias tapé : un caractère par pas de feu. La valeur du champ avance, le filtre réel fait le reste.
  const pas = useMemo(() => (essai ? Array.from(essai, (_, i) => (i === essai.length - 1 ? 0 : PAS_FEU)) : [0]), [essai])
  const { index: tape, etat, jouer } = useSequence(pas, racine)
  useEffect(() => {
    if (!essai) return
    if (etat === 'joue') setValue(`/${essai.slice(0, tape + 1)}`)
    else if (etat === 'fini') {
      setValue(`/${essai}`)
      setEssai(null)
    }
  }, [essai, etat, tape])

  // L'option choisie reste visible dans la liste, sans faire défiler la page.
  useLayoutEffect(() => {
    const ul = liste.current
    const li = ul?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!ul) return
    if (!li) {
      ul.scrollTop = 0
      return
    }
    const haut = li.getBoundingClientRect().top - ul.getBoundingClientRect().top + ul.scrollTop
    if (haut < ul.scrollTop) ul.scrollTop = haut
    else if (haut + li.offsetHeight > ul.scrollTop + ul.clientHeight) ul.scrollTop = haut + li.offsetHeight - ul.clientHeight
  }, [index, items])

  const essayer = (alias: string): void => {
    setParGeste(true)
    setSelected(0)
    if (anime) {
      setValue('/')
      setEssai(alias)
      jouer()
    } else {
      setEssai(null)
      setValue(`/${alias}`)
    }
  }

  const parcourir = (e: KeyboardEvent<HTMLElement>): void => {
    if (items.length === 0) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setSelected((index + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length)
    }
  }
  const actif = items.length > 0 ? `${base}-option-${index}` : undefined

  return (
    <div className="palette-bloc" ref={racine}>
      <div className="palette-essais" role="group" aria-labelledby={`${base}-essaie`}>
        <span id={`${base}-essaie`} className="palette-essais-titre">
          Essaie
        </span>
        {ESSAIS.map((alias) => (
          <Button key={alias} variant="contour" size="s" className="palette-essai" onClick={() => essayer(alias)}>
            {alias}
          </Button>
        ))}
      </div>
      <div className="tui-cadre palette-cadre" data-cadre="tui">
        <label className="tui-boite palette-boite">
          <b className="tui-car" data-mode="demande">
            ❯
          </b>
          <input
            className="palette-champ"
            value={value}
            onChange={(e) => {
              setEssai(null)
              setValue(e.target.value)
              setSelected(0)
            }}
            onKeyDown={parcourir}
            spellCheck={false}
            autoComplete="off"
            aria-label="Filtrer les commandes de la TUI"
            aria-controls={`${base}-liste`}
            aria-activedescendant={actif}
          />
        </label>
        <ul ref={liste} id={`${base}-liste`} className="palette-liste" role="listbox" aria-label="Commandes de la TUI" tabIndex={0} aria-activedescendant={actif} hidden={items.length === 0} onKeyDown={parcourir}>
          {items.map(([name, aliases, text], i) => {
            const alias = typed && !name.slice(1).startsWith(typed) ? aliases.find((a) => a.startsWith(typed)) : undefined
            return (
              <li
                key={name}
                id={`${base}-option-${i}`}
                role="option"
                aria-selected={i === index}
                className="palette-option"
                onMouseEnter={() => setSelected(i)}
                onClick={() => {
                  setEssai(null)
                  setValue(name)
                  setSelected(0)
                }}
              >
                <span className="palette-nom" data-ton={i === index ? 'accent' : undefined}>
                  {name}
                </span>
                <span className="palette-texte">
                  {text}
                  {alias ? <span data-ton="dim"> ({alias})</span> : null}
                </span>
              </li>
            )
          })}
        </ul>
        {items.length === 0 ? (
          <p className="palette-vide" data-ton="dim">
            Aucune commande ne commence par «&nbsp;{typed}&nbsp;».
          </p>
        ) : null}
      </div>
      <p className="sr" aria-live="polite">
        {parGeste && !essai ? plural(items.length, 'commande', 'commandes') : ''}
      </p>
    </div>
  )
}
