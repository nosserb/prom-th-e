import { useEffect, useState } from 'react'

/**
 * Secondes écoulées depuis `depuis` (un horodatage en millisecondes), rafraîchies chaque seconde, null sans départ. Le Cerveau
 * s'en sert pour une commande qui tourne et pour une recherche web en cours.
 */
export function useSecondes(depuis: number | null): number | null {
  const [maintenant, setMaintenant] = useState(() => Date.now())
  useEffect(() => {
    if (depuis === null) return
    setMaintenant(Date.now())
    const minuterie = window.setInterval(() => setMaintenant(Date.now()), 1000)
    return () => window.clearInterval(minuterie)
  }, [depuis])
  return depuis === null ? null : Math.max(0, Math.floor((maintenant - depuis) / 1000))
}
