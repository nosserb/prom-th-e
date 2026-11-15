/**
 * Terminal de la console (P3 : ARB 3.3, UX 4.2, RESP 5.2, MVT 13 à 17).
 *
 * Chaque commande suit le même chemin : analyse par le serveur, verdict de la politique, confirmation humaine, puis exécution
 * réelle avec la sortie affichée au fil de l'eau. Un refus se montre dans l'écran par son issue, sans dialogue.
 *
 * La page tient dans la fenêtre (à partir de 30 rem de haut) : en-tête d'une rangée, puis l'écran qui prend la hauteur restante,
 * la rangée de saisie et la légende des niveaux. Le panneau Exemples, Historique, Aide est une colonne de 320 px à partir de
 * 56 rem de conteneur, un volet sinon. Un seul DOM pour le panneau : il est dans la colonne ou dans le volet, jamais les deux.
 * L'écran est le journal de la page (`role="log"`) : c'est lui qui annonce, aucune autre région ne répète « Réussie, code 0 » ou un refus.
 */
import { CircleStop, CornerDownLeft, FolderOpen, ListChecks } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import type { ExecEvent, JournalEntry, Preview, Settings } from '@shared/types.ts'
import { Button } from '@/components/Button.tsx'
import { Kbd, Output, Ps } from '@/components/Code.tsx'
import { aConfirmer, CommandConfirm, type PreviewAConfirmer } from '@/components/CommandConfirm.tsx'
import { Textarea } from '@/components/Field.tsx'
import { Empty, ErrorBlock, Loading, Message } from '@/components/Message.tsx'
import { Volet } from '@/components/Overlay.tsx'
import { Issue, Level } from '@/components/Status.tsx'
import { TabPanel, Tabs } from '@/components/Tabs.tsx'
import { duration, num } from '@/lib/format.ts'
import { href } from '@/lib/router.ts'
import { PAS_CONTENEUR_REM, pxParRem, SEUILS_FENETRE_REM, useAuMoins } from '@/lib/seuils.ts'
import { ECARTEE_PAR_TOI, issueDeLaFin, niveauDuRisque } from '@/lib/tons.ts'
import { api, apiStream, errorMessage } from '@/services/api.ts'
import { commencerActivite, useConnection, useLoad, usePlatformStatus, useToast } from '@/services/stores.tsx'
import { ActionDeBarre, useActionDeBarre } from './actionDeBarre.tsx'
import { Refus } from './command.tsx'
import '@/styles/console/terminal.css'

type EntryStatus = 'analyzing' | 'awaiting' | 'running' | 'done' | 'refused' | 'dismissed' | 'error'

interface Chunk {
  stream: 'stdout' | 'stderr'
  text: string
}

interface CommandEntry {
  kind: 'command'
  id: number
  command: string
  cwd: string
  status: EntryStatus
  preview: Preview | null
  output: Chunk[]
  execId: string | null
  startedAt: number | null
  end: Extract<ExecEvent, { type: 'end' }> | null
  error: string | null
}

interface NoteEntry {
  kind: 'note'
  id: number
  tone: 'info' | 'erreur'
  text: string
}

type Entry = CommandEntry | NoteEntry

const MAX_OUTPUT = 400_000

const EXAMPLES: readonly { label: string; command: string }[] = [
  { label: 'Ports en écoute', command: 'Get-NetTCPConnection -State Listen | Select-Object LocalAddress, LocalPort, OwningProcess | Sort-Object LocalPort' },
  { label: 'Configuration réseau', command: 'ipconfig /all' },
  { label: 'État du pare-feu', command: 'Get-NetFirewallProfile | Select-Object Name, Enabled' },
  { label: 'Processus les plus gourmands', command: 'Get-Process | Sort-Object CPU -Descending | Select-Object -First 10 Name, Id, CPU' },
  { label: 'Comptes locaux', command: 'Get-LocalUser | Select-Object Name, Enabled, LastLogon' },
  { label: 'Identité et privilèges', command: 'whoami /all' },
  { label: 'Résolution DNS', command: 'Resolve-DnsName example.org' },
  { label: 'Modèles Ollama installés', command: 'ollama list' },
]

/** Ce que le terminal traite lui-même, sans PowerShell. Une seule source pour l'onglet Aide et pour la commande `aide`. */
const COMMANDES_DU_TERMINAL: readonly { cle: string; role: string }[] = [
  { cle: 'cd <dossier>', role: 'changer de dossier (dans tes dossiers autorisés)' },
  { cle: 'clear', role: 'effacer l’affichage' },
  { cle: 'aide', role: 'afficher ce rappel' },
]

const TOUCHES: readonly { touches: readonly string[]; lien: string; role: string }[] = [
  { touches: ['Entrée'], lien: '', role: 'analyser puis exécuter' },
  { touches: ['Maj', 'Entrée'], lien: ' + ', role: 'nouvelle ligne' },
  { touches: ['↑', '↓'], lien: ' / ', role: 'historique' },
  { touches: ['Échap'], lien: '', role: 'annuler la commande en cours' },
]

const AUTRE_SAISIE = 'Toute autre saisie est une commande PowerShell. Elle est analysée, puis classée dans l’un de ces niveaux\u00a0:'
const JAMAIS = ['Invoke-Expression', 'cmd', 'powershell'] as const

const HELP = [
  'Commandes du terminal',
  ...COMMANDES_DU_TERMINAL.map((c) => `  ${c.cle.padEnd(14)} ${c.role}`),
  '',
  'Touches',
  ...TOUCHES.map((t) => `  ${t.touches.join(t.lien).padEnd(14)} ${t.role}`),
  '',
  AUTRE_SAISIE,
].join('\n')

function appendChunk(output: Chunk[], chunk: Chunk): Chunk[] {
  const last = output[output.length - 1]
  const next = last && last.stream === chunk.stream ? [...output.slice(0, -1), { stream: last.stream, text: last.text + chunk.text }] : [...output, chunk]
  let size = next.reduce((n, c) => n + c.text.length, 0)
  while (size > MAX_OUTPUT && next.length > 1) size -= next.shift()?.text.length ?? 0
  return next
}

/** L'invite d'un bloc : le dernier dossier du chemin, puis le chevron, caché au lecteur d'écran. */
const dossierDeLInvite = (cwd: string): string => cwd.split('\\').pop() || cwd

/** Secondes écoulées depuis `depuis`, relues chaque seconde (MVT 13). Rien sous une seconde. */
function useSecondes(depuis: number | null): number | null {
  const [maintenant, setMaintenant] = useState(() => Date.now())
  useEffect(() => {
    if (depuis === null) return
    const minuterie = setInterval(() => setMaintenant(Date.now()), 1000)
    return () => clearInterval(minuterie)
  }, [depuis])
  return depuis === null ? null : Math.max(0, Math.floor((maintenant - depuis) / 1000))
}

const secondes = (s: number): string => (s < 60 ? `${s}\u00a0s` : `${Math.floor(s / 60)}\u00a0min ${s % 60}\u00a0s`)

/**
 * Un bloc de l'écran : l'invite et la commande, puis ce qui arrive (sortie, refus, erreur), puis la ligne d'état. La ligne
 * d'état porte l'issue : son carré dans la marge de 24 px, son mot, la durée, puis le niveau (V8). Pas de boîte.
 * Un refus et une erreur sont des messages : leur marque est dans la même marge.
 */
function BlocCommande({ entry, onCancel }: { entry: CommandEntry; onCancel(): void }) {
  const { end, preview } = entry
  const niveau = preview ? niveauDuRisque(preview.verdict.level) : null
  const ecoule = useSecondes(entry.status === 'running' ? entry.startedAt : null)
  const fin = end ? issueDeLaFin(end) : null
  return (
    <div className="terminal-cmd" data-etat={entry.status} aria-busy={entry.status === 'running' ? true : undefined}>
      <div className="terminal-invite">
        <span className="terminal-prompt">
          {dossierDeLInvite(entry.cwd)}
          <span aria-hidden="true"> ❯</span>
        </span>
        <Ps as="bloc" className="terminal-tapee" code={entry.command} />
      </div>
      {entry.status === 'analyzing' ? <Loading label="Analyse de la commande" /> : null}
      {entry.status === 'refused' && entry.preview ? <Refus verdict={entry.preview.verdict} frais className="terminal-pleine" /> : null}
      {entry.output.length > 0 ? (
        <Output className="terminal-sortie">
          {entry.output.map((c, i) =>
            c.stream === 'stderr' ? (
              <span key={i} className="terminal-err">
                {c.text}
              </span>
            ) : (
              c.text
            ),
          )}
        </Output>
      ) : null}
      {entry.status === 'error' ? (
        <Message issue="echec" word="Échec" className="terminal-pleine">
          {entry.error ?? 'Erreur inconnue.'}
        </Message>
      ) : null}
      {entry.status === 'awaiting' ? (
        <p className="terminal-etat">
          <Issue kind="a-toi" />
        </p>
      ) : null}
      {entry.status === 'dismissed' ? (
        <p className="terminal-etat">
          <Issue kind={ECARTEE_PAR_TOI.kind} mot={ECARTEE_PAR_TOI.mot} />
        </p>
      ) : null}
      {entry.status === 'running' ? (
        <p className="terminal-etat">
          <Issue kind="en-cours" detail={ecoule !== null && ecoule >= 1 ? secondes(ecoule) : undefined} />
          <Button size="s" className="terminal-arreter" icon={<CircleStop aria-hidden="true" />} onClick={onCancel}>
            Annuler
          </Button>
        </p>
      ) : null}
      {fin && end ? (
        <p className="terminal-etat">
          <Issue kind={fin.kind} mot={fin.mot} />
          <span>{duration(end.durationMs)}</span>
          {niveau ? <Level level={niveau} /> : null}
          {end.truncated ? <span>sortie coupée à 1{'\u00a0'}Mo</span> : null}
          {entry.output.length === 0 && !end.cancelled ? <span>aucune sortie</span> : null}
        </p>
      ) : null}
    </div>
  )
}

/**
 * Large : la page a au moins 56 rem de contenu, le panneau est une colonne. Mesuré sur la boîte de contenu du conteneur de
 * requêtes « page » (.vue-contenu), comme la requête de terminal.css, avant la première image puis à chaque changement.
 * Sans ResizeObserver (jsdom), rien à mesurer : la mise en page large, sans volet.
 */
function useLarge(conteneur: RefObject<HTMLElement | null>): boolean {
  const [large, setLarge] = useState(() => typeof ResizeObserver === 'undefined')
  useLayoutEffect(() => {
    const el = conteneur.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const seuil = (): number => PAS_CONTENEUR_REM[2] * pxParRem()
    const style = getComputedStyle(el)
    setLarge(el.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight) >= seuil())
    const ro = new ResizeObserver(([e]) => {
      if (e) setLarge(e.contentRect.width >= seuil())
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [conteneur])
  return large
}

type IdOnglet = 'exemples' | 'historique' | 'aide'
const ONGLETS: readonly { id: IdOnglet; label: string }[] = [
  { id: 'exemples', label: 'Exemples' },
  { id: 'historique', label: 'Historique' },
  { id: 'aide', label: 'Aide' },
]

interface PanneauProps {
  onglet: IdOnglet
  onOnglet(id: IdOnglet): void
  onChoisir(command: string): void
  past: readonly string[]
  journalCharge: boolean
  autorisees: number | null
  verrouillees: number | null
  lectureAussitot: boolean
}

/** Exemples, Historique, Aide, puis le rappel de la politique en pied (UX 4.2). Dans la colonne ou dans le volet. */
function Panneau({ onglet, onOnglet, onChoisir, past, journalCharge, autorisees, verrouillees, lectureAussitot }: PanneauProps) {
  const base = useId()
  return (
    <>
      <Tabs id={base} label="Aide à la saisie" value={onglet} onChange={(id) => onOnglet(id as IdOnglet)} tabs={ONGLETS} />
      <div className="terminal-panneau-defile">
        <TabPanel tabs={base} id="exemples" active={onglet === 'exemples'}>
          <ul className="terminal-exemples">
            {EXAMPLES.map((ex) => (
              <li key={ex.command}>
                <button type="button" className="terminal-exemple" onClick={() => onChoisir(ex.command)}>
                  <span className="terminal-exemple-nom">{ex.label}</span>
                  <Ps code={ex.command} />
                </button>
              </li>
            ))}
          </ul>
        </TabPanel>
        <TabPanel tabs={base} id="historique" active={onglet === 'historique'}>
          {past.length > 0 ? (
            <ul className="terminal-exemples">
              {past.map((command) => (
                <li key={command}>
                  <button type="button" className="terminal-exemple" onClick={() => onChoisir(command)}>
                    <Ps code={command} />
                  </button>
                </li>
              ))}
            </ul>
          ) : journalCharge ? (
            <Loading label="Lecture du journal" />
          ) : (
            <Empty>Aucune commande pour l’instant. Celles que tu lances s’ajoutent ici, lues dans le journal.</Empty>
          )}
        </TabPanel>
        <TabPanel tabs={base} id="aide" active={onglet === 'aide'}>
          <div className="terminal-aide-corps">
            <dl className="terminal-aide-liste">
              {COMMANDES_DU_TERMINAL.map((c) => (
                <div key={c.cle} className="terminal-aide-ligne">
                  <dt>
                    <Ps code={c.cle} />
                  </dt>
                  <dd>{c.role}</dd>
                </div>
              ))}
            </dl>
            <dl className="terminal-aide-liste">
              {TOUCHES.map((t) => (
                <div key={t.role} className="terminal-aide-ligne">
                  <dt>
                    {t.touches.map((k, i) => (
                      <span key={k}>
                        {i > 0 ? t.lien : null}
                        <Kbd>{k}</Kbd>
                      </span>
                    ))}
                  </dt>
                  <dd>{t.role}</dd>
                </div>
              ))}
            </dl>
            <div className="terminal-aide-corps-niveaux">
              <p className="terminal-aide-phrase">{AUTRE_SAISIE}</p>
              <dl className="terminal-aide-liste">
                {suitesDesNiveaux(lectureAussitot).map((l) => (
                  <div key={l.level} className="terminal-aide-ligne">
                    <dt>
                      <Level level={l.level} />
                    </dt>
                    <dd>{l.suite}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <p className="phrase-note">
              Jamais exécutés{'\u00a0'}:{' '}
              {JAMAIS.map((nom) => (
                <span key={nom}>
                  <Ps code={nom} />,{' '}
                </span>
              ))}
              appels .NET, scripts lancés par chemin.
            </p>
          </div>
        </TabPanel>
      </div>
      <p className="phrase-note terminal-politique">
        Refus par défaut
        {autorisees !== null && verrouillees !== null ? ` : ${num(autorisees)}\u00a0commandes autorisées, ${num(verrouillees)}\u00a0destructrices` : ''}.{' '}
        <a className="terminal-lien" href={href({ page: 'settings', partie: 'liste-blanche' })}>
          Voir la liste blanche
        </a>
      </p>
    </>
  )
}

/** Les quatre niveaux et ce que chacun entraîne. Une seule source pour la légende et pour l'onglet Aide (CD, C-arbitrage-P3-P7 §8). */
const suitesDesNiveaux = (lectureAussitot: boolean): readonly { level: 'read' | 'sensitive' | 'destructive' | 'forbidden'; suite: string }[] => [
  { level: 'read', suite: lectureAussitot ? 'lancée aussitôt' : 'après ton accord' },
  { level: 'sensitive', suite: 'case à cocher' },
  { level: 'destructive', suite: 'refusée par défaut' },
  { level: 'forbidden', suite: 'refusée' },
]

/**
 * Vrai quand la légende entière, suites comprises, tient sur une ligne de sa liste (CD, C-arbitrage-P3-P7 §8). Mesure au pixel
 * dans la police réelle, plutôt qu'un seuil de conteneur : les pas admis sont 28, 44 et 56 rem (`lib/seuils.ts`), et la ligne
 * resserrée en demande 39,6. Une suite cachée garde son texte dans la mise en page : un `Range` en donne la largeur.
 */
function useSuitesTiennent(liste: RefObject<HTMLUListElement | null>, texte: string): boolean {
  const [tiennent, setTiennent] = useState(false)
  useLayoutEffect(() => {
    const ul = liste.current
    if (!ul || typeof ResizeObserver === 'undefined') return
    const mesurer = (): void => {
      const items = [...ul.children] as HTMLElement[]
      let total = (Number.parseFloat(getComputedStyle(ul).columnGap) || 0) * (items.length - 1)
      for (const li of items) {
        const parties = [...li.children]
        total += (Number.parseFloat(getComputedStyle(li).columnGap) || 0) * (parties.length - 1)
        for (const partie of parties) {
          const r = document.createRange()
          r.selectNodeContents(partie)
          total += r.getBoundingClientRect().width
        }
      }
      // Un pixel de marge pour l'arrondi : jamais de seconde ligne.
      setTiennent(total + 1 <= ul.getBoundingClientRect().width)
    }
    mesurer()
    const ro = new ResizeObserver(mesurer)
    ro.observe(ul)
    void document.fonts?.ready.then(mesurer)
    return () => ro.disconnect()
  }, [liste, texte])
  return tiennent
}

/**
 * La légende des quatre niveaux, sous la saisie (ARB 3.3 point 3) : le mot et ce qu'il entraîne, quand la ligne entière tient.
 * Sinon les mots seuls à l'œil, la suite reste lue, et deux par ligne sous 28 rem. Aucun « commande destructrice » ici : le
 * refus l'écrit seul.
 */
function Legende({ lectureAussitot }: { lectureAussitot: boolean }) {
  const liste = useRef<HTMLUListElement>(null)
  const lignes = suitesDesNiveaux(lectureAussitot)
  const suites = useSuitesTiennent(liste, lignes.map((l) => l.suite).join())
  return (
    <ul ref={liste} className="terminal-niveaux" aria-label="Niveaux des commandes" data-suites={suites ? '' : undefined}>
      {lignes.map((l) => (
        <li key={l.level} className="terminal-niveau">
          <Level level={l.level} />{' '}
          <span className="terminal-niveau-suite">{l.suite}</span>
        </li>
      ))}
    </ul>
  )
}

export default function TerminalPage() {
  const status = usePlatformStatus()
  const { report } = useConnection()
  const toast = useToast()
  const settings = useLoad<Settings>('/api/settings')
  const lectureAussitot = settings.data?.engine.confirmRead === false
  const journal = useLoad<{ entries: JournalEntry[] }>('/api/journal?kind=command&limit=40')
  const [cwd, setCwd] = useState<string | null>(null)
  const [entries, setEntries] = useState<Entry[]>([])
  const [value, setValue] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [cursor, setCursor] = useState<number | null>(null)
  // La confirmation reste montée le temps de sa sortie (MVT M6) : `dialogue` garde la commande, `ouvert` dit si elle attend.
  const [dialogue, setDialogue] = useState<{ id: number; preview: PreviewAConfirmer } | null>(null)
  const [ouvert, setOuvert] = useState(false)
  const [onglet, setOnglet] = useState<IdOnglet>('exemples')
  const [volet, setVolet] = useState(false)
  // Le volet : à droite (360 px), en feuille basse sous 37,5 rem de fenêtre (RESP 5.2).
  const pasEtroit = useAuMoins(SEUILS_FENETRE_REM.etroit)
  const nextId = useRef(1)
  const page = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true)
  // Rendre le focus au champ après la fermeture d'un calque : le calque rend d'abord le focus à ce qui l'avait avant lui.
  const auChamp = useRef(false)
  const large = useLarge(page)
  // En forme étroite, la barre haute de l'ossature nomme la page et porte « Exemples » (RESP 5.1, C-P1 §10).
  const dansLaBarre = useActionDeBarre()

  useEffect(() => {
    api<{ cwd: string }>('GET', '/api/engine/cwd')
      .then((r) => setCwd(r.cwd))
      .catch((err: unknown) => {
        report(err)
        setEntries((list) => [...list, { kind: 'note', id: nextId.current++, tone: 'erreur', text: errorMessage(err) }])
      })
  }, [report])

  const engineDown = status !== null && !status.engine.available
  const pret = cwd !== null && !engineDown

  // Focus sur le champ dès qu'il s'active, à l'arrivée du dossier courant (UX 4.2, critère 22).
  useEffect(() => {
    if (pret) input.current?.focus()
  }, [pret])

  // Le calque fermé a rendu le focus à ce qui l'avait avant lui (le champ, « Analyser », « Exemples ») : on le rend au champ.
  useEffect(() => {
    if (!ouvert && !volet && auChamp.current) {
      auChamp.current = false
      input.current?.focus()
    }
  }, [ouvert, volet])

  // Le volet n'existe pas en mise en page large.
  useEffect(() => {
    if (large) setVolet(false)
  }, [large])

  // L'affichage suit la sortie, sauf si tu es remonté pour lire.
  useEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [entries])

  const past = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const e of journal.data?.entries ?? []) {
      const command = typeof e.data?.command === 'string' ? e.data.command : null
      if (command && !seen.has(command)) {
        seen.add(command)
        out.push(command)
      }
    }
    return out.slice(0, 20)
  }, [journal.data])

  const patch = useCallback((id: number, update: (entry: CommandEntry) => CommandEntry) => {
    setEntries((list) => list.map((e) => (e.kind === 'command' && e.id === id ? update(e) : e)))
  }, [])
  const note = useCallback((text: string, tone: NoteEntry['tone'] = 'info') => {
    setEntries((list) => [...list, { kind: 'note', id: nextId.current++, tone, text }])
  }, [])

  const run = useCallback(
    async (id: number, preview: Preview, acknowledge: boolean, confirmation: 'human' | 'auto') => {
      patch(id, (e) => ({ ...e, status: 'running', startedAt: Date.now() }))
      // La flamme du menu vacille tant que la commande tourne (MVT 18).
      const finActivite = commencerActivite()
      try {
        await apiStream<ExecEvent>('/api/engine/run', { ticket: preview.ticket, confirm: true, acknowledge, confirmation }, (event) => {
          if (event.type === 'start') patch(id, (e) => ({ ...e, execId: event.execId }))
          else if (event.type === 'out') patch(id, (e) => ({ ...e, output: appendChunk(e.output, { stream: event.stream, text: event.text }) }))
          else if (event.type === 'end') patch(id, (e) => ({ ...e, status: 'done', end: event }))
          else patch(id, (e) => ({ ...e, status: 'error', error: event.message }))
        })
        patch(id, (e) => (e.status === 'running' ? { ...e, status: 'error', error: 'La connexion s’est interrompue avant la fin de la commande.' } : e))
      } catch (err) {
        report(err)
        patch(id, (e) => ({ ...e, status: 'error', error: errorMessage(err) }))
      } finally {
        finActivite()
      }
      journal.reload()
    },
    [patch, report, journal],
  )

  const submit = useCallback(
    async (raw: string) => {
      const command = raw.trim()
      if (!command || cwd === null) return
      setValue('')
      setCursor(null)
      setHistory((h) => (h[h.length - 1] === command ? h : [...h, command].slice(-100)))
      stick.current = true

      if (/^(clear|cls)$/i.test(command)) return setEntries([])
      if (/^(aide|help|\?)$/i.test(command)) return note(HELP)
      const cd = /^(?:cd|chdir|sl|set-location)(?:\s+(.+))?$/i.exec(command)
      if (cd) {
        const target = cd[1]?.trim().replace(/^["']|["']$/g, '')
        if (!target) return note(cwd)
        try {
          const next = await api<{ cwd: string }>('POST', '/api/engine/cwd', { from: cwd, to: target })
          setCwd(next.cwd)
          note(`Dossier courant\u00a0: ${next.cwd}`)
        } catch (err) {
          report(err)
          note(errorMessage(err), 'erreur')
        }
        return
      }

      const id = nextId.current++
      setEntries((list) => [...list, { kind: 'command', id, command, cwd, status: 'analyzing', preview: null, output: [], execId: null, startedAt: null, end: null, error: null }])
      try {
        const preview = await api<Preview>('POST', '/api/engine/preview', { command, cwd })
        if (!preview.ticket || !aConfirmer(preview)) {
          patch(id, (e) => ({ ...e, status: 'refused', preview }))
          return
        }
        patch(id, (e) => ({ ...e, status: 'awaiting', preview }))
        if (preview.verdict.level === 'read' && settings.data?.engine.confirmRead === false) void run(id, preview, false, 'auto')
        else {
          setDialogue({ id, preview })
          setOuvert(true)
        }
      } catch (err) {
        report(err)
        patch(id, (e) => ({ ...e, status: 'error', error: errorMessage(err) }))
      }
    },
    [cwd, note, patch, report, run, settings.data],
  )

  const cancel = useCallback(
    async (entry: CommandEntry) => {
      if (!entry.execId) return
      try {
        await api('POST', '/api/engine/cancel', { execId: entry.execId })
      } catch (err) {
        toast('erreur', 'Annulation impossible', errorMessage(err))
      }
    },
    [toast],
  )

  const running = entries.find((e): e is CommandEntry => e.kind === 'command' && e.status === 'running')

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void submit(value)
    } else if (e.key === 'Escape' && running) {
      e.preventDefault()
      void cancel(running)
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !value.includes('\n') && history.length > 0) {
      e.preventDefault()
      const index = cursor === null ? (e.key === 'ArrowUp' ? history.length - 1 : null) : cursor + (e.key === 'ArrowUp' ? -1 : 1)
      if (index === null || index >= history.length) {
        setCursor(null)
        setValue('')
      } else {
        const clamped = Math.max(0, index)
        setCursor(clamped)
        setValue(history[clamped] ?? '')
      }
    }
  }

  /** Un exemple ou une commande de l'historique remplit le champ, ferme le volet et rend le focus au champ (RESP 5.2). */
  const choisir = (command: string): void => {
    setValue(command)
    setCursor(null)
    if (volet) {
      auChamp.current = true
      setVolet(false)
    } else input.current?.focus()
  }


  const fermerDialogue = (): void => {
    auChamp.current = true
    setOuvert(false)
  }

  const panneau: ReactNode = (
    <Panneau
      onglet={onglet}
      onOnglet={setOnglet}
      onChoisir={choisir}
      past={past}
      journalCharge={journal.loading}
      autorisees={status ? status.policy.read + status.policy.sensitive : null}
      verrouillees={status ? status.policy.destructive : null}
      lectureAussitot={lectureAussitot}
    />
  )

  // Un seul bouton : dans la barre haute en forme étroite, dans la ligne d'état sinon, et aucun quand le panneau est en colonne.
  const exemples = large ? null : (
    <Button
      size={dansLaBarre ? undefined : 's'}
      icon={<ListChecks aria-hidden="true" />}
      className="terminal-ouvrir"
      aria-haspopup="dialog"
      aria-expanded={volet}
      onClick={() => setVolet(true)}
    >
      Exemples
    </Button>
  )

  return (
    <div className="vue terminal-vue">
      <div ref={page} className="vue-contenu terminal-page">
        <ActionDeBarre>{exemples}</ActionDeBarre>
        <header className="terminal-entete" data-barre={dansLaBarre ? '' : undefined}>
          <h1 className={dansLaBarre ? 't-titre-2 terminal-titre sr' : 't-titre-2 terminal-titre'} tabIndex={-1}>
            Terminal
          </h1>
          <p className="terminal-moteur">
            {status?.engine.version ? <span className="terminal-version">PowerShell {status.engine.version}</span> : null}
            <span>{status?.engine.constrained === false ? 'langage complet' : 'langage contraint'}</span>
          </p>
          <p className="terminal-cwd">
            <FolderOpen aria-hidden="true" />
            <span className="terminal-chemin">
              <span className="sr">Dossier courant : </span>
              <bdi>{cwd ?? '…'}</bdi>
            </span>
          </p>
          {dansLaBarre ? null : exemples}
        </header>

        {engineDown ? <ErrorBlock message={`Le moteur d’exécution n’est pas disponible : ${(status.engine.error ?? 'PowerShell ne répond pas').replace(/\.$/, '')}. Aucune commande ne peut s’exécuter.`} /> : null}

        <div className="terminal-corps">
          <div className="terminal-poste">
            <div
              ref={scroller}
              className="terminal-affichage"
              role="log"
              aria-label="Écran du terminal"
              onScroll={(e) => {
                const el = e.currentTarget
                stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
              }}
              onClick={(e) => {
                if (e.target === e.currentTarget) input.current?.focus()
              }}
            >
              {entries.length === 0 ? <p className="terminal-vide">Tape une commande PowerShell ou choisis un exemple.</p> : null}
              {entries.map((entry) =>
                entry.kind === 'note' ? (
                  entry.tone === 'erreur' ? (
                    <Message key={entry.id} issue="echec" word="Échec">
                      {entry.text}
                    </Message>
                  ) : (
                    <pre key={entry.id} className="terminal-note">
                      {entry.text}
                    </pre>
                  )
                ) : (
                  <BlocCommande key={entry.id} entry={entry} onCancel={() => void cancel(entry)} />
                ),
              )}
            </div>

            {/* Un appui sur le bord de la rangée donne le focus au champ : la cible est la rangée entière (recette P3, 3.5). */}
            <div
              className="terminal-ligne"
              onClick={(e) => {
                if (!(e.target as Element).closest('button, textarea')) input.current?.focus()
              }}
            >
              <span className="terminal-vive" aria-hidden="true">
                ❯
              </span>
              <div className="terminal-zone">
                <div className="terminal-reflet" aria-hidden="true">
                  <Ps as="bloc" className="terminal-reflet-code" code={`${value}​`} />
                </div>
                <Textarea
                  ref={input}
                  mono
                  className="terminal-champ"
                  value={value}
                  onChange={(e) => {
                    setValue(e.target.value)
                    setCursor(null)
                  }}
                  onKeyDown={onKeyDown}
                  rows={1}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoComplete="off"
                  autoCorrect="off"
                  disabled={!pret}
                  placeholder={cwd === null ? 'Connexion au moteur…' : 'Get-Process'}
                  aria-label="Commande PowerShell"
                />
              </div>
              <Button className="terminal-analyser" icon={<CornerDownLeft aria-hidden="true" />} onClick={() => void submit(value)} disabled={!value.trim() || !pret}>
                <span className="terminal-analyser-mot">Analyser</span>
              </Button>
            </div>

            <Legende lectureAussitot={lectureAussitot} />
          </div>

          {large ? (
            <aside className="terminal-panneau" aria-label="Exemples, historique et aide">
              {panneau}
            </aside>
          ) : null}
        </div>
      </div>

      {large ? null : (
        <Volet side={pasEtroit ? 'droite' : 'bas'} title="Exemples, historique et aide" open={volet} onClose={() => setVolet(false)}>
          <div className="terminal-volet">{panneau}</div>
        </Volet>
      )}

      {dialogue ? (
        <CommandConfirm
          open={ouvert}
          preview={dialogue.preview}
          origine="toi"
          onCancel={() => {
            patch(dialogue.id, (e) => ({ ...e, status: 'dismissed' }))
            fermerDialogue()
          }}
          onConfirm={(acquitte) => {
            fermerDialogue()
            void run(dialogue.id, dialogue.preview, acquitte, 'human')
          }}
        />
      ) : null}
    </div>
  )
}
