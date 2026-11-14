/** Présentation de Prométhée : la console web, la TUI, le modèle et les contrôles. */
import { useEffect } from 'react'
import { ancreDouce } from '@/lib/mouvement.ts'
import { Controles } from './sections/Controles.tsx'
import { Demarrer } from './sections/Demarrer.tsx'
import { Demo } from './sections/Demo.tsx'
import { Fonctionnement } from './sections/Fonctionnement.tsx'
import { Hero } from './sections/Hero.tsx'
import { Modele } from './sections/Modele.tsx'
import { Nav } from './sections/Nav.tsx'
import { Pied } from './sections/Pied.tsx'
import { Plateforme } from './sections/Plateforme.tsx'
import { TuiDetail } from './sections/TuiDetail.tsx'
import { Validation } from './sections/Validation.tsx'

export default function Landing({ anchor }: { anchor: string | null }) {
  // À l'arrivée sur une ancre (#demo, #modele…), on amène la section à l'écran une fois la page rendue, sans défilement doux.
  // Un clic sur un lien d'ancre proche défile en douceur (ancreDouce, MVT 5), un lien lointain saute.
  useEffect(() => {
    if (!anchor || anchor === 'accueil') return
    const frame = requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView())
    return () => cancelAnimationFrame(frame)
  }, [anchor])

  return (
    <div className="presentation" id="accueil" onClickCapture={ancreDouce}>
      <a className="evitement" href="#plateforme">
        Aller au contenu
      </a>
      <Nav />
      <main>
        <Hero />
        <Plateforme />
        <Demo />
        <Fonctionnement />
        <Validation />
        <Modele />
        <Controles />
        <TuiDetail />
        <Demarrer />
      </main>
      <Pied />
    </div>
  )
}
