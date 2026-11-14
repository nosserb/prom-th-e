/** Ossature de la console : barre latérale, en-tête mobile, états de connexion. */
import { ArrowLeft, Brain, FileText, LayoutDashboard, Menu, Radar, RefreshCw, ScrollText, Settings, SquareTerminal, WifiOff, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { Flame, Meander } from '@/components/brand.tsx'
import { Dot, Loading } from '@/components/ui.tsx'
import { cx } from '@/lib/format.ts'
import { href, type Route } from '@/lib/router.ts'
import { StatusProvider, useConnection, useStatus } from '@/services/stores.tsx'

const Dashboard = lazy(() => import('./Dashboard.tsx'))
const TerminalPage = lazy(() => import('./Terminal.tsx'))
const BrainPage = lazy(() => import('./BrainPage.tsx'))
const AuditsPage = lazy(() => import('./Audits.tsx'))
const AuditModulePage = lazy(() => import('./AuditModule.tsx'))
const ReportsPage = lazy(() => import('./Reports.tsx'))
const JournalPage = lazy(() => import('./Journal.tsx'))
const SettingsPage = lazy(() => import('./SettingsPage.tsx'))

export type ConsoleRoute = Exclude<Route, { page: 'landing' }>

interface NavItem {
  route: ConsoleRoute
  label: string
  Icon: ComponentType<{ size?: number }>
  group: string
}

const NAV: readonly NavItem[] = [
  { route: { page: 'dashboard' }, label: 'Tableau de bord', Icon: LayoutDashboard, group: 'Piloter' },
  { route: { page: 'terminal' }, label: 'Terminal', Icon: SquareTerminal, group: 'Agir' },
  { route: { page: 'brain' }, label: 'Cerveau', Icon: Brain, group: 'Agir' },
  { route: { page: 'audits' }, label: 'Audits', Icon: Radar, group: 'Auditer' },
  { route: { page: 'reports' }, label: 'Rapports', Icon: FileText, group: 'Auditer' },
  { route: { page: 'journal' }, label: 'Journal', Icon: ScrollText, group: 'Tracer' },
  { route: { page: 'settings' }, label: 'Réglages', Icon: Settings, group: 'Régler' },
]

const isActive = (item: ConsoleRoute, current: ConsoleRoute): boolean => item.page === current.page || (item.page === 'audits' && current.page === 'audit')

function Health() {
  const { status } = useStatus()
  const { version } = useConnection()
  return (
    <div className="lat-etat">
      <div>
        <Dot state={!status ? 'attente' : status.ollama.available ? 'ok' : 'ko'} />
        <span>Ollama</span>
        <span className="t3 num">{!status ? '…' : status.ollama.available ? (status.models.selected ?? 'aucun modèle') : 'injoignable'}</span>
      </div>
      <div>
        <Dot state={!status ? 'attente' : status.engine.available ? (status.engine.running > 0 ? 'actif' : 'ok') : 'ko'} />
        <span>Moteur</span>
        <span className="t3 num">{!status ? '…' : status.engine.available ? (status.engine.running > 0 ? `${status.engine.running} en cours` : `PowerShell ${status.engine.version?.split('.').slice(0, 2).join('.') ?? ''}`) : 'indisponible'}</span>
      </div>
      <p className="t3">Prométhée {version ?? ''} · 127.0.0.1 uniquement</p>
    </div>
  )
}

function Offline() {
  const { retry, phase } = useConnection()
  // Page publiée seule : la console n'y est pas, rien à réessayer (B-plan 1.6).
  if (phase === 'statique') {
    return (
      <div className="hors-ligne">
        <div className="carte carte-reflet hors-ligne-carte">
          <WifiOff size={28} />
          <h1>Console non joignable depuis cette page</h1>
          <p className="t2">La console tourne sur ta machine et n’écoute que sur 127.0.0.1. Une page publiée ne peut pas la joindre.</p>
          <div className="rangee">
            <a className="btn btn-feu" href="#demarrer">
              Installer la console
            </a>
            <a className="btn btn-trait" href="#accueil">
              <ArrowLeft size={16} /> Retour à la présentation
            </a>
          </div>
        </div>
      </div>
    )
  }
  return (
    <div className="hors-ligne">
      <div className="carte carte-reflet hors-ligne-carte">
        <WifiOff size={28} />
        <h1>Le moteur local n’est pas connecté</h1>
        <p className="t2">
          La console ne simule rien. Sans le serveur local de Prométhée, elle ne peut ni exécuter une commande, ni interroger le modèle, ni lancer un audit.
        </p>
        <div className="hors-ligne-pas">
          <span className="t3">Dans le dossier du projet :</span>
          <pre className="ps ps-bloc">npm start</pre>
          <span className="t3">puis ouvre l’adresse affichée, ou recharge cette page.</span>
        </div>
        <div className="rangee">
          <button type="button" className="btn btn-feu" onClick={retry} disabled={phase === 'connecting'}>
            <RefreshCw size={16} className={phase === 'connecting' ? 'tourne' : undefined} /> Réessayer
          </button>
          <a className="btn btn-trait" href="#accueil">
            <ArrowLeft size={16} /> Retour à la présentation
          </a>
        </div>
        <p className="t3" style={{ fontSize: '.84rem' }}>
          Nouvelles tentatives automatiques, de plus en plus espacées.
        </p>
      </div>
    </div>
  )
}

function Page({ route }: { route: ConsoleRoute }) {
  switch (route.page) {
    case 'dashboard':
      return <Dashboard />
    case 'terminal':
      return <TerminalPage />
    case 'brain':
      return <BrainPage />
    case 'audits':
      return <AuditsPage />
    case 'audit':
      return <AuditModulePage key={route.module} module={route.module} />
    case 'reports':
      return <ReportsPage />
    case 'journal':
      return <JournalPage />
    case 'settings':
      return <SettingsPage />
  }
}

export default function ConsoleShell({ route }: { route: ConsoleRoute }) {
  const { phase } = useConnection()
  const [menu, setMenu] = useState(false)

  useEffect(() => setMenu(false), [route])
  useEffect(() => {
    const current = NAV.find((n) => isActive(n.route, route))
    document.title = current ? `${current.label} · Prométhée` : 'Prométhée'
    return () => {
      document.title = 'Prométhée'
    }
  }, [route])

  let group = ''
  return (
    <StatusProvider>
      <div className="console">
        <header className="console-tete">
          <a className="marque" href={href({ page: 'dashboard' })}>
            <Flame /> Prométhée
          </a>
          <span className="espace" />
          <button type="button" className="btn btn-trait btn-s btn-carre" onClick={() => setMenu((m) => !m)} aria-label={menu ? 'Fermer le menu' : 'Ouvrir le menu'} aria-expanded={menu}>
            {menu ? <X size={18} /> : <Menu size={18} />}
          </button>
        </header>
        {menu ? <div className="lat-voile" onClick={() => setMenu(false)} /> : null}
        <aside className={cx('lat', menu && 'lat-ouverte')}>
          <a className="marque lat-marque" href={href({ page: 'dashboard' })}>
            <Flame animated />
            <span>
              Prométhée
              <small>console locale</small>
            </span>
          </a>
          <Meander className="lat-frise" opacity={0.5} />
          <nav aria-label="Navigation de la console">
            {NAV.map((item) => {
              const head: ReactNode = item.group !== group ? <p className="lat-groupe">{item.group}</p> : null
              group = item.group
              const active = isActive(item.route, route)
              return (
                <div key={item.label}>
                  {head}
                  <a className={cx('lat-lien', active && 'lat-actif')} href={href(item.route)} aria-current={active ? 'page' : undefined}>
                    <item.Icon size={17} />
                    {item.label}
                  </a>
                </div>
              )
            })}
          </nav>
          <span className="espace" />
          {phase === 'online' ? <Health /> : null}
          <a className="lat-lien lat-retour" href="#accueil">
            <ArrowLeft size={16} /> Présentation
          </a>
        </aside>
        <main className="console-corps" id="contenu">
          {phase === 'online' ? (
            <Suspense fallback={<div className="page"><Loading /></div>}>
              <Page route={route} />
            </Suspense>
          ) : phase === 'connecting' ? (
            <div className="hors-ligne">
              <Loading label="Connexion au serveur local…" />
            </div>
          ) : (
            <Offline />
          )}
        </main>
      </div>
    </StatusProvider>
  )
}
