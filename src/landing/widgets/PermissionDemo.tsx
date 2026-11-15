/**
 * β, la validation d'une commande dans la TUI (P8 ; MVP 2 β ; UX 4.9). Trois commandes et ce que la TUI en fait, en politique
 * stricte, sans rien avoir débloqué. Les verdicts et les messages sont ceux que rend le moteur de politique pour ces commandes.
 * C'est une démonstration : rien ne s'exécute, la sortie montrée est un exemple.
 *
 * Mouvements (B-mouvement-presentation, β), tous des états de la TUI, sans fondu :
 * - le verdict tombe : à l'entrée, une fois, « Contrôle de la politique… » tenu 4 pas, puis l'invite ;
 * - un refus tombe : complet dès la première image, puis la retombée de 400 ms (data-frais) ;
 * - ta réponse part : l'appui 2 pas, « Exécution… » 6 pas, la sortie d'un bloc. « Non » : l'appui, puis « Refusée » ;
 * - « ne plus demander » se voit : « Rejouer la commande », offert après la réponse 2, part sans question (6 pas).
 * Un geste rend le verdict tout de suite. Sous `reduce` ou sans IntersectionObserver, chaque état arrive sans délai.
 * Pendant le contrôle, l'invite est déjà posée, invisible et inerte (data-reserve) : le verdict ne pousse rien en arrivant.
 */
import '@/styles/presentation/validation.css'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Button } from '@/components/Button.tsx'
import { Kbd } from '@/components/Code.tsx'
import { Segmented } from '@/components/Tabs.tsx'
import { fr } from '@/lib/format.ts'
import { PAS_FEU, useReducedMotion } from '@/lib/mouvement.ts'
import { useEntree } from '@/lib/useEntree.ts'
import { useSequence } from '@/lib/useSequence.ts'
import { LigneAppel, type VueAppel } from '../DemoTerminal.tsx'

const OPT_NO = 'Non, et dire à Prométhée quoi faire autrement (Esc)'
/**
 * Trois commandes et ce que la TUI en fait, en politique stricte, sans rien avoir débloqué.
 * Les verdicts et les messages sont ceux que rend le moteur de politique pour ces commandes.
 */
const PERMS = {
  safe: {
    cmd: 'Get-ChildItem .\\logs -Filter *.log',
    why: 'Liste les fichiers .log du dossier logs.',
    prefix: 'get-childitem',
    out: ['    Répertoire : C:\\Users\\toi\\Desktop\\logs', '', 'Mode     LastWriteTime        Length Name', '----     -------------        ------ ----', '-a----   12/11/2026  09:14     48213 auth.log', '-a----   11/11/2026  22:47      9120 ancien.log'],
  },
  write: { cmd: 'Set-Content .\\notes.txt "scan du 12/11"', why: 'Écrit la note dans notes.txt.', prefix: '', out: [] as string[] },
  refused: { cmd: 'Remove-Item .\\logs\\ancien.log', why: 'Supprime l’ancien journal.', prefix: '', out: [] as string[] },
} as const
const REFUSAL = 'Remove-Item est une commande destructrice (supprime des fichiers ou leur contenu), refusée par défaut.'
const REFUSAL_ADVICE = '/permissions autoriser remove-item'

export type PermKind = keyof typeof PERMS
type Choice = 'yes' | 'always' | 'no'

/**
 * Ce que fait la commande, par un verbe (C-arbitrage-P4-P8 §2). Le segment nomme l'action, le cadre dit le verdict : un segment
 * au nom d'un niveau laisserait croire qu'on choisit le verdict, alors que la démo montre que la politique le donne.
 */
const TYPES: readonly { value: PermKind; label: string }[] = [
  { value: 'safe', label: 'Lit' },
  { value: 'write', label: 'Écrit' },
  { value: 'refused', label: 'Supprime' },
]

/** Le verdict tombe : 4 pas de contrôle, puis l'invite. */
const PAS_VERDICT = [4 * PAS_FEU, 0] as const
/** Ta réponse part : appui, exécution, sortie. « Non » : appui, puis « Refusée ». La commande rejouée : exécution, sortie. */
const PAS_OUI = [2 * PAS_FEU, 6 * PAS_FEU, 0] as const
const PAS_NON = [2 * PAS_FEU, 0] as const
const PAS_REJEU = [6 * PAS_FEU, 0] as const

type Etape = 'controle' | 'attente' | 'appui' | 'execution' | 'sortie' | 'refusee'

export function PermissionDemo({ onKind }: { onKind?: (kind: PermKind) => void }) {
  const [kind, setKind] = useState<PermKind>('safe')
  const [selected, setSelected] = useState(0)
  const [choice, setChoice] = useState<Choice | null>(null)
  const [rejeu, setRejeu] = useState(false)
  // Après un geste, les verdicts sont immédiats : le mouvement d'entrée ne joue plus.
  const [geste, setGeste] = useState(false)
  const [frais, setFrais] = useState(false)
  const cadre = useRef<HTMLDivElement>(null)
  const recommencer = useRef<HTMLButtonElement>(null)
  const invite = useRef<HTMLDivElement>(null)
  // Où rendre le focus au prochain rendu : « Recommencer » après une réponse au clavier, l'invite après « Recommencer ».
  const focusApres = useRef<'recommencer' | 'invite' | null>(null)
  const base = useId()
  const reduce = useReducedMotion()
  const anime = !reduce && typeof IntersectionObserver === 'function'

  const perm = PERMS[kind]
  const danger = kind === 'write'
  const refused = kind === 'refused'
  const options: readonly (readonly [Choice, string])[] = danger
    ? [['yes', 'Oui'], ['no', OPT_NO]]
    : [['yes', 'Oui'], ['always', `Oui, et ne plus demander pour « ${perm.prefix} » pendant cette session`], ['no', OPT_NO]]

  const verdict = useSequence(PAS_VERDICT, cadre)
  const entree = useEntree(cadre, 'validation')
  const { jouer: jouerVerdict, etat: etatVerdict } = verdict
  useEffect(() => {
    if (entree && !geste && etatVerdict === 'avant') jouerVerdict()
  }, [entree, geste, etatVerdict, jouerVerdict])

  const pasReponse = rejeu ? PAS_REJEU : choice === 'no' ? PAS_NON : PAS_OUI
  const reponse = useSequence(pasReponse, cadre)

  // L'état montré. Pendant une lecture, l'image du moment ; une lecture arrêtée par un geste montre sa fin.
  const enLecture = anime && reponse.etat === 'joue'
  const etape: Etape = refused
    ? 'refusee'
    : choice === null
      ? anime && !geste && (etatVerdict === 'avant' || (etatVerdict === 'joue' && verdict.index === 0))
        ? 'controle'
        : 'attente'
      : rejeu
        ? enLecture && reponse.index === 0
          ? 'execution'
          : 'sortie'
        : choice === 'no'
          ? enLecture && reponse.index === 0
            ? 'appui'
            : 'refusee'
          : enLecture
            ? (['appui', 'execution', 'sortie'] as const)[reponse.index] ?? 'sortie'
            : 'sortie'

  // Le focus ne se perd pas quand l'invite ou « Recommencer » quitte la page : il passe à l'autre.
  useEffect(() => {
    const cible = focusApres.current === 'recommencer' ? recommencer.current : focusApres.current === 'invite' ? invite.current : null
    if (!cible) return
    focusApres.current = null
    cible.focus()
  }, [choice])

  const toucher = (): void => {
    setGeste(true)
  }
  const reset = (next: PermKind = kind): void => {
    toucher()
    setKind(next)
    setSelected(0)
    setChoice(null)
    setRejeu(false)
    setFrais(next === 'refused')
    onKind?.(next)
  }
  const choisir = (value: Choice, auClavier: boolean): void => {
    if (choice) return
    toucher()
    focusApres.current = auClavier ? 'recommencer' : null
    setSelected(Math.max(0, options.findIndex(([v]) => v === value)))
    setChoice(value)
    if (anime) reponse.jouer()
  }
  const rejouer = (): void => {
    if (etape !== 'sortie') return
    toucher()
    setRejeu(true)
    if (anime) reponse.jouer()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (choice) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      toucher()
      setSelected((s) => (s + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      choisir(options[selected]?.[0] ?? 'no', true)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      choisir('no', true)
    } else if (/^[1-9]$/.test(e.key) && Number(e.key) <= options.length) {
      e.preventDefault()
      choisir(options[Number(e.key) - 1]?.[0] ?? 'no', true)
    }
  }

  const appel: VueAppel = {
    id: kind,
    label: 'PowerShell',
    cmd: perm.cmd,
    lignes: null,
    diff: null,
    ...(etape === 'refusee' && refused
      ? { etat: 'refus', texte: REFUSAL, conseil: REFUSAL_ADVICE }
      : etape === 'controle'
        ? { etat: 'attente', texte: 'Contrôle de la politique…' }
        : etape === 'attente' || etape === 'appui'
          ? { etat: 'attente', texte: 'En attente de ta validation…' }
          : etape === 'refusee'
            ? { etat: 'attente', texte: 'Refusée', ton: 'alerte' }
            : etape === 'execution'
              ? { etat: 'execution', texte: `Exécution…${choice === 'always' ? '  (autorisée pour la session)' : ''}` }
              : perm.out.length > 0
                ? { etat: 'ok', texte: '', lignes: perm.out }
                : { etat: 'ok', texte: '(aucune sortie)', ton: 'dim' }),
  }
  const enInvite = etape === 'attente' || etape === 'appui'
  // Pendant le contrôle, l'invite qui va venir est déjà posée, invisible, inerte et hors de l'arbre d'accessibilité : elle tient
  // sa place, et son arrivée ne pousse la page à aucune largeur. Après un geste, le cadre peut grandir, par le bas.
  const reserve = etape === 'controle'
  const repondu = choice !== null && !refused

  return (
    <div className="validation-demo">
      <Segmented label="Ce que fait la commande" value={kind} onChange={(v) => reset(v as PermKind)} options={TYPES} className="validation-types" />
      <div className="tui-cadre validation-cadre" data-cadre="tui" ref={cadre}>
        <LigneAppel appel={appel} frais={frais && refused} onFraisFini={() => setFrais(false)} live={geste} />
        {refused ? (
          <p className="validation-tui-note" data-ton="dim">
            Elle ne t’est pas proposée et rien ne s’exécute. Prométhée reçoit la raison du refus, et te dit quoi taper pour l’autoriser.
          </p>
        ) : enInvite || reserve ? (
          <div
            ref={reserve ? undefined : invite}
            className="tui-demande validation-invite"
            data-variante={danger ? 'danger' : undefined}
            data-reserve={reserve ? '' : undefined}
            aria-hidden={reserve ? true : undefined}
            inert={reserve}
            tabIndex={reserve ? undefined : 0}
            role={reserve ? undefined : 'listbox'}
            aria-label={reserve ? undefined : 'Veux-tu exécuter cette commande ?'}
            aria-activedescendant={reserve ? undefined : `${base}-option-${selected}`}
            onKeyDown={reserve ? undefined : onKeyDown}
          >
            <b data-ton={danger ? 'danger' : 'accent'}>Exécuter une commande</b>
            {'\n\n  '}
            <b>{perm.cmd}</b>
            {'\n  '}
            <span data-ton="dim">{perm.why}</span>
            {'\n\n  '}
            <b data-ton={danger ? 'alerte' : 'ok'}>{danger ? '▲ sensible' : '● lecture'}</b>
            <span data-ton="dim"> · politique stricte</span>
            {danger ? <span data-ton="dim">{'\n    écrit\u00a0: C:\\Users\\toi\\Desktop\\notes.txt'}</span> : null}
            {danger ? (
              <>
                {'\n\n  '}
                <b data-ton="danger">⚠ Cette commande peut modifier ou supprimer des choses sur ta machine{'\u00a0'}: lis-la bien.</b>
              </>
            ) : null}
            <p className="tui-demande-question">
              <b>Veux-tu exécuter cette commande{'\u00a0'}?</b>
            </p>
            {options.map(([value, label], i) => (
              <div
                key={value}
                id={reserve ? undefined : `${base}-option-${i}`}
                role={reserve ? undefined : 'option'}
                aria-selected={reserve ? undefined : i === selected}
                className="tui-option validation-option"
                data-choisi={i === selected ? '' : undefined}
                data-appui={etape === 'appui' && i === selected ? '' : undefined}
                onClick={reserve ? undefined : () => choisir(value, false)}
                onMouseEnter={
                  reserve
                    ? undefined
                    : () => {
                        if (!choice) setSelected(i)
                      }
                }
              >
                {i === selected ? '❯' : ' '} {i + 1}. {label}
              </div>
            ))}
          </div>
        ) : choice === 'no' && etape === 'refusee' ? (
          <p className="validation-tui-note" data-ton="dim">
            Prométhée attend que tu lui dises quoi faire autrement.
          </p>
        ) : choice === 'always' && etape === 'sortie' ? (
          <p className="validation-tui-note" data-ton="dim">
            Les prochaines commandes {perm.prefix} passeront sans question jusqu’à la fin de la session.
          </p>
        ) : null}
      </div>
      {refused ? (
        <p className="validation-aide">{fr('Rien à valider ici : choisis « Lit » ou « Écrit » au-dessus pour essayer les réponses.')}</p>
      ) : repondu ? (
        <div className="validation-actions">
          <Button
            ref={recommencer}
            variant="contour"
            onClick={() => {
              focusApres.current = 'invite'
              reset()
            }}
          >
            Recommencer
          </Button>
          {/* Offert une fois la réponse 2 exécutée. Il reste là pendant qu'il rejoue (sans effet) : le focus ne se perd pas. */}
          {choice === 'always' && (etape === 'sortie' || rejeu) ? (
            <Button variant="contour" aria-disabled={etape !== 'sortie' ? true : undefined} onClick={rejouer}>
              Rejouer la commande
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="validation-aide">
          {fr('Essaie : choisis une réponse dans l’encadré. Au clavier : ')}
          <Kbd>1</Kbd>, <Kbd>2</Kbd>
          {options.length === 3 ? (
            <>
              , <Kbd>3</Kbd>
            </>
          ) : null}
          , ou <Kbd>↑</Kbd> <Kbd>↓</Kbd> puis <Kbd>Entrée</Kbd>.
        </p>
      )}
    </div>
  )
}
