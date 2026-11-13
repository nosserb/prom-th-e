/** Ce qui se passe entre la demande et la réponse, étape par étape. */
import { useEffect, useRef, useState } from 'react'
import { cx, fr } from '@/lib/format.ts'
import { STEPS } from '../data.ts'

function Steps() {
  const ref = useRef<HTMLOListElement>(null)
  const [lit, setLit] = useState(0)

  useEffect(() => {
    const list = ref.current
    if (!list) return
    let ticking = false
    const measure = (): void => {
      ticking = false
      const rect = list.getBoundingClientRect()
      const line = window.innerHeight * 0.62
      list.style.setProperty('--p', Math.min(1, Math.max(0, (line - rect.top) / rect.height)).toFixed(4))
      setLit([...list.children].filter((li) => li.getBoundingClientRect().top + 30 < line).length)
    }
    const onScroll = (): void => {
      if (!ticking) {
        ticking = true
        requestAnimationFrame(measure)
      }
    }
    measure()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [])

  return (
    <ol className="etapes" ref={ref}>
      {STEPS.map((step, i) => (
        <li key={step.title} className={cx('etape', i < lit && 'allumee')}>
          <span className="etape-n">{String(i + 1).padStart(2, '0')}</span>
          <h3>{step.title}</h3>
          <p>{fr(step.text)}</p>
          <span className="puce">{fr(step.chip)}</span>
        </li>
      ))}
    </ol>
  )
}

export function Fonctionnement() {
  return (
    <section id="fonctionnement" className="section">
      <div className="colonne deux-colonnes">
        <div className="section-tete collante">
          <p className="surtitre">prmt</p>
          <h2>Ce qui se passe entre ta demande et la réponse</h2>
          <p>{fr('Le modèle fait 8 milliards de paramètres et tourne sur la carte graphique d’un portable. Autour de lui, l’interface classe la demande, vérifie les commandes, attend ton accord et contrôle la réponse.')}</p>
        </div>
        <Steps />
      </div>
    </section>
  )
}
