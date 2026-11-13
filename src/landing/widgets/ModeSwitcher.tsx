/** Modes de la zone de saisie de la TUI. */
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { fr } from '@/lib/format.ts'
import { MODES } from '../data.ts'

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
