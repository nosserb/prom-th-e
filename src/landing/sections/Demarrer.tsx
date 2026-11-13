/** Lancer Prométhée : la console web et la TUI. */
import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { fr } from '@/lib/format.ts'
import { PRMT } from '../data.ts'
import { Section } from '../Section.tsx'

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

export function Demarrer() {
  return (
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
  )
}
