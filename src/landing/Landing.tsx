/**
 * Présentation de Prométhée (UX 4.9, ARB 3.1 et 3.4) : le haut, neuf sections de α à ι dans l'ordre de l'UX, le pied.
 * La section courante est suivie par un observateur d'intersection (aucun écouteur de défilement) et marquée dans le menu.
 * L'état de la plateforme est lu une fois ici, quand le serveur local répond, pour le hero et pour « Démarrer ».
 */
import '@/styles/presentation/ossature.css'
import { useEffect, useState } from 'react'
import type { PlatformStatus } from '@shared/types.ts'
import { ancreDouce } from '@/lib/mouvement.ts'
import { api } from '@/services/api.ts'
import { useConnection } from '@/services/stores.tsx'
import { Controles } from './sections/Controles.tsx'
import { Demarrer } from './sections/Demarrer.tsx'
import { Demo } from './sections/Demo.tsx'
import { Fonctionnement } from './sections/Fonctionnement.tsx'
import { Hero } from './sections/Hero.tsx'
import { Modele } from './sections/Modele.tsx'
import { Nav, SECTIONS } from './sections/Nav.tsx'
import { Pied } from './sections/Pied.tsx'
import { Plateforme } from './sections/Plateforme.tsx'
import { TuiDetail } from './sections/TuiDetail.tsx'
import { Validation } from './sections/Validation.tsx'

/**
 * Section courante : celle qui croise une ligne fine au tiers haut de la fenêtre. Au-dessus de α (le hero), aucune.
 * Sans IntersectionObserver, aucune : le menu reste juste, sans marque.
 */
function useSectionCourante(): string | null {
  const [courante, setCourante] = useState<string | null>(null)
  useEffect(() => {
    if (typeof IntersectionObserver !== 'function') return
    const croisees = new Set<string>()
    const observateur = new IntersectionObserver(
      (entrees) => {
        for (const e of entrees) {
          if (e.isIntersecting) croisees.add(e.target.id)
          else croisees.delete(e.target.id)
        }
        setCourante(SECTIONS.find((s) => croisees.has(s.id))?.id ?? null)
      },
      { rootMargin: '-33% 0px -66% 0px' },
    )
    for (const s of SECTIONS) {
      const el = document.getElementById(s.id)
      if (el) observateur.observe(el)
    }
    return () => observateur.disconnect()
  }, [])
  return courante
}

/** État de la plateforme, lu sur le serveur local quand il répond. Aucune valeur sinon : la page n'invente rien. */
function useStatut(): PlatformStatus | null {
  const { phase } = useConnection()
  const [statut, setStatut] = useState<PlatformStatus | null>(null)
  useEffect(() => {
    if (phase !== 'online') {
      setStatut(null)
      return
    }
    let vivant = true
    api<PlatformStatus>('GET', '/api/status')
      .then((s) => {
        if (vivant) setStatut(s)
      })
      .catch(() => undefined)
    return () => {
      vivant = false
    }
  }, [phase])
  return statut
}

export default function Landing({ anchor }: { anchor: string | null }) {
  // À l'arrivée sur une ancre (#demo, #modele…), on amène la section à l'écran une fois la page rendue, sans défilement doux.
  // Un clic sur un lien d'ancre proche défile en douceur (ancreDouce, MVT 5), un lien lointain saute.
  useEffect(() => {
    if (!anchor || anchor === 'accueil') return
    const frame = requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView())
    return () => cancelAnimationFrame(frame)
  }, [anchor])
  const courante = useSectionCourante()
  const statut = useStatut()

  return (
    <div className="presentation" id="accueil" onClickCapture={ancreDouce}>
      <a className="presentation-evitement" href="#contenu">
        Aller au contenu
      </a>
      <Nav courante={courante} />
      <main id="contenu">
        <Hero statut={statut} />
        <Plateforme />
        <Validation />
        <Demo />
        <Fonctionnement />
        <Modele />
        <Controles />
        <TuiDetail />
        <Demarrer statut={statut} />
      </main>
      <Pied />
    </div>
  )
}
