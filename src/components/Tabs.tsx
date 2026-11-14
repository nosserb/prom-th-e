/**
 * Onglets et segments (B-plan 1.4, MVT 6). Onglets : un seul arrêt de tabulation, les flèches changent d'onglet tout de suite,
 * Début et Fin vont aux extrémités. Segments : des boutons à bascule (`aria-pressed`) dans un groupe nommé.
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { cx } from '@/lib/format.ts'
import { pxParRem, SEUIL_LISTE_REM } from '@/lib/seuils.ts'
import { Select } from './Field.tsx'

export interface Onglet {
  id: string
  label: ReactNode
  icon?: ReactNode
}

/** Identifiants communs à un onglet et à son panneau, dérivés de l'identifiant de la liste. */
export const idOnglet = (base: string, id: string): string => `${base}-onglet-${id}`
export const idPanneau = (base: string, id: string): string => `${base}-panneau-${id}`

interface TabsProps {
  /** Identifiant de la liste, repris par chaque TabPanel (`tabs`). */
  id: string
  /** Nom de la liste pour le lecteur d'écran. */
  label: string
  value: string
  onChange(id: string): void
  tabs: readonly Onglet[]
  className?: string
}

export function Tabs({ id, label, value, onChange, tabs, className }: TabsProps) {
  const aller = (cible: Onglet | undefined): void => {
    if (!cible) return
    onChange(cible.id)
    document.getElementById(idOnglet(id, cible.id))?.focus()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const i = tabs.findIndex((t) => t.id === value)
    const n = tabs.length
    const cible =
      e.key === 'ArrowRight' ? tabs[(i + 1) % n] : e.key === 'ArrowLeft' ? tabs[(i - 1 + n) % n] : e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs[n - 1] : undefined
    if (!cible) return
    e.preventDefault()
    aller(cible)
  }
  return (
    <div className={cx('onglets', className)} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map((t) => {
        const actif = t.id === value
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={idOnglet(id, t.id)}
            className="onglet"
            aria-selected={actif}
            aria-controls={idPanneau(id, t.id)}
            tabIndex={actif ? 0 : -1}
            onClick={() => onChange(t.id)}
          >
            {t.icon}
            {t.label}
          </button>
        )
      })}
    </div>
  )
}

const FOCALISABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

/**
 * Panneau d'un onglet. Les panneaux inactifs restent dans le DOM, cachés (`hidden`) : `aria-controls` vise toujours un élément.
 * Un arrêt de tabulation seulement s'il n'a rien de focalisable (motif APG, UX C15) : sinon Tab va droit à son premier contrôle.
 */
export function TabPanel({ tabs, id, active, children, className }: { tabs: string; id: string; active: boolean; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [arret, setArret] = useState(true)
  // Après chaque rendu : le contenu a pu changer. setArret ne relance rien si la valeur est la même.
  useLayoutEffect(() => {
    const el = ref.current
    if (el) setArret(!el.querySelector(FOCALISABLE))
  })
  return (
    <div
      ref={ref}
      role="tabpanel"
      id={idPanneau(tabs, id)}
      aria-labelledby={idOnglet(tabs, id)}
      hidden={!active}
      tabIndex={arret ? 0 : undefined}
      className={cx('onglet-panneau', className)}
    >
      {children}
    </div>
  )
}

export interface Option {
  value: string
  label: string
  count?: number
}

interface SegmentedProps {
  label: string
  value: string
  onChange(value: string): void
  options: readonly Option[]
  /**
   * Au-delà de 4 choix, liste native quand la place disponible fait moins de 28 rem. Un seul des deux rendus est dans le DOM.
   * La mesure porte sur `.segmente`, qui prend toute la largeur de son parent quel que soit le rendu : rien n'oscille (RESP R1).
   */
  collapse?: boolean
  className?: string
}

export function Segmented({ label, value, onChange, options, collapse = false, className }: SegmentedProps) {
  const boite = useRef<HTMLDivElement>(null)
  const replie = useEtroit(boite, collapse && options.length > 4)
  const libelle = (o: Option): string => (o.count === undefined ? o.label : `${o.label} (${o.count})`)
  return (
    <div ref={boite} className={cx('segmente', className)} data-replie={replie ? '' : undefined}>
      {replie ? (
        <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {libelle(o)}
            </option>
          ))}
        </Select>
      ) : (
        <div className="segmente-groupe" role="group" aria-label={label}>
          {options.map((o) => (
            <button key={o.value} type="button" className="segment" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
              {o.label}
              {o.count === undefined ? null : ' '}
              {o.count === undefined ? null : <span className="segment-compte num">{o.count}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Vrai quand l'élément fait moins de SEUIL_LISTE_REM (28 rem, lib/seuils.ts) de large (sa boîte de contenu). Sans ResizeObserver (jsdom) : faux, les boutons restent. */
function useEtroit(ref: RefObject<HTMLElement | null>, actif: boolean): boolean {
  const [etroit, setEtroit] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!actif || !el || typeof ResizeObserver === 'undefined') {
      setEtroit(false)
      return
    }
    const rem = pxParRem()
    const obs = new ResizeObserver(([entree]) => setEtroit((entree?.contentRect.width ?? Infinity) < SEUIL_LISTE_REM * rem))
    obs.observe(el)
    return () => obs.disconnect()
  }, [ref, actif])
  return etroit
}
