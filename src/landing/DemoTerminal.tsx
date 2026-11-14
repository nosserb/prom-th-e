/**
 * γ, la TUI en démo (P8 ; MVP 2 γ ; MVT 5 ; RESP 6 ; UX 4.9). Démo reconstituée de la TUI « prmt » : l'interface, les
 * commandes et les messages sont ceux de la TUI, les sorties sont des exemples, et c'est écrit au-dessus de la démo (Demo.tsx).
 * Rien ne s'exécute ici. Les verdicts montrés sont ceux que rend la politique pour ces commandes (data.ts).
 *
 * La session est une suite d'écrans de TUI calculée d'avance, chacun tenu un multiple de PAS_FEU, et jouée par useSequence :
 * une fois, quand 60 % du cadre est visible, puis sur un geste (un scénario, « Rejouer »). « Pause » l'arrête où elle en est.
 * Avant de jouer : l'écran d'accueil. Un geste dans le cadre pendant la lecture, la fin, `reduce` ou l'absence
 * d'IntersectionObserver : la session entière. Le fil des phases, sous le cadre, dit en mots où en est la commande.
 * Aucune minuterie hors écran ni onglet caché (useSequence), aucune animation dans le cadre : le curseur est plein et fixe.
 */
import '@/styles/presentation/tui.css'
import '@/styles/presentation/demo.css'
import { Pause, Play, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Flame } from '@/components/brand.tsx'
import { Button } from '@/components/Button.tsx'
import { TabPanel, Tabs } from '@/components/Tabs.tsx'
import { Markdown } from '@/lib/markdown.tsx'
import type { ModeTui } from '@/lib/modesTui.ts'
import { PAS_FEU, useReducedMotion } from '@/lib/mouvement.ts'
import { useEntree } from '@/lib/useEntree.ts'
import { useSequence } from '@/lib/useSequence.ts'
import { SCENARIOS, type DemoOp, type DiffLine, type ScenarioId } from './data.ts'

// ------------------------------------------------------------------ Pièces communes aux cadres de TUI (β et γ)

/** Glyphes que certains systèmes dessinent en emoji : le sélecteur de variation U+FE0E les garde en texte (ARB 1.1). */
export const PUCE = '⏺︎'
const COCHE = '☑︎'
/** Images du sablier de la TUI, une par pas de feu. */
const SABLIER = ['·', '✢', '✳︎', '✶', '✻', '✽', '✻', '✶', '✳︎', '✢']

export type TonTui = 'accent' | 'dim' | 'ok' | 'danger' | 'alerte'
/** Une couleur de TUI : un ton, ou un mode. La feuille la traduit en jeton, dans le cadre. */
export interface Teinte {
  ton?: TonTui
  mode?: ModeTui
}

export type EtatAppel = 'attente' | 'execution' | 'ok' | 'refus'
export interface VueAppel {
  id: string
  label: string
  cmd: string
  etat: EtatAppel
  texte: string
  /** Refus de la politique : la commande à taper pour la permettre. */
  conseil?: string
  lignes: readonly string[] | null
  diff: readonly DiffLine[] | null
  /** Ton du texte d'état, s'il n'est pas celui de l'état (« Refusée », ta réponse, est jaune comme dans la TUI). */
  ton?: TonTui
}

/** Un diff de la TUI : ligne retirée, ligne ajoutée, ligne gardée. */
export function Ecart({ diff }: { diff: readonly DiffLine[] }) {
  return (
    <span className="tui-ecart">
      {diff.map(([sorte, ligne], i) => (
        <span key={i} data-diff={sorte === ' ' ? undefined : sorte} data-ton={sorte === ' ' ? 'dim' : undefined}>
          {sorte === ' ' ? '  ' : `${sorte} `}
          {ligne}
          {'\n'}
        </span>
      ))}
    </span>
  )
}

/** Un appel d'outil : la puce (sa couleur dit l'état), le nom, la commande, puis la sortie sous ⎿. */
export function LigneAppel({ appel, frais = false, onFraisFini, live = false }: { appel: VueAppel; frais?: boolean; onFraisFini?: () => void; live?: boolean }) {
  return (
    <div
      className="tui-appel"
      data-etat={appel.etat}
      data-frais={frais ? '' : undefined}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) onFraisFini?.()
      }}
    >
      <p className="tui-appel-tete">
        <span className="tui-puce">{PUCE}</span> <b>{appel.label}</b>
        <span data-ton="dim">(</span>
        {appel.cmd}
        <span data-ton="dim">)</span>
      </p>
      <div className="tui-appel-sortie" aria-live={live ? 'polite' : undefined}>
        <span data-ton="dim">⎿</span>
        {appel.etat === 'refus' ? (
          <pre className="tui-bloc" data-pli="">
            <b data-ton="danger">✕ Refusée par la politique</b> : {appel.texte}
            {appel.conseil ? '\n' : null}
            {appel.conseil ? <span data-ton="dim">Pour la permettre : {appel.conseil}</span> : null}
          </pre>
        ) : appel.lignes ? (
          <pre className="tui-bloc">{appel.lignes.join('\n')}</pre>
        ) : (
          <pre className="tui-bloc" data-pli="" data-ton={appel.ton ?? (appel.etat === 'ok' ? undefined : 'dim')}>
            {appel.texte}
            {appel.diff ? '\n' : null}
            {appel.diff ? <Ecart diff={appel.diff} /> : null}
          </pre>
        )}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ La session, écran par écran

type PromptOp = Extract<DemoOp, { t: 'prompt' }>

export type Phase = 'demande' | 'politique' | 'validation' | 'execution' | 'reponse'
const PHASES: readonly { id: Phase; nom: string }[] = [
  { id: 'demande', nom: 'Demande' },
  { id: 'politique', nom: 'Politique' },
  { id: 'validation', nom: 'Ta validation' },
  { id: 'execution', nom: 'Exécution' },
  { id: 'reponse', nom: 'Réponse' },
]

type Element = { k: 'moi'; texte: string } | { k: 'avis'; texte: string; teinte: Teinte } | { k: 'appel'; appel: VueAppel } | { k: 'reponse'; md: string }

interface Ecran {
  elements: readonly Element[]
  saisie: string
  attente: { verbe: string; image: number } | null
  taches: { items: readonly string[]; faites: number } | null
  invite: PromptOp | null
  appui: boolean
  modele: { texte: string; teinte: Teinte }
  /** La phase de la commande en cours. Aucune avant la première demande. */
  phase: Phase | null
  /** Phases que la commande n'a pas atteintes : un refus de la politique saute ta validation et l'exécution. */
  sautees: readonly Phase[]
}

/** Les couleurs que data.ts donne aux avis et au modèle, en nom de ton ou de mode : aucune couleur ne passe par style=. */
function teinteDe(couleur: string): Teinte {
  const nom = /var\(\s*--([\w-]+)\s*\)/.exec(couleur)?.[1]
  if (nom === 'tui-alerte') return { ton: 'alerte' }
  if (nom === 'tui-ok') return { ton: 'ok' }
  if (nom === 'tui-code') return { mode: 'code' }
  return {}
}

const TAPE = 3
const pasDe = (ms: number): number => Math.max(1, Math.round(ms / PAS_FEU)) * PAS_FEU

/**
 * Durées (B-mouvement 5, MVP 2 γ) : frappe de 3 caractères par pas, 3 pas avant l'envoi ; sablier à une image par pas ;
 * appel d'outil : 4 pas sur son texte d'attente (« Contrôle de la politique… », « Lecture… »), 2 pas sans texte, avant
 * l'invite ; invite 22 pas (2 640 ms), 9 pas pour la version courte, appui 2 pas ; réponse ligne à ligne, 2 pas par
 * ligne ; exécution à la durée de data.ts, sur l'horloge du feu.
 */
function session(ops: readonly DemoOp[]): { ecrans: Ecran[]; pas: number[] } {
  const ecrans: Ecran[] = []
  const pas: number[] = []
  let e: Ecran = { elements: [], saisie: '', attente: null, taches: null, invite: null, appui: false, modele: { texte: 'promethee', teinte: { ton: 'accent' } }, phase: null, sautees: [] }
  const tenir = (ms: number): void => {
    ecrans.push(e)
    pas.push(ms)
  }
  const maj = (change: Partial<Ecran>): void => {
    e = { ...e, ...change }
  }
  const appel = (id: string, change: Partial<VueAppel>): void =>
    maj({ elements: e.elements.map((x) => (x.k === 'appel' && x.appel.id === id ? { k: 'appel', appel: { ...x.appel, ...change } } : x)) })

  // L'écran d'accueil, le temps de voir le cadre.
  tenir(4 * PAS_FEU)
  ops.forEach((op, i) => {
    switch (op.t) {
      case 'type':
        maj({ phase: 'demande', sautees: [] })
        for (let n = TAPE; n < op.text.length; n += TAPE) {
          maj({ saisie: op.text.slice(0, n) })
          tenir(PAS_FEU)
        }
        maj({ saisie: op.text })
        tenir(3 * PAS_FEU)
        maj({ saisie: '', elements: [...e.elements, { k: 'moi', texte: op.text }] })
        break
      case 'notice':
        maj({ elements: [...e.elements, { k: 'avis', texte: op.text, teinte: teinteDe(op.color) }] })
        break
      case 'model':
        maj({ modele: { texte: op.text, teinte: teinteDe(op.color) } })
        break
      case 'spin': {
        // Le sablier qui précède la réponse appartient à la réponse : le modèle lit la sortie et écrit.
        const suite = ops.slice(i + 1).find((o) => !['spin', 'notice', 'model', 'tick'].includes(o.t))
        if (suite?.t === 'answer') maj({ phase: 'reponse' })
        const images = Math.max(1, Math.round(op.ms / PAS_FEU))
        for (let image = 0; image < images; image++) {
          maj({ attente: { verbe: op.verb, image } })
          tenir(PAS_FEU)
        }
        maj({ attente: null })
        break
      }
      case 'tool':
        maj({ phase: 'politique', elements: [...e.elements, { k: 'appel', appel: { id: op.id, label: op.label, cmd: op.cmd, etat: 'attente', texte: op.wait ?? 'En attente de ta validation…', lignes: null, diff: null } }] })
        // La politique tranche avant toute invite : 4 pas sur le texte d'attente de data.ts, sinon 2 pas sur la ligne
        // d'appel, le temps que le fil des phases passe par « Politique ».
        tenir((op.wait ? 4 : 2) * PAS_FEU)
        break
      case 'prompt':
        maj({ invite: op, appui: false, phase: 'validation' })
        tenir((op.fast ? 9 : 22) * PAS_FEU)
        maj({ appui: true })
        tenir(2 * PAS_FEU)
        maj({ invite: null, appui: false })
        break
      case 'run':
        appel(op.id, { etat: 'execution', texte: 'Exécution…' })
        maj({ phase: 'execution' })
        tenir(pasDe(op.ms))
        break
      case 'result':
        appel(op.id, { etat: 'ok', lignes: op.lines })
        break
      case 'refus':
        appel(op.id, { etat: 'refus', texte: op.reason, conseil: op.advice })
        maj({ phase: 'politique', sautees: ['validation', 'execution'] })
        break
      case 'text':
        appel(op.id, { etat: 'ok', texte: op.summary, lignes: null, diff: op.diff ?? null })
        maj({ phase: 'execution' })
        break
      case 'tasks':
        maj({ taches: { items: op.items, faites: 0 } })
        break
      case 'tick':
        if (e.taches) maj({ taches: { ...e.taches, faites: op.i + 1 } })
        break
      case 'answer': {
        maj({ phase: 'reponse' })
        const lignes = op.md.split('\n')
        const place = e.elements.length
        for (let n = 1; n < lignes.length; n++) {
          if ((lignes[n - 1] ?? '').trim() === '') continue
          const md = lignes.slice(0, n).join('\n')
          maj({ elements: [...e.elements.slice(0, place), { k: 'reponse', md }] })
          tenir(2 * PAS_FEU)
        }
        maj({ elements: [...e.elements.slice(0, place), { k: 'reponse', md: op.md }] })
        break
      }
    }
  })
  tenir(0)
  return { ecrans, pas }
}

const SESSIONS = Object.fromEntries((Object.keys(SCENARIOS) as ScenarioId[]).map((id) => [id, session(SCENARIOS[id].ops)])) as Record<ScenarioId, { ecrans: Ecran[]; pas: number[] }>

// ------------------------------------------------------------------ Le rendu d'un écran

const AIDE = '/aide · Shift+Tab plan · Esc interrompre · Ctrl+C ×2 quitter'
const AIDE_INVITE = '↑↓ choisir · Entrée valider (ou tape le numéro) · Esc refuser'

function Accueil() {
  return (
    <div className="tui-accueil">
      <b>
        <span data-ton="accent">✻</span> Bienvenue dans Prométhée !
      </b>
      {'\n'}
      <span data-ton="dim">{'  IA locale de cybersécurité · hors ligne · tes données restent sur ta machine\n\n  modèle    '}</span>
      <span data-ton="ok">●</span>
      {' promethee · 8.19B Q4_K_M · prêt\n'}
      <span data-ton="dim">{'  politique '}</span>
      <span data-ton="ok">●</span>
      {' stricte · liste blanche et périmètre partagés avec la console\n'}
      <span data-ton="dim">{'  commandes '}</span>
      <span data-ton="accent">tu valides chaque commande</span>
      {' avant qu’elle s’exécute'}
    </div>
  )
}

function InviteJouee({ invite, appui }: { invite: PromptOp; appui: boolean }) {
  return (
    <div className="tui-demande">
      <b data-ton="accent">{invite.title}</b>
      {'\n'}
      {invite.body.map(([sorte, texte], i) =>
        sorte === 'lecture' || sorte === 'sensible' ? (
          // Verdict de la politique : un signe et un mot, puis le mode.
          <span key={i}>
            {'\n  '}
            <b data-ton={sorte === 'lecture' ? 'ok' : 'alerte'}>{sorte === 'lecture' ? '● lecture' : '▲ sensible'}</b>
            <span data-ton="dim"> · {texte}</span>
            {'\n'}
          </span>
        ) : (
          <span key={i} data-ton={sorte === 'dim' ? 'dim' : undefined}>
            {'\n  '}
            {sorte === 'b' ? <b>{texte}</b> : texte}
          </span>
        ),
      )}
      {invite.diff ? (
        <>
          {'\n\n'}
          <Ecart diff={invite.diff} />
        </>
      ) : null}
      <p className="tui-demande-question">
        <b>{invite.q}</b>
      </p>
      {invite.opts.map((opt, i) => (
        <div key={opt} className="tui-option" data-choisi={i === 0 ? '' : undefined} data-appui={i === 0 && appui ? '' : undefined}>
          {i === 0 ? '❯' : ' '} {i + 1}. {opt}
        </div>
      ))}
    </div>
  )
}

function Taches({ taches }: { taches: { items: readonly string[]; faites: number } }) {
  return (
    <div className="tui-liste">
      <b data-ton="dim">
        Tâches {taches.faites}/{taches.items.length}
      </b>
      {taches.items.map((tache, i) => {
        const faite = i < taches.faites
        return (
          <div key={tache} data-ton={faite ? 'dim' : undefined}>
            {'  '}
            <span data-ton={faite ? 'ok' : i === taches.faites ? 'accent' : 'dim'}>{faite ? COCHE : '☐'}</span> <span data-ton={i > taches.faites ? 'dim' : undefined}>{tache}</span>
          </div>
        )
      })}
    </div>
  )
}

function EcranTui({ ecran, fluxRef }: { ecran: Ecran; fluxRef: RefObject<HTMLDivElement | null> }) {
  return (
    <div className="tui-vue demo-vue">
      <div className="tui-flux" ref={fluxRef} tabIndex={0} role="region" aria-label="Session de la TUI">
        <Accueil />
        {ecran.elements.map((el, i) => {
          if (el.k === 'moi')
            return (
              <div key={i} className="tui-tour">
                <span data-ton="accent">❯</span> {el.texte}
              </div>
            )
          if (el.k === 'avis')
            return (
              <div key={i} className="tui-avis" data-ton={el.teinte.ton} data-mode={el.teinte.mode}>
                {el.texte}
              </div>
            )
          if (el.k === 'appel') return <LigneAppel key={i} appel={el.appel} />
          return (
            <div key={i} className="tui-rep">
              <span data-ton="accent">{PUCE}</span>
              <Markdown source={el.md} />
            </div>
          )
        })}
      </div>
      <div className="tui-pied">
        {ecran.attente ? (
          <p className="tui-attente">
            {SABLIER[ecran.attente.image % SABLIER.length]} {ecran.attente.verbe}… <span data-ton="dim">(Esc pour interrompre)</span>
          </p>
        ) : null}
        {ecran.taches ? <Taches taches={ecran.taches} /> : null}
        {ecran.invite ? (
          <InviteJouee invite={ecran.invite} appui={ecran.appui} />
        ) : (
          <div className="tui-boite">
            <b className="tui-car" data-mode="demande">
              ❯
            </b>
            <span>
              {ecran.saisie}
              <span className="tui-curseur" />
            </span>
          </div>
        )}
        <div className="tui-etat">
          <span className="tui-etat-aide">{ecran.invite ? AIDE_INVITE : AIDE}</span>
          <span className="tui-etat-modele">
            <span data-ton={ecran.modele.teinte.ton} data-mode={ecran.modele.teinte.mode}>
              {ecran.modele.texte}
            </span>{' '}
            · politique stricte
          </span>
        </div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ La démo

const IDS = Object.keys(SCENARIOS) as ScenarioId[]
const ONGLETS = IDS.map((id) => ({ id, label: SCENARIOS[id].label }))

export function DemoTerminal() {
  const [scenario, setScenario] = useState<ScenarioId>('ports')
  // Lancée par un geste : la légende parle. En lecture automatique, elle se tait (MVP 1).
  const [parGeste, setParGeste] = useState(false)
  const cadre = useRef<HTMLDivElement>(null)
  const flux = useRef<HTMLDivElement>(null)
  const reduce = useReducedMotion()
  const anime = !reduce && typeof IntersectionObserver === 'function'
  const { ecrans, pas } = SESSIONS[scenario]
  const { index, etat, enPause, jouer, pause, reprendre } = useSequence(pas, cadre)
  const entree = useEntree(cadre, 'demo')

  // Une fois par chargement, à 60 % du cadre visible, si rien n'a encore été joué.
  useEffect(() => {
    if (entree && etat === 'avant') jouer()
  }, [entree, etat, jouer])

  // Avant : l'accueil. Pendant : l'écran du moment. Ensuite (fin, geste dans le cadre), ou sans mouvement : la session entière.
  const dernier = ecrans.length - 1
  const montre = !anime ? dernier : etat === 'avant' ? 0 : etat === 'joue' ? Math.min(index, dernier) : dernier
  const ecran = ecrans[montre] ?? ecrans[dernier]

  // Le fil défile avec la session, seulement si tu étais en bas : remonter lire n'est pas contrarié.
  const hauteur = useRef(0)
  useLayoutEffect(() => {
    const el = flux.current
    if (!el) return
    if (el.scrollTop + el.clientHeight >= hauteur.current - 8) el.scrollTop = el.scrollHeight
    hauteur.current = el.scrollHeight
  }, [ecran])

  const choisir = useCallback(
    (id: string) => {
      setParGeste(true)
      setScenario(id as ScenarioId)
      if (anime) jouer()
    },
    [anime, jouer],
  )
  const rejouer = (): void => {
    setParGeste(true)
    jouer()
  }
  const basculer = (): void => {
    if (etat !== 'joue') return
    if (enPause) reprendre()
    else pause()
  }

  const phase = ecran?.phase ?? null
  const sautees = ecran?.sautees ?? []
  const nom = (id: Phase): string => PHASES.find((p) => p.id === id)?.nom ?? ''
  const legende = phase ? `${nom(phase)}.${sautees.length ? ` ${sautees.map(nom).join(' et ')} : non atteintes.` : ''}` : ''

  return (
    <div className="demo">
      <div className="demo-tete">
        <Tabs id="demo-scenarios" label="Scénarios de démo" value={scenario} onChange={choisir} tabs={ONGLETS} className="demo-scenarios" />
        {anime ? (
          <div className="demo-commandes">
            <Button variant="contour" icon={enPause ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />} aria-disabled={etat !== 'joue' ? true : undefined} data-commande-sequence="" onClick={basculer}>
              <span className="demo-bascule" data-etat={enPause ? 'reprendre' : undefined}>
                <span>Pause</span>
                <span>Reprendre</span>
              </span>
            </Button>
            <Button variant="contour" icon={<RotateCcw aria-hidden="true" />} data-commande-sequence="" onClick={rejouer}>
              Rejouer
            </Button>
          </div>
        ) : null}
      </div>
      <TabPanel tabs="demo-scenarios" id={scenario} active className="demo-panneau">
        <div className="tui-cadre demo-cadre" data-cadre="tui" ref={cadre}>
          <div className="tui-chrome" aria-hidden="true">
            <div className="tui-chrome-onglet">
              <Flame className="tui-chrome-flamme" /> Prométhée
            </div>
            <span className="tui-chrome-plus">+ ⌄</span>
            <div className="tui-chrome-fenetre">
              <span>─</span>
              <span>☐</span>
              <span>✕</span>
            </div>
          </div>
          {ecran ? <EcranTui ecran={ecran} fluxRef={flux} /> : null}
        </div>
      </TabPanel>
      <ol className="demo-fil" aria-label="Phases de la commande">
        {PHASES.map((p) => {
          const sautee = sautees.includes(p.id)
          return (
            <li key={p.id} className="demo-phase" aria-current={phase === p.id ? 'step' : undefined} data-etat={sautee ? 'non-atteinte' : undefined}>
              {p.nom}
              {sautee ? ' : non atteinte' : null}
            </li>
          )
        })}
      </ol>
      <p className="sr" aria-live={parGeste ? 'polite' : 'off'}>
        {legende}
      </p>
    </div>
  )
}
