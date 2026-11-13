/** Racine de l'interface : la présentation, ou la console selon l'ancre de l'adresse. */
import { lazy, Suspense, useEffect } from 'react'
import { Loading, Toasts } from '@/components/ui.tsx'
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

  // En entrant dans la console ou en changeant de page, on repart du haut.
  useEffect(() => {
    if (inConsole) window.scrollTo(0, 0)
  }, [inConsole, hash])

  return (
    <ConnectionProvider>
      <ToastProvider>
        <Suspense
          fallback={
            <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
              <Loading label="Chargement…" />
            </div>
          }
        >
          {atelier && Atelier ? <Atelier /> : route.page === 'landing' ? <Landing anchor={route.anchor} /> : <ConsoleShell route={route} />}
        </Suspense>
        <Toasts />
      </ToastProvider>
    </ConnectionProvider>
  )
}
