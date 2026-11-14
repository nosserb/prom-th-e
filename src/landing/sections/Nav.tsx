/** Barre de la présentation : marque, liens vers les sections, accès à la console. */
import { Flame } from '@/components/brand.tsx'
import { useConnection } from '@/services/stores.tsx'

export function Nav() {
  const { phase } = useConnection()
  return (
    <header className="nav">
      <div className="colonne">
        <a className="marque" href="#accueil">
          <Flame /> Prométhée
        </a>
        <nav aria-label="Sections de la présentation">
          <a href="#plateforme">Console</a>
          <a href="#demo">Démo</a>
          <a href="#fonctionnement">Fonctionnement</a>
          <a href="#modele">Modèle</a>
          <a href="#controles">Contrôles</a>
          <a href="#demarrer">Démarrer</a>
        </nav>
        {phase === 'statique' ? (
          <a className="btn btn-feu btn-s" href="#demarrer">
            Installer la console
          </a>
        ) : (
          <a className="btn btn-feu btn-s" href="#console">
            {phase === 'online' ? 'Ouvrir la console' : 'La console'}
          </a>
        )}
      </div>
    </header>
  )
}
