/** Ouverture de la présentation : logo, promesse, état réel de la console locale, repères. */
import { ArrowRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { PlatformStatus } from '@shared/types.ts'
import { Embers, Logo } from '@/components/brand.tsx'
import { Dot } from '@/components/ui.tsx'
import { cx, fr, num } from '@/lib/format.ts'
import { api } from '@/services/api.ts'
import { useConnection } from '@/services/stores.tsx'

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

  // Page publiée seule : aucune valeur, une phrase et le chemin vers l'installation (ARB 3.1.4, critère 28).
  if (phase === 'statique') {
    return (
      <aside className="carte carte-reflet direct" aria-label="État de la console locale">
        <header>
          <span className="point" />
          <b>Console non joignable depuis cette page</b>
        </header>
        <p className="t2">{fr('Elle tourne sur ta machine et n’écoute que sur 127.0.0.1 : une page publiée ne peut pas la joindre.')}</p>
      </aside>
    )
  }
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

export function Hero() {
  const logo = useRef<SVGSVGElement>(null)
  const { phase } = useConnection()
  return (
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
            {phase === 'statique' ? (
              <a className="btn btn-feu btn-l" href="#demarrer">
                Installer la console <ArrowRight size={18} />
              </a>
            ) : (
              <a className="btn btn-feu btn-l" href="#console">
                Ouvrir la console <ArrowRight size={18} />
              </a>
            )}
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
  )
}
