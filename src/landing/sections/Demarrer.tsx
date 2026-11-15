/**
 * ι, démarrer (UX 4.9, MVP 2 ι) : la console web et la TUI, chaque commande sur sa ligne avec son bouton « Copier », puis le
 * cadre d'usage. Sous `npm start`, la ligne d'état de la console, une fois la console vue hors ligne : quand elle passe en ligne
 * pendant la visite, le ton retombe (« La console répond »). Absente de la page statique, où la console n'est jamais joignable.
 * Les lignes à copier ne bougent pas.
 */
import '@/styles/presentation/demarrer.css'
import { useEffect, useState, type ReactNode } from 'react'
import type { PlatformStatus } from '@shared/types.ts'
import { CopyButton, Ps } from '@/components/Code.tsx'
import { Section } from '@/components/Section.tsx'
import { Repli } from '@/components/Text.tsx'
import { fr } from '@/lib/format.ts'
import { useConnection } from '@/services/stores.tsx'
import { PRMT } from '../data.ts'
import { LigneEtat, useConsoleRepond } from './Hero.tsx'
import { section } from './Nav.tsx'

/** Une commande à copier. Le bouton porte la commande dans son nom : « Copier la commande npm install » (`subject`). */
function Ligne({ commande, texte, children, ...reste }: { commande: string; texte: ReactNode; children?: ReactNode; 'data-replie'?: string }) {
  return (
    <li className="demarrer-ligne" {...reste}>
      <div className="demarrer-commande">
        <Ps code={commande} />
        <span className="demarrer-note">{typeof texte === 'string' ? fr(texte) : texte}</span>
        <CopyButton text={commande} subject={`la commande ${commande}`} />
      </div>
      {children}
    </li>
  )
}

export function Demarrer({ statut }: { statut: PlatformStatus | null }) {
  const { phase } = useConnection()
  const frais = useConsoleRepond(phase)
  // La ligne d'état ne vient sous `npm start` qu'une fois la console vue hors ligne : elle suit alors l'installation jusqu'à
  // « Console locale en marche ». En ligne dès l'arrivée, le hero le dit déjà, et rien ne bouge ici pendant le chargement.
  const [suivie, setSuivie] = useState(false)
  useEffect(() => {
    if (phase === 'offline') setSuivie(true)
  }, [phase])
  const s = section('demarrer')
  return (
    <Section id={s.id} letter={s.lettre} name={s.nom} word={s.mot} title="Lancer Prométhée" lead={fr('Deux façons de l’utiliser, qui partagent le même modèle et le même principe de validation.')}>
      <div className="demarrer-voies">
        <div className="demarrer-voie">
          <h3 className="t-titre-3 demarrer-titre">La console web</h3>
          <ul className="demarrer-lignes">
            <Ligne commande="npm install" texte="une fois, pour les dépendances" />
            <Ligne commande="npm run build" texte="construit l’interface" />
            <Ligne
              commande="npm start"
              texte={
                <>
                  démarre le serveur local sur <span className="t-donnee">127.0.0.1:4317</span>
                </>
              }
            >
              {suivie && phase !== 'statique' ? <LigneEtat phase={phase} adresse={statut?.server.listen ?? null} frais={frais} className="demarrer-etat" /> : null}
            </Ligne>
          </ul>
          <p className="demarrer-prerequis">{fr('Prérequis : Windows, Node.js 24 ou plus, Ollama et un modèle installé. PowerShell 5.1 est déjà dans Windows.')}</p>
        </div>
        <div className="demarrer-voie">
          <h3 className="t-titre-3 demarrer-titre">La TUI dans le terminal</h3>
          {/* Sept commandes : trois en étroit, puis « Tout afficher » (RESP 6, budget de « Démarrer »). */}
          <Repli shown={3} label="commandes" className="demarrer-lignes">
            {PRMT.map(([commande, texte]) => (
              <Ligne key={commande} commande={commande} texte={texte} />
            ))}
          </Repli>
          <p className="demarrer-prerequis">{fr('Prérequis : Windows 11, Ollama et Python. L’interface utilise Textual, installé dans un environnement virtuel à côté du script.')}</p>
        </div>
      </div>
      <p className="demarrer-cadre">
        <strong className="demarrer-cadre-titre">Cadre d’usage.</strong> {fr('Prométhée est pensé pour les étudiants en cybersécurité. Il t’aide à apprendre, à te défendre et à t’entraîner en CTF, sur des machines et des sites que tu as le droit de tester.')}
      </p>
    </Section>
  )
}
