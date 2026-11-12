/** Présentation de Prométhée : la console web, la TUI, le modèle et les contrôles. */
import { ArrowRight, Brain, Check, Copy, LayoutDashboard, Radar, SquareTerminal } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { PlatformStatus } from '@shared/types.ts'
import { Embers, Flame, Logo, Meander } from '@/components/brand.tsx'
import { Dot, glow } from '@/components/ui.tsx'
import { cx, fr, num } from '@/lib/format.ts'
import { api } from '@/services/api.ts'
import { useConnection } from '@/services/stores.tsx'
import { BENCH_TABLE, CONTROLS, PRMT, STEPS } from './data.ts'
import { DemoTerminal } from './DemoTerminal.tsx'
import { BenchChart, CommandPalette, ModeSwitcher, PermissionDemo } from './widgets.tsx'

function Section({ id, kicker, title, lead, children, band }: { id: string; kicker: string; title: string; lead?: string; children: ReactNode; band?: boolean }) {
  return (
    <section id={id} className={cx('section', band && 'bande')}>
      <div className="colonne">
        <div className="section-tete revele">
          <p className="surtitre">{kicker}</p>
          <h2>{title}</h2>
          {lead ? <p>{fr(lead)}</p> : null}
        </div>
        {children}
      </div>
    </section>
  )
}

/** État réel de la console, lu sur le serveur local quand il tourne. */
function LiveStatus() {
  const { phase } = useConnection()
  const [status, setStatus] = useState<PlatformStatus | null>(null)

  useEffect(() => {
    if (phase !== 'online') {
      setStatus(null)
      return
    }
    let alive = true
    api<PlatformStatus>('GET', '/api/status')
      .then((s) => alive && setStatus(s))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [phase])

  if (phase === 'online' && status) {
    return (
      <aside className="carte carte-reflet direct" aria-label="État de la console locale">
        <header>
          <span className="point point-actif" />
          <b>Console locale en marche</b>
          <span className="espace" />
          <span className="badge badge-mono">{status.server.listen}</span>
        </header>
        <dl>
          <div>
            <dt>
              <Dot state={status.ollama.available ? 'ok' : 'ko'} /> Cerveau
            </dt>
            <dd>{status.ollama.available ? (status.models.selected ?? 'aucun modèle installé') : 'Ollama injoignable'}</dd>
          </div>
          <div>
            <dt>
              <Dot state={status.engine.available ? 'ok' : 'ko'} /> Moteur
            </dt>
            <dd>{status.engine.available ? `PowerShell ${status.engine.version ?? ''}` : 'PowerShell indisponible'}</dd>
          </div>
          <div>
            <dt>
              <Dot state="ok" /> Politique
            </dt>
            <dd>
              {num(status.policy.read + status.policy.sensitive)} commandes autorisées, {num(status.policy.destructive)} verrouillées
            </dd>
          </div>
        </dl>
        <a className="btn btn-feu" href="#console">
          Ouvrir la console <ArrowRight size={16} />
        </a>
      </aside>
    )
  }
  return (
    <aside className="carte carte-reflet direct" aria-label="Démarrer la console locale">
      <header>
        <span className={cx('point', phase === 'connecting' && 'point-attente')} />
        <b>{phase === 'connecting' ? 'Recherche de la console locale…' : 'La console n’est pas démarrée'}</b>
      </header>
      <p className="t2">{fr('Elle tourne sur ta machine et n’écoute que sur 127.0.0.1. Dans le dossier du projet :')}</p>
      <pre className="ps ps-bloc">npm start</pre>
      <a className="btn btn-or" href="#demarrer">
        Voir l’installation <ArrowRight size={16} />
      </a>
    </aside>
  )
}

const PLATFORM: readonly { Icon: typeof Brain; title: string; text: string; link: string; cta: string }[] = [
  { Icon: LayoutDashboard, title: 'Tableau de bord', text: 'L’état d’Ollama, le modèle chargé, le moteur PowerShell, les dernières opérations et les alertes. Tout est mesuré sur la machine.', link: '#console', cta: 'Voir l’état' },
  { Icon: SquareTerminal, title: 'Terminal', text: 'PowerShell sous liste blanche. Chaque commande est analysée par le parseur de PowerShell, classée lecture, sensible ou refusée, puis exécutée après ton accord, avec la sortie en direct.', link: '#console-terminal', cta: 'Taper une commande' },
  { Icon: Brain, title: 'Cerveau', text: 'Une conversation avec le modèle local. Quand il veut agir, il propose une commande que tu relis avant de l’exécuter.', link: '#console-ia', cta: 'Poser une question' },
  { Icon: Radar, title: 'Audits', text: 'Huit modules : surface d’attaque, ports, en-têtes HTTP, TLS, application web, fichiers exposés, configuration Windows, fichiers locaux. Uniquement sur des cibles que tu as déclarées.', link: '#console-audits', cta: 'Choisir un module' },
]

function CopyRow({ command, text }: { command: string; text: string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'ko'>('idle')
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(command)
      setState('ok')
    } catch {
      setState('ko')
    }
    setTimeout(() => setState('idle'), 1600)
  }
  return (
    <div className="lancer-ligne">
      <span className="mono">{command}</span>
      <span className="t3">{text}</span>
      <button type="button" className="btn btn-trait btn-s" onClick={() => void copy()} aria-label={`Copier la commande ${command}`}>
        {state === 'ok' ? <Check size={14} /> : <Copy size={14} />} {state === 'ok' ? 'Copié' : state === 'ko' ? 'Refusé' : 'Copier'}
      </button>
    </div>
  )
}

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

export default function Landing({ anchor }: { anchor: string | null }) {
  const logo = useRef<SVGSVGElement>(null)
  const { phase } = useConnection()

  // À l'arrivée sur une ancre (#demo, #modele…), on amène la section à l'écran une fois la page rendue.
  useEffect(() => {
    if (!anchor || anchor === 'accueil') return
    const frame = requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView())
    return () => cancelAnimationFrame(frame)
  }, [anchor])

  return (
    <div className="presentation" id="accueil">
      <a className="evitement" href="#plateforme">
        Aller au contenu
      </a>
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
          <a className="btn btn-feu btn-s" href="#console">
            {phase === 'online' ? 'Ouvrir la console' : 'La console'}
          </a>
        </div>
      </header>

      <main>
        <section className="hero">
          <Embers anchor={logo} />
          <div className="colonne hero-grille">
            <div>
              <p className="surtitre">{fr('Προμηθεύς, « celui qui pense avant »')}</p>
              <Logo className="logo" svgRef={logo} />
              <h1>
                Une IA de cybersécurité qui tourne <em>sur ton PC</em>, et qui ne fait rien sans toi.
              </h1>
              <p className="hero-chapeau">
                {fr('Prométhée lance des commandes PowerShell, lit et modifie tes fichiers, et audite les systèmes que tu as le droit de tester. Le modèle tourne en local avec Ollama. Avant chaque commande, tu vois exactement ce qui va s’exécuter et tu réponds oui ou non.')}
              </p>
              <div className="rangee hero-actions">
                <a className="btn btn-feu btn-l" href="#console">
                  Ouvrir la console <ArrowRight size={18} />
                </a>
                <a className="btn btn-trait btn-l" href="#demo">
                  Voir une session
                </a>
              </div>
            </div>
            <LiveStatus />
          </div>
          <div className="colonne">
            <dl className="reperes">
              <div>
                <dt>Modèle</dt>
                <dd>RedSage-Qwen3-8B, quantifié en Q4_K_M</dd>
              </div>
              <div>
                <dt>Contexte</dt>
                <dd>{fr('8 192 tokens')}</dd>
              </div>
              <div>
                <dt>Vitesse</dt>
                <dd>≈ 60 tokens/s sur une RTX 5060 Laptop</dd>
              </div>
              <div>
                <dt>Deux interfaces</dt>
                <dd>Console web locale, et TUI dans le terminal</dd>
              </div>
            </dl>
          </div>
        </section>

        <Section id="plateforme" kicker="npm start" title="La console web locale" lead="Depuis la version 2, Prométhée a une console dans le navigateur. Elle tourne sur ta machine, n’écoute que sur 127.0.0.1, et suit le même principe que la TUI : le modèle propose, tu valides. Les deux interfaces partagent la même liste blanche, le même périmètre et un journal commun.">
          <div className="atouts">
            {PLATFORM.map((p, i) => (
              <a key={p.title} className="carte carte-reflet carte-survol lueur atout revele" href={p.link} onPointerMove={glow} style={{ '--i': i } as CSSProperties}>
                <span className="atout-ico">
                  <p.Icon size={20} />
                </span>
                <h3>{p.title}</h3>
                <p>{fr(p.text)}</p>
                <span className="atout-lien">
                  {p.cta} <ArrowRight size={15} />
                </span>
              </a>
            ))}
          </div>
          <ul className="garanties revele">
            <li>
              <b>Refus par défaut.</b> {fr('Une commande passe seulement si chaque élément est dans la liste blanche : commandes, appels de méthode, chemins écrits.')}
            </li>
            <li>
              <b>Rien n’est simulé.</b> {fr('Sans serveur local, la console affiche qu’elle est déconnectée. Elle n’invente ni sortie ni statistique.')}
            </li>
            <li>
              <b>Tout est tracé.</b> {fr('Commandes exécutées ou refusées, audits, cibles déclarées : chaque action est écrite dans un journal en ajout seul.')}
            </li>
          </ul>
        </Section>

        <Section id="demo" band kicker="prmt" title="La TUI, telle qu’elle s’affiche" lead="Démo reconstituée du terminal : l’interface, les commandes proposées et les messages sont ceux de Prométhée, les sorties sont des exemples. La deuxième reprend un vrai exercice Rust fait avec lui.">
          <DemoTerminal />
        </Section>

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

        <Section id="validation" band kicker="executer_commande" title="Tu valides chaque commande" lead="Deux garde-fous se suivent. La politique d’abord : chaque commande est analysée sans être exécutée, et ce qui sort de la liste blanche ou du périmètre est refusé sans t’être proposé. Ta validation ensuite : Prométhée ne te demande pas de confirmation par écrit, il propose la commande exacte et c’est toi qui tranches. De sa propre initiative, il s’en tient aux commandes en lecture seule.">
          <div className="validation">
            <PermissionDemo />
            <ul className="regles revele">
              {(
                [
                  ['var(--ok)', 'Commande en lecture', 'Affichée avec une phrase d’explication et son verdict. « Ne plus demander » vaut pour son nom, jusqu’à la fin de la session.'],
                  ['var(--alerte)', 'Commande sensible', 'Elle écrit, contacte le réseau ou vient de ta liste personnelle : redemandée à chaque fois, avec ce qu’elle écrit et qui elle contacte.'],
                  ['var(--danger)', 'Commande qui modifie ou supprime', 'Encadré rouge et avertissement. Une commande destructrice est refusée tant que tu ne l’as pas débloquée avec /permissions autoriser.'],
                  ['var(--danger)', 'Cible hors périmètre', 'Un test de ports ou un scan n’est permis que sur cette machine et sur les cibles déclarées avec /perimetre, après attestation.'],
                  ['var(--ambre)', 'Création ou modification de fichier', 'Diff en couleur, puis Oui, Oui pour toute la session, ou Non.'],
                  ['var(--danger)', 'Fichier hors de ton dossier utilisateur', 'Signalé en rouge, validation demandée à chaque fois.'],
                  ['var(--ok)', 'Lecture et recherche de fichiers', 'Sans question : c’est de la lecture seule.'],
                  ['var(--danger)', 'Fichier relu ou exécuté plus tard', 'Mémoire PROMETHEE.md, agents, profil PowerShell, dossiers cachés : montrés à chaque fois, même après « Oui pour toute la session ».'],
                  ['#ff5fd7', '! commande', 'Tu l’as tapée toi-même : une lecture part directement, une commande sensible demande une confirmation, un refus de la politique vaut aussi pour toi.'],
                ] as const
              ).map(([color, title, text]) => (
                <li key={title}>
                  <i style={{ background: color }} />
                  <div>
                    <b>{title}</b>
                    <span>{fr(text)}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </Section>

        <Section id="modele" kicker="ollama/eval" title="Le modèle, choisi sur un banc d’essai" lead="Les mêmes 17 questions en français pour chaque modèle, notées à la main de 0 à 3 : reconnaissance, web, revue de code, logs, élévation de privilèges sous Linux, Windows, crypto, CTF, Active Directory, Python, pièges à hallucination, concision et conversation à plusieurs tours.">
          <div className="revele">
            <BenchChart />
          </div>
          <div className="modele-grille">
            <div className="carte tableau-zone revele">
              <table className="tableau">
                <caption>Le détail, modèle par modèle</caption>
                <thead>
                  <tr>
                    {['Modèle', 'Note s42', 'Note s7', 'Halluc. /17', 'Tokens/s', 'Sur GPU', 'Mots moy.'].map((h) => (
                      <th key={h} scope="col" className={h === 'Modèle' ? undefined : 'droite'}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {BENCH_TABLE.map((row, i) => (
                    <tr key={row[0]} className={i === 0 ? 'ligne-active' : undefined}>
                      {row.map((cell, j) => (
                        <td key={j} className={j === 0 ? undefined : 'droite num'}>
                          {fr(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="carte carte-pad fiche revele">
              <h3>Ce qui tourne sous Prométhée</h3>
              <dl>
                <div>
                  <dt>Base</dt>
                  <dd>RedSage-Qwen3-8B-DPO (RISys-Lab, ICLR 2026)</dd>
                </div>
                <div>
                  <dt>Fichier</dt>
                  <dd>GGUF quantifié en Q4_K_M</dd>
                </div>
                <div>
                  <dt>Contexte</dt>
                  <dd>{fr('8 192 tokens, cache KV en q8_0 : environ 72 Ko par token, 600 Mo au total')}</dd>
                </div>
                <div>
                  <dt>Réglages</dt>
                  <dd>{fr('température 0,5 · top_p 0,9 · 2 048 tokens max par réponse')}</dd>
                </div>
                <div>
                  <dt>Carte</dt>
                  <dd>{fr('100 % sur le GPU d’une RTX 5060 Laptop')}</dd>
                </div>
              </dl>
              <p className="citation">
                <span>Extrait du prompt système</span>
                {fr('« Si tu n’es pas sûr d’une information (numéro de CVE, version, option de commande), dis-le clairement au lieu d’inventer. »')}
              </p>
            </div>
          </div>
          <div className="faits-modele">
            <p className="carte carte-pad revele">
              <strong>Même RedSage invente.</strong> {fr('Il a reçu le drapeau « hallucination » sur 10 des 17 questions avec la seed 42, et sur 9 avec la seed 7.')}
            </p>
            <p className="carte carte-pad revele">
              <strong>Aucun modèle testé ne décode correctement le Base64 du CTF.</strong> Ils inventent le flag ou ne le donnent pas.
            </p>
          </div>
        </Section>

        <Section id="controles" band kicker="Contrôle automatique" title="Les erreurs vues pendant les tests, et ce qui les rattrape" lead="Chaque contrôle ci-dessous part d’une erreur réelle du modèle dans la TUI. Quand elle a été mesurée, tu as le chiffre avant et après.">
          <div className="controles">
            {CONTROLS.map((c) => (
              <article key={c.title} className={cx('carte carte-survol lueur controle revele', c.wide && 'large')} onPointerMove={glow}>
                <span className="controle-vu">{c.seen}</span>
                <h3>{fr(c.title)}</h3>
                <p>{fr(c.text)}</p>
                {c.sample ? <p className="controle-exemple">{fr(c.sample)}</p> : null}
                {c.before || c.after ? (
                  <div className={cx('mesure', !(c.before && c.after) && 'seule')}>
                    {c.before ? (
                      <div className="avant">
                        <span>{c.before[0]}</span>
                        <strong>{c.before[1]}</strong>
                      </div>
                    ) : null}
                    {c.after ? (
                      <div className="apres">
                        <span>{c.after[0]}</span>
                        <strong>{c.after[1]}</strong>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {c.tag ? <span className="controle-tag">{c.tag}</span> : null}
              </article>
            ))}
          </div>
        </Section>

        <Section id="fonctions" kicker="❯" title="Dans la TUI, le premier caractère choisit le mode" lead="La bordure de la zone de saisie prend la couleur du mode.">
          <ModeSwitcher />
          <div className="outils">
            {(
              [
                ['#5fafff', 'PROMETHEE.md · /init · /memoire', 'Une mémoire qu’il relit à chaque message', 'L’équivalent de CLAUDE.md pour Claude Code. Il y a une mémoire globale et une par dossier. /init explore le dossier courant et écrit sa mémoire, que tu valides avant l’écriture.'],
                ['#af87ff', '/agents · @agent-nom', 'Des agents qui travaillent à part', 'Deux sont intégrés. explorateur fouille les fichiers en lecture seule, analyste-logs repère force brute, scans et connexions suspectes et rend un rapport chiffré. Pour en créer un, tu le décris et Prométhée écrit sa définition.'],
                ['#ff9900', '/commandes · $ARGUMENTS', 'Tes propres commandes', 'Un fichier nom.md devient la commande /nom, et $ARGUMENTS y est remplacé par ce que tu tapes après. /rust-cours explique une notion à partir du livre Rust en français. /rust-erreur lance rustc --explain et cherche dans le même livre.'],
                ['#5fd787', '/code', 'Une IA de code qui vérifie avant de conclure', 'Pour écrire, corriger ou expliquer du code, qwen3.5:9b prend la main le temps d’une réponse. Il écrit le code dans un fichier, le compile, le lance, et ne dit pas que ça marche sans l’avoir vu dans une sortie.'],
                ['#5fd7d7', '/reprendre · /compact · Esc Esc', 'Des conversations qu’on reprend', 'Elles sont enregistrées dans Documents\\Promethee\\sessions, et la console web les affiche en lecture seule. prmt -c reprend la dernière. /compact résume la conversation, automatiquement à 80 % du contexte.'],
              ] as const
            ).map(([color, key, title, text]) => (
              <article key={title} className="carte outil revele" style={{ '--c': color } as CSSProperties}>
                <span className="mono">{key}</span>
                <h3>{title}</h3>
                <p>{fr(text)}</p>
              </article>
            ))}
          </div>
        </Section>

        <Section id="commandes" band kicker="/" title="Toutes les commandes de la TUI" lead="Dans le terminal, taper / affiche la liste. Ici aussi : filtre-la au clavier, par nom ou par alias anglais.">
          <div className="commandes">
            <CommandPalette />
            <div className="carte carte-pad touches revele">
              <h3>Raccourcis</h3>
              <ul>
                {(
                  [
                    [['Entrée'], 'envoyer'],
                    [['Ctrl', 'J'], 'nouvelle ligne'],
                    [['↑', '↓'], 'historique de tes messages'],
                    [['Shift', 'Tab'], 'mode plan'],
                    [['Esc'], 'interrompre la réponse ou la commande'],
                    [['Esc', 'Esc'], 'revenir à un message précédent'],
                    [['Ctrl', 'O'], 'détail du travail des agents'],
                    [['Ctrl', 'C'], 'copier la sélection, sinon interrompre, deux fois pour quitter'],
                  ] as const
                ).map(([keys, text]) => (
                  <li key={text}>
                    <span>
                      {keys.map((k, i) => (
                        <kbd key={i}>{k}</kbd>
                      ))}
                    </span>
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Section>

        <Section id="demarrer" kicker="Démarrer" title="Lancer Prométhée" lead="Deux façons de l’utiliser, qui partagent le même modèle et le même principe de validation.">
          <div className="lancer">
            <div className="pile revele">
              <h3>La console web</h3>
              <div className="lancer-bloc">
                <CopyRow command="npm install" text="une fois, pour les dépendances" />
                <CopyRow command="npm run build" text="construit l’interface" />
                <CopyRow command="npm start" text="démarre le serveur local sur 127.0.0.1:4317" />
              </div>
              <p className="t2">{fr('Prérequis : Windows, Node.js 24 ou plus, Ollama et un modèle installé. PowerShell 5.1 est déjà dans Windows.')}</p>
            </div>
            <div className="pile revele">
              <h3>La TUI dans le terminal</h3>
              <div className="lancer-bloc">
                {PRMT.map(([command, text]) => (
                  <CopyRow key={command} command={command} text={text} />
                ))}
              </div>
              <p className="t2">{fr('Prérequis : Windows 11, Ollama et Python. L’interface utilise Textual, installé dans un environnement virtuel à côté du script.')}</p>
            </div>
          </div>
          <p className="carte carte-pad cadre revele">
            <b>Cadre d’usage.</b> {fr('Prométhée est pensé pour un étudiant en cybersécurité : apprendre, se défendre et s’entraîner en CTF, sur des machines et des sites que tu as le droit de tester.')}
          </p>
        </Section>
      </main>

      <footer className="pied">
        <div className="colonne">
          <p className="pied-grec" aria-hidden="true">
            Προμηθεύς
          </p>
          <Meander className="pied-frise" />
          <div className="pied-ligne">
            <span>{fr('Prométhée, « celui qui pense avant ». IA locale de cybersécurité.')}</span>
            <span>Console : TypeScript, React, Node.js · TUI : Python, Textual · Ollama</span>
            <a href="#console">Ouvrir la console</a>
          </div>
        </div>
      </footer>
    </div>
  )
}
