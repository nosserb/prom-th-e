/**
 * Ossature de la console (P1 : ARB T15, T26, T27, T35, 2.6 ; UX 4.0 ; RESP 5.1 ; MVT 10, 11, 18). Feuille : ossature.css.
 *
 * À partir de 56,25 rem, une barre latérale de 232 px, collante : la marque (flamme de 36 px, fixe, qui vacille seulement
 * pendant une activité), une liste de liens sans intitulés de groupe, puis l'état des systèmes et le retour à la présentation.
 * En dessous, une barre haute de 56 px (menu, flamme, nom de la page, une place d'action à droite) et le même contenu dans un
 * tiroir, le Volet de gauche. Un seul des deux arbres existe à la fois (useAuMoins) : une seule navigation dans la page.
 *
 * Focus. « Aller au contenu », premier arrêt, pose le focus sur le h1 de la page par script : un lien vers #contenu ferait
 * quitter la console au routeur. Quand la page change, le focus va sur son h1 (MVT 11), y compris après un choix dans le
 * tiroir, qui se ferme alors sans transition (MVT 10). Au premier chargement, sans geste, le focus reste au début du document.
 *
 * Hors ligne, dans la page publiée seule et sur un téléphone à appairer, la navigation part (A15 de l'UX : sept liens menaient
 * au même écran). Restent la marque et le retour à la présentation.
 */
import { ArrowLeft, BookOpen, Brain, FileText, LayoutDashboard, Menu, Radar, RefreshCw, ScrollText, Settings, Smartphone, SquareTerminal, type LucideIcon } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import type { PlatformStatus } from '@shared/types.ts'
import { Flame } from '@/components/brand.tsx'
import { Button, ButtonLink, IconButton } from '@/components/Button.tsx'
import { Ps } from '@/components/Code.tsx'
import { Field, Input } from '@/components/Field.tsx'
import { Loading, Skeleton } from '@/components/Message.tsx'
import { Volet } from '@/components/Overlay.tsx'
import { MarqueIssue } from '@/components/Status.tsx'
import { gesteVu } from '@/lib/geste.ts'
import { ECOUTE_EXPOSEE, ECOUTE_LOCALE, ECOUTE_TELEPHONE, enLocal, sansSchema } from '@/lib/reseau.ts'
import { href, type Route } from '@/lib/router.ts'
import { SEUIL_TIROIR_REM, useAuMoins } from '@/lib/seuils.ts'
import type { IssueKind } from '@/lib/tons.ts'
import { StatusProvider, useActivite, useConnection, useExecutionsEnVol, useNombreDActivites, usePlatformStatus } from '@/services/stores.tsx'
import '@/styles/console/ossature.css'
import { CibleDeLaBarre } from './actionDeBarre.tsx'

const Dashboard = lazy(() => import('./Dashboard.tsx'))
const TerminalPage = lazy(() => import('./Terminal.tsx'))
const BrainPage = lazy(() => import('./BrainPage.tsx'))
const SavoirPage = lazy(() => import('./SavoirPage.tsx'))
const AuditsPage = lazy(() => import('./Audits.tsx'))
const AuditModulePage = lazy(() => import('./AuditModule.tsx'))
const ReportsPage = lazy(() => import('./Reports.tsx'))
const JournalPage = lazy(() => import('./Journal.tsx'))
const SettingsPage = lazy(() => import('./SettingsPage.tsx'))

export type ConsoleRoute = Exclude<Route, { page: 'landing' }>

interface Lien {
  route: ConsoleRoute
  label: string
  Icon: LucideIcon
  /** Un espace avant le lien, là où commençait un groupe (ARB T35 : plus d'intitulés, des espacements). */
  ecart?: true
}

const LIENS: readonly Lien[] = [
  { route: { page: 'dashboard' }, label: 'Tableau de bord', Icon: LayoutDashboard },
  { route: { page: 'terminal' }, label: 'Terminal', Icon: SquareTerminal, ecart: true },
  { route: { page: 'brain' }, label: 'Cerveau', Icon: Brain },
  { route: { page: 'savoir' }, label: 'Savoir', Icon: BookOpen },
  { route: { page: 'audits' }, label: 'Audits', Icon: Radar, ecart: true },
  { route: { page: 'reports' }, label: 'Rapports', Icon: FileText },
  { route: { page: 'journal' }, label: 'Journal', Icon: ScrollText, ecart: true },
  { route: { page: 'settings' }, label: 'Réglages', Icon: Settings, ecart: true },
]

const estCourant = (lien: ConsoleRoute, route: ConsoleRoute): boolean => lien.page === route.page || (lien.page === 'audits' && route.page === 'audit')
const nomDeLaPage = (route: ConsoleRoute): string => LIENS.find((l) => estCourant(l.route, route))?.label ?? 'Console'

function Navigation({ route, tiroir = false, lienCourant, onChoix }: { route: ConsoleRoute; tiroir?: boolean; lienCourant?: RefObject<HTMLAnchorElement | null>; onChoix?: () => void }) {
  return (
    <nav className="ossature-nav" aria-label="Navigation de la console" data-tiroir={tiroir ? '' : undefined}>
      <ul className="ossature-liens">
        {LIENS.map(({ route: cible, label, Icon, ecart }) => {
          const courant = estCourant(cible, route)
          return (
            <li key={label} data-ecart={ecart ? '' : undefined}>
              <a className="ossature-lien" href={href(cible)} aria-current={courant ? 'page' : undefined} ref={courant ? lienCourant : undefined} onClick={onChoix}>
                <Icon aria-hidden="true" />
                {label}
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/** Une ligne de l'état : la marque dans sa marge, le système, sa valeur. La valeur se lit sans la marque. */
function Systeme({ issue, nom, children }: { issue: IssueKind; nom: string; children: ReactNode }) {
  return (
    <div className="ossature-systeme">
      <dt className="ossature-systeme-nom">
        <MarqueIssue kind={issue} />
        {nom}
      </dt>
      <dd className="ossature-systeme-valeur">{children}</dd>
    </div>
  )
}

/**
 * L'écoute du serveur, sous la version (B-decisions §34). Lue dans l'état, jamais supposée : tant qu'il n'est pas lu, un
 * squelette et aucun mot, comme pour Ollama et le moteur. Le squelette a la longueur du mot attendu : 18 signes, environ 146 px
 * pour les 150 de « Cette machine seulement » (Visual). Locale : « Cette machine seulement », sans marque. Exposée : le
 * demi-carré « à toi » et les mots en texte principal, puis l'adresse. Pas de rouge, pas de lien : « Voir le serveur » est
 * dans « À traiter » (Visual, UX). La marque est aria-hidden, les mots suffisent.
 */
function Ecoute({ listen, telephone }: { listen: string | null; telephone: PlatformStatus['server']['phone'] | null }) {
  if (listen === null)
    return (
      <p className="ossature-ecoute">
        <Skeleton signs={18} />
      </p>
    )
  // L'accès depuis le téléphone ouvert : un état voulu, dit sans marque, avec l'adresse que le téléphone ouvre.
  if (enLocal(listen) && telephone?.active)
    return (
      <>
        <p className="ossature-ecoute">{ECOUTE_TELEPHONE}</p>
        {telephone.urls[0] ? <p className="ossature-ecoute-adresse">{sansSchema(telephone.urls[0])}</p> : null}
      </>
    )
  if (enLocal(listen)) return <p className="ossature-ecoute">{ECOUTE_LOCALE}</p>
  return (
    <>
      <p className="ossature-ecoute" data-exposee="">
        <MarqueIssue kind="a-toi" />
        {ECOUTE_EXPOSEE}
      </p>
      <p className="ossature-ecoute-adresse">{listen}</p>
    </>
  )
}

/**
 * L'état permanent (UX 4.0) : Ollama et le moteur, sur deux lignes, relus toutes les 5 s. Sous mouvement réduit, la flamme ne
 * vacille pas, l'état est écrit ici (MVT 18). Un seul état à la fois (recette du QA, P1) : une exécution lancée d'ici passe le
 * moteur « en cours » tout de suite, sans attendre le relevé suivant, et la troisième ligne, « Activité », ne dit que ce que
 * le moteur ne dit pas (un audit, le modèle).
 */
function Etat() {
  const status = usePlatformStatus()
  const { version } = useConnection()
  const activites = useNombreDActivites()
  const executions = useExecutionsEnVol()
  const enCours = Math.max(status?.engine.running ?? 0, executions)
  const ollama: [IssueKind, ReactNode] = !status
    ? ['neutre', <Skeleton key="s" signs={12} />]
    : !status.ollama.available
      ? ['echec', 'injoignable']
      : status.models.selected
        ? ['reussie', status.models.selected]
        : ['a-toi', 'aucun modèle']
  const moteur: [IssueKind, ReactNode] = !status
    ? ['neutre', <Skeleton key="s" signs={14} />]
    : !status.engine.available
      ? ['echec', 'indisponible']
      : enCours > 0
        ? ['en-cours', `${enCours} en cours`]
        : ['reussie', `PowerShell ${status.engine.version?.split('.').slice(0, 2).join('.') ?? ''}`.trim()]
  return (
    <div className="ossature-etat">
      <dl className="ossature-systemes">
        <Systeme issue={ollama[0]} nom="Ollama">
          {ollama[1]}
        </Systeme>
        <Systeme issue={moteur[0]} nom="Moteur">
          {moteur[1]}
        </Systeme>
        {activites > executions ? (
          <Systeme issue="en-cours" nom="Activité">
            en cours
          </Systeme>
        ) : null}
      </dl>
      <div className="ossature-instance">
        <p className="ossature-version">Prométhée{version ? ` ${version}` : ''}</p>
        <Ecoute listen={status?.server.listen ?? null} telephone={status?.server.phone ?? null} />
      </div>
    </div>
  )
}

function Retour() {
  return (
    <a className="ossature-retour" href="#accueil">
      <ArrowLeft aria-hidden="true" />
      Présentation
    </a>
  )
}

/** Hors ligne, ou page publiée seule (B-plan 1.6) : là, rien à réessayer, aucune valeur, le chemin vers l'installation. */
function HorsLigne() {
  const { retry, phase } = useConnection()
  if (phase === 'statique') {
    return (
      <div className="vue">
        <div className="vue-contenu ossature-ecran">
          <h1 className="t-titre-2" tabIndex={-1}>
            Console injoignable depuis cette page
          </h1>
          <p className="ossature-ecran-texte">
            La console est un serveur local. Telle qu’elle est livrée, elle n’écoute que sur 127.0.0.1{' '}: une page publiée ne peut pas la joindre.
          </p>
          <div className="ossature-ecran-actions">
            <ButtonLink variant="feu" href="#demarrer">
              Installer la console
            </ButtonLink>
            <ButtonLink variant="nu" href="#accueil" icon={<ArrowLeft aria-hidden="true" />}>
              Retour à la présentation
            </ButtonLink>
          </div>
        </div>
      </div>
    )
  }
  return (
    <div className="vue">
      <div className="vue-contenu ossature-ecran">
        <h1 className="t-titre-2" tabIndex={-1}>
          Le serveur local ne répond pas
        </h1>
        <p className="ossature-ecran-texte">La console ne simule rien. Sans le serveur local de Prométhée, elle ne peut ni exécuter une commande, ni interroger le modèle, ni lancer un audit.</p>
        <div className="ossature-ecran-pas">
          <p>Dans le dossier du projet{'\u00a0'}:</p>
          <Ps as="bloc" code="npm start" />
          <p>puis ouvre l’adresse affichée, ou recharge cette page.</p>
        </div>
        <div className="ossature-ecran-actions">
          <Button icon={<RefreshCw aria-hidden="true" />} onClick={retry}>
            Réessayer
          </Button>
          <ButtonLink variant="nu" href="#accueil" icon={<ArrowLeft aria-hidden="true" />}>
            Retour à la présentation
          </ButtonLink>
        </div>
        <p className="phrase-note">Nouvelles tentatives automatiques, de plus en plus espacées.</p>
      </div>
    </div>
  )
}

/**
 * Un téléphone que le serveur ne connaît pas encore, ou plus (Réglages, Téléphone, sur le PC). Le QR code du PC porte le code et
 * appaire sans passer par ici (services/api.ts). Sinon, le code se tape : 8 caractères, tiret toléré, en majuscules. Le refus
 * du serveur s'affiche sous le champ, avec ses mots. Réussi, la console se charge.
 */
function Appairage() {
  const { pair, pairingError } = useConnection()
  const [code, setCode] = useState('')
  const [occupe, setOccupe] = useState(false)
  const propre = code.replace(/[^A-Z0-9]/g, '')
  const envoyer = (e: FormEvent): void => {
    e.preventDefault()
    if (propre.length !== 8 || occupe) return
    setOccupe(true)
    void pair(propre).then((refus) => {
      if (refus) setOccupe(false)
    })
  }
  return (
    <div className="vue">
      <div className="vue-contenu ossature-ecran">
        <h1 className="t-titre-2" tabIndex={-1}>
          Appairer ce téléphone
        </h1>
        <p className="ossature-ecran-texte">La console tourne sur ton PC. Pour l’ouvrir ici, ce téléphone doit être appairé une fois avec elle.</p>
        <p className="ossature-ecran-texte">Sur le PC, ouvre Réglages, Téléphone. Scanne le QR code avec l’appareil photo, ou tape ici le code affiché.</p>
        <form className="ossature-appairage" onSubmit={envoyer}>
          <Field label="Code d’appairage" help="8 caractères, valable 10 minutes." error={pairingError ?? undefined}>
            <Input
              mono
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={9}
              placeholder="ABCD-EFGH"
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              inputMode="text"
              spellCheck={false}
            />
          </Field>
          <Button type="submit" variant="feu" icon={<Smartphone aria-hidden="true" />} busy={occupe} disabled={propre.length !== 8}>
            Appairer
          </Button>
        </form>
      </div>
    </div>
  )
}

function Attente({ label }: { label: string }) {
  return (
    <div className="vue">
      <div className="vue-contenu ossature-attente">
        <Loading label={label} />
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
    case 'savoir':
      return <SavoirPage />
    case 'audits':
      return <AuditsPage />
    case 'audit':
      return <AuditModulePage key={route.module} module={route.module} />
    case 'reports':
      return <ReportsPage />
    case 'journal':
      return <JournalPage />
    case 'settings':
      return <SettingsPage partie={route.partie} />
  }
}

/**
 * Affiché. Pendant qu'une page chargée à la demande arrive, React garde l'ancienne dans le DOM, masquée (display: none) : son
 * h1 ne doit pas recevoir le focus. checkVisibility dans le navigateur, le style posé par React ailleurs (jsdom).
 */
const affiche = (el: Element): boolean => (typeof el.checkVisibility === 'function' ? el.checkVisibility() : !el.closest('[style*="display: none"]'))

/** Le h1 affiché de la zone principale, rendu focalisable par script s'il ne l'est pas (pages héritées). */
function titreDuContenu(zone: HTMLElement): HTMLElement | null {
  const titre = [...zone.querySelectorAll<HTMLElement>('h1')].find(affiche) ?? null
  if (titre && !titre.hasAttribute('tabindex')) titre.tabIndex = -1
  return titre
}

/**
 * Quand `cle` change (page, ou état de la connexion), le focus va sur le h1 qui arrive, dès qu'il est affiché : une page chargée
 * à la demande passe d'abord par l'attente. Une image plus tard, après le focus qu'un calque rend en se fermant. Si la page a
 * déjà posé le focus chez elle (le champ du terminal, critère 22), il y reste. Sans geste préalable (premier chargement), rien
 * ne bouge : le geste est une touche ou un appui vu dans le document (lib/geste.ts), pas navigator.userActivation, qu'un outil
 * d'automatisation active sans entrée.
 */
function useFocusSurLeTitre(cle: string, zone: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = zone.current
    if (!el || !gesteVu()) return
    const poser = (): boolean => {
      const ici = document.activeElement
      if (ici instanceof HTMLElement && ici !== el && el.contains(ici) && affiche(ici)) return true
      const titre = titreDuContenu(el)
      if (!titre) return false
      titre.focus({ preventScroll: true })
      return true
    }
    const guet = new MutationObserver(() => {
      if (poser()) guet.disconnect()
    })
    const image = requestAnimationFrame(() => {
      if (!poser()) guet.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] })
    })
    const limite = window.setTimeout(() => guet.disconnect(), 10_000)
    return () => {
      cancelAnimationFrame(image)
      guet.disconnect()
      window.clearTimeout(limite)
    }
  }, [cle, zone])
}

type EtatDuMenu = 'ferme' | 'ouvert' | 'choisi'

export default function ConsoleShell({ route }: { route: ConsoleRoute }) {
  const { phase } = useConnection()
  const large = useAuMoins(SEUIL_TIROIR_REM)
  const activite = useActivite()
  const contenu = useRef<HTMLElement>(null)
  const lienCourant = useRef<HTMLAnchorElement>(null)
  // La place d'action de la barre haute : un état (pas une ref) pour que la page se redessine quand elle existe.
  const [cible, setCible] = useState<HTMLElement | null>(null)
  const navigation = phase === 'online' || phase === 'connecting'
  const cle = href(route)

  // Le tiroir se ferme si la fenêtre s'élargit, et sans transition si la page change sous lui (retour arrière compris).
  const [menu, setMenu] = useState<EtatDuMenu>('ferme')
  const [vue, setVue] = useState(cle)
  if (vue !== cle) {
    setVue(cle)
    if (menu === 'ouvert') setMenu('choisi')
  }
  if ((large || !navigation) && menu === 'ouvert') setMenu('ferme')

  useFocusSurLeTitre(phase === 'online' ? cle : phase, contenu)

  useEffect(() => {
    document.title = `${nomDeLaPage(route)} · Prométhée`
    return () => {
      document.title = 'Prométhée'
    }
  }, [route])

  const allerAuContenu = (): void => {
    const zone = contenu.current
    if (zone) (titreDuContenu(zone) ?? zone).focus()
  }

  return (
    <StatusProvider>
      <div className="ossature" data-forme={large ? 'large' : 'etroite'}>
        <button type="button" className="ossature-evitement" onClick={allerAuContenu}>
          Aller au contenu
        </button>
        {large ? (
          <div className="ossature-lat">
            <p className="ossature-marque">
              <Flame className="ossature-flamme" animated={activite} />
              <span className="ossature-nom">
                <span className="t-titre-3">Prométhée</span>
                <span className="ossature-sous-nom">console locale</span>
              </span>
            </p>
            {navigation ? <Navigation route={route} /> : null}
            <div className="ossature-pied">
              {phase === 'online' ? <Etat /> : null}
              <Retour />
            </div>
          </div>
        ) : (
          <header className="ossature-barre">
            {navigation ? (
              <IconButton
                className="ossature-menu"
                label="Ouvrir le menu"
                icon={<Menu />}
                aria-haspopup="dialog"
                aria-expanded={menu === 'ouvert'}
                onClick={() => setMenu('ouvert')}
              />
            ) : null}
            <Flame className="ossature-flamme" animated={activite} />
            <p className="ossature-barre-page">{navigation ? nomDeLaPage(route) : 'Prométhée'}</p>
            {/* La place d'action de la barre (RESP 5.1) : une page y pose son bouton par ActionDeBarre (actionDeBarre.tsx). */}
            <div ref={setCible} className="ossature-barre-action" id="ossature-action" />
          </header>
        )}
        {!large && navigation ? (
          <Volet
            side="gauche"
            title="Menu"
            hideTitle
            closeLabel="Fermer le menu"
            open={menu === 'ouvert'}
            instant={menu === 'choisi'}
            onClose={() => setMenu('ferme')}
            initialFocus={lienCourant}
          >
            <div className="ossature-tiroir">
              <Navigation route={route} tiroir lienCourant={lienCourant} onChoix={() => setMenu('choisi')} />
              <div className="ossature-pied">
                {phase === 'online' ? <Etat /> : null}
                <Retour />
              </div>
            </div>
          </Volet>
        ) : null}
        <main ref={contenu} id="contenu" className="ossature-contenu" tabIndex={-1}>
          {phase === 'online' ? (
            <CibleDeLaBarre.Provider value={large ? null : cible}>
              <Suspense fallback={<Attente label="Chargement de la page" />}>
                <Page route={route} />
              </Suspense>
            </CibleDeLaBarre.Provider>
          ) : phase === 'connecting' ? (
            <Attente label="Connexion au serveur local" />
          ) : phase === 'appairage' ? (
            <Appairage />
          ) : (
            <HorsLigne />
          )}
        </main>
      </div>
    </StatusProvider>
  )
}
