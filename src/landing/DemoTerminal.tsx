/**
 * Démo reconstituée de la TUI « prmt ».
 * L'interface, les commandes et les messages sont ceux de la TUI ; les sorties sont des exemples,
 * et c'est écrit au-dessus de la démo. La console web, elle, exécute réellement.
 */
import { RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Flame } from '@/components/brand.tsx'
import { cx } from '@/lib/format.ts'
import { Markdown } from '@/lib/markdown.tsx'
import { SCENARIOS, type DemoOp, type DiffLine, type ScenarioId } from './data.ts'

interface ToolView {
  id: string
  label: string
  cmd: string
  state: 'wait' | 'run' | 'ok' | 'refus'
  text: string
  /** Refus de la politique : la commande à taper pour la permettre. */
  advice?: string
  lines: readonly string[] | null
  diff: readonly DiffLine[] | null
}

type Item = { k: 'user'; text: string } | { k: 'notice'; text: string; color: string } | { k: 'tool'; tool: ToolView } | { k: 'answer'; md: string; shown: number | null }

type PromptOp = Extract<DemoOp, { t: 'prompt' }>

interface Screen {
  items: Item[]
  typed: string
  spin: { verb: string; frame: number } | null
  tasks: { items: readonly string[]; done: number } | null
  prompt: PromptOp | null
  pressed: boolean
  model: { text: string; color: string }
}

const SPINNER = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢']
const HINTS = '/aide · Shift+Tab plan · Esc interrompre · Ctrl+C ×2 quitter'
const PROMPT_HINT = '↑↓ choisir · Entrée valider (ou tape le numéro) · Esc refuser'
const blank = (): Screen => ({ items: [], typed: '', spin: null, tasks: null, prompt: null, pressed: false, model: { text: 'promethee', color: '' } })
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const reducedMotion = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function Diff({ diff }: { diff: readonly DiffLine[] }) {
  return (
    <span className="tui-diff">
      {diff.map(([kind, line], i) => (
        <span key={i} className={kind === '-' ? 'del' : kind === '+' ? 'add' : 'tui-dim'}>
          {kind === ' ' ? '  ' : `${kind} `}
          {line}
          {'\n'}
        </span>
      ))}
    </span>
  )
}

export function DemoTerminal() {
  const [scenario, setScenario] = useState<ScenarioId>('ports')
  const [screen, setScreen] = useState<Screen>(blank)
  const runId = useRef(0)
  const root = useRef<HTMLDivElement>(null)
  const chat = useRef<HTMLDivElement>(null)
  const autoplayed = useRef(false)

  const play = useCallback(async (id: ScenarioId, animate: boolean) => {
    const run = ++runId.current
    const alive = (): boolean => run === runId.current
    const s = blank()
    const commit = (): void => {
      if (alive()) setScreen({ ...s, items: [...s.items] })
    }
    const pause = async (ms: number): Promise<boolean> => {
      if (animate) await sleep(ms)
      return alive()
    }
    const tool = (toolId: string): ToolView | undefined => {
      for (const item of s.items) if (item.k === 'tool' && item.tool.id === toolId) return item.tool
      return undefined
    }
    const setTool = (toolId: string, change: Partial<ToolView>): void => {
      s.items = s.items.map((item) => (item.k === 'tool' && item.tool.id === toolId ? { k: 'tool', tool: { ...item.tool, ...change } } : item))
    }
    commit()

    for (const op of SCENARIOS[id].ops) {
      if (!alive()) return
      switch (op.t) {
        case 'type':
          if (animate) {
            for (const ch of op.text) {
              s.typed += ch
              commit()
              if (!(await pause(22 + Math.random() * 32))) return
            }
            if (!(await pause(380))) return
          }
          s.typed = ''
          s.items.push({ k: 'user', text: op.text })
          break
        case 'notice':
          s.items.push({ k: 'notice', text: op.text, color: op.color })
          break
        case 'model':
          s.model = { text: op.text, color: op.color }
          break
        case 'spin':
          if (!animate) break
          for (let elapsed = 0, frame = 0; elapsed < op.ms; elapsed += 110, frame++) {
            s.spin = { verb: op.verb, frame }
            commit()
            if (!(await pause(110))) return
          }
          s.spin = null
          break
        case 'tool':
          s.items.push({ k: 'tool', tool: { id: op.id, label: op.label, cmd: op.cmd, state: 'wait', text: op.wait ?? 'En attente de ta validation…', lines: null, diff: null } })
          break
        case 'prompt':
          if (!animate) break
          s.prompt = op
          s.pressed = false
          commit()
          if (!(await pause(op.fast ? 700 : 1700))) return
          s.pressed = true
          commit()
          if (!(await pause(280))) return
          s.prompt = null
          break
        case 'run':
          setTool(op.id, { state: 'run', text: 'Exécution…' })
          commit()
          if (!(await pause(op.ms))) return
          break
        case 'result':
          if (tool(op.id)) setTool(op.id, { state: 'ok', lines: op.lines })
          break
        case 'refus':
          // Refus de la politique : pas de demande de validation, rien ne s'exécute
          if (!(await pause(500))) return
          if (tool(op.id)) setTool(op.id, { state: 'refus', text: op.reason, advice: op.advice })
          break
        case 'text':
          if (tool(op.id)) setTool(op.id, { state: 'ok', text: op.summary, lines: null, diff: op.diff ?? null })
          break
        case 'tasks':
          s.tasks = { items: op.items, done: 0 }
          break
        case 'tick':
          if (s.tasks) s.tasks = { ...s.tasks, done: op.i + 1 }
          break
        case 'answer': {
          const index = s.items.push({ k: 'answer', md: op.md, shown: animate ? 0 : null }) - 1
          if (animate) {
            for (let shown = 0; shown < op.md.length; shown += 3) {
              s.items[index] = { k: 'answer', md: op.md, shown }
              commit()
              if (!(await pause(16))) return
            }
            s.items[index] = { k: 'answer', md: op.md, shown: null }
          }
          break
        }
      }
      commit()
    }
  }, [])

  // État complet au chargement, puis lecture animée la première fois que la démo est à l'écran.
  useEffect(() => {
    void play('ports', false)
    const el = root.current
    if (!el || reducedMotion() || typeof IntersectionObserver !== 'function') return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && !autoplayed.current) {
          autoplayed.current = true
          observer.disconnect()
          void play('ports', true)
        }
      },
      { threshold: 0.35 },
    )
    observer.observe(el)
    return () => {
      observer.disconnect()
      runId.current++
    }
  }, [play])

  useEffect(() => {
    const el = chat.current
    if (el) el.scrollTop = el.scrollHeight
  }, [screen])

  const choose = (id: ScenarioId): void => {
    autoplayed.current = true
    setScenario(id)
    void play(id, !reducedMotion())
  }

  const ids = Object.keys(SCENARIOS) as ScenarioId[]
  return (
    <div ref={root}>
      <div className="demo-barre">
        <div className="segments" role="tablist" aria-label="Scénarios de démo">
          {ids.map((id) => (
            <button key={id} type="button" role="tab" aria-selected={scenario === id} onClick={() => choose(id)}>
              {SCENARIOS[id].label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-trait btn-s" onClick={() => choose(scenario)}>
          <RotateCcw size={14} /> Rejouer
        </button>
      </div>
      <div className="tui" role="tabpanel" aria-label={`Démo : ${SCENARIOS[scenario].label}`}>
        <div className="tui-haut">
          <div className="tui-onglet">
            <Flame /> Prométhée
          </div>
          <span className="tui-plus" aria-hidden="true">
            + ⌄
          </span>
          <div className="tui-fenetre" aria-hidden="true">
            <span>─</span>
            <span>☐</span>
            <span>✕</span>
          </div>
        </div>
        <div className="tui-ecran">
          <div className="tui-fil" ref={chat}>
            <div className="tui-bienvenue">
              <b>
                <span className="tui-o">✻</span> Bienvenue dans Prométhée !
              </b>
              {'\n'}
              <span className="tui-dim">{'  IA locale de cybersécurité · hors ligne · tes données restent sur ta machine\n\n  modèle    '}</span>
              <span className="tui-ok">●</span>
              {' promethee · 8.19B Q4_K_M · prêt\n'}
              <span className="tui-dim">{'  politique '}</span>
              <span className="tui-ok">●</span>
              {' stricte · liste blanche et périmètre partagés avec la console\n'}
              <span className="tui-dim">{'  commandes '}</span>
              <span className="tui-o">tu valides chaque commande</span>
              {' avant qu’elle s’exécute'}
            </div>
            {screen.items.map((item, i) => {
              if (item.k === 'user')
                return (
                  <div key={i} className="tui-moi">
                    <span className="tui-o">❯</span> {item.text}
                  </div>
                )
              if (item.k === 'notice')
                return (
                  <div key={i} className="tui-note" style={{ color: item.color }}>
                    {item.text}
                  </div>
                )
              if (item.k === 'tool') {
                const t = item.tool
                return (
                  <div key={i} className="tui-outil" data-state={t.state}>
                    <div className="tui-outil-tete">
                      <span className="tui-pastille">⏺</span> <b>{t.label}</b>
                      <span className="tui-dim">(</span>
                      {t.cmd}
                      <span className="tui-dim">)</span>
                    </div>
                    <div className="tui-sortie">
                      <span className="tui-dim">⎿</span>
                      {t.state === 'refus' ? (
                        <pre className="tui-pli">
                          <b className="tui-rouge">✕ Refusée par la politique</b> : {t.text}
                          {t.advice ? '\n' : null}
                          {t.advice ? <span className="tui-dim">Pour la permettre : {t.advice}</span> : null}
                        </pre>
                      ) : t.lines ? (
                        <pre>{t.lines.join('\n')}</pre>
                      ) : (
                        <pre className={t.state === 'ok' ? undefined : 'tui-dim'}>
                          {t.text}
                          {t.diff ? '\n' : null}
                          {t.diff ? <Diff diff={t.diff} /> : null}
                        </pre>
                      )}
                    </div>
                  </div>
                )
              }
              return (
                <div key={i} className="tui-reponse">
                  <span className="tui-o">⏺</span>
                  {item.shown === null ? <Markdown source={item.md} /> : <div style={{ whiteSpace: 'pre-wrap' }}>{item.md.slice(0, item.shown).replace(/\*\*|`/g, '')}</div>}
                </div>
              )
            })}
          </div>
          <div className="tui-bas">
            {screen.spin ? (
              <div className="tui-spin">
                {SPINNER[screen.spin.frame % SPINNER.length]} {screen.spin.verb}… <span className="tui-dim">(Esc pour interrompre)</span>
              </div>
            ) : null}
            {screen.tasks ? (
              <div className="tui-taches">
                <b className="tui-dim">
                  Tâches {screen.tasks.done}/{screen.tasks.items.length}
                </b>
                {screen.tasks.items.map((task, i) => (
                  <div key={task} className={i < (screen.tasks?.done ?? 0) ? 'tui-dim' : undefined}>
                    {'  '}
                    <span className={i < (screen.tasks?.done ?? 0) ? 'tui-ok' : i === screen.tasks?.done ? 'tui-o' : 'tui-dim'}>{i < (screen.tasks?.done ?? 0) ? '☑' : '☐'}</span> <span className={i > (screen.tasks?.done ?? 0) ? 'tui-dim' : undefined}>{task}</span>
                  </div>
                ))}
              </div>
            ) : null}
            {screen.prompt ? (
              <div className="tui-invite">
                <div className="tui-o">
                  <b>{screen.prompt.title}</b>
                </div>
                {'\n'}
                {screen.prompt.body.map(([kind, text], i) =>
                  kind === 'lecture' || kind === 'sensible' ? (
                    // Verdict de la politique : un signe et un mot, puis le mode
                    <div key={i}>
                      {'\n  '}
                      <b className={kind === 'lecture' ? 'tui-ok' : 'tui-alerte'}>{kind === 'lecture' ? '● lecture' : '▲ sensible'}</b>
                      <span className="tui-dim"> · {text}</span>
                    </div>
                  ) : (
                    <div key={i} className={kind === 'dim' ? 'tui-dim' : undefined}>
                      {'  '}
                      {kind === 'b' ? <b>{text}</b> : text}
                    </div>
                  ),
                )}
                {screen.prompt.diff ? (
                  <>
                    {'\n'}
                    <Diff diff={screen.prompt.diff} />
                  </>
                ) : null}
                <div className="tui-question">
                  <b>{screen.prompt.q}</b>
                </div>
                {screen.prompt.opts.map((opt, i) => (
                  <div key={opt} className={cx('tui-choix', i === 0 && 'sel', i === 0 && screen.pressed && 'appui')}>
                    {i === 0 ? '❯' : ' '} {i + 1}. {opt}
                  </div>
                ))}
              </div>
            ) : (
              <div className="tui-saisie">
                <span className="tui-o">
                  <b>❯</b>
                </span>
                <span>
                  {screen.typed}
                  <span className="tui-caret" />
                </span>
              </div>
            )}
            <div className="tui-statut">
              <span>{screen.prompt ? PROMPT_HINT : HINTS}</span>
              <span>
                <span style={{ color: screen.model.color || 'var(--tui-o)' }}>{screen.model.text}</span> · politique stricte
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
