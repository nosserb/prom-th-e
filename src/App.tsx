/** Racine de l'interface : la présentation, ou la console selon l'ancre de l'adresse. */
import { lazy, Suspense, useEffect } from 'react'
import { Loading } from '@/components/Message.tsx'
import { Toasts } from '@/components/Overlay.tsx'
// Écoute les gestes dès le démarrage : la console, chargée à la demande, en a besoin pour son premier changement de page.
import '@/lib/geste.ts'
import { parseRoute, useHash } from '@/lib/router.ts'
import { ConnectionProvider, ToastProvider } from '@/services/stores.tsx'

const Landing = lazy(() => import('@/landing/Landing.tsx'))
const ConsoleShell = lazy(() => import('@/console/Shell.tsx'))
// Atelier des jetons : en développement seulement. En construction, la condition vaut false et le module n'est pas émis.
const Atelier = import.meta.env.DEV ? lazy(() => import('@/atelier/Atelier.tsx')) : null

export default function App() {
  const hash = useHash()
  const atelier = Atelier !== null && hash === '#atelier'
  const route = parseRoute(hash)
  const inConsole = route.page !== 'landing'

  // En entrant dans la console ou en changeant de page, on repart du haut, tout de suite (MVT 11).
  useEffect(() => {
    if (inConsole) window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [inConsole, hash])

  return (
    <ConnectionProvider>
      <ToastProvider>
        <Suspense
          fallback={
            <div className="attente-page">
              <Loading label="Chargement de la page" />
            </div>
          }
        >
          {atelier && Atelier ? <Atelier /> : route.page === 'landing' ? <Landing anchor={route.anchor} /> : <ConsoleShell route={route} />}
        </Suspense>
        {/* Les notifications (5 s, l'erreur reste : MVT 9). L'atelier a sa propre pile, sur son propre fournisseur. */}
        {atelier ? null : <Toasts />}
      </ToastProvider>
    </ConnectionProvider>
  )
}
