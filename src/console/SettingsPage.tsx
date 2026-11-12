/** Réglages : cerveau, moteur d'exécution, dossiers autorisés, liste blanche. */
import { Brain, Cpu, FolderOpen, Lock, LockOpen, Plus, Search, Server, ShieldCheck, Trash2 } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import type { CatalogItem, CatalogLevel, ModelInfo, Settings } from '@shared/types.ts'
import type { SettingsPatch } from '@shared/schemas.ts'
import { Callout, ErrorBlock, Modal, Skeleton, Spinner } from '@/components/ui.tsx'
import { cx, fr, num } from '@/lib/format.ts'
import { api, errorMessage } from '@/services/api.ts'
import { useLoad, useStatus, useToast } from '@/services/stores.tsx'
import { PageHead } from './Shell.tsx'

const LEVEL: Record<CatalogLevel, { label: string; tone: string; help: string }> = {
  read: { label: 'Lecture', tone: 'badge-ok', help: 'exécutable après confirmation simple' },
  sensitive: { label: 'Sensible', tone: 'badge-alerte', help: 'confirmation renforcée' },
  destructive: { label: 'Destructrice', tone: 'badge-danger', help: 'refusée tant que tu ne la débloques pas' },
  forbidden: { label: 'Interdite', tone: '', help: 'jamais exécutable depuis Prométhée' },
}

type LevelFilter = CatalogLevel | 'all'

export default function SettingsPage() {
  const settings = useLoad<Settings>('/api/settings')
  const policy = useLoad<{ items: CatalogItem[] }>('/api/policy')
  const { status, refresh } = useStatus()
  const models = useLoad<{ installed: ModelInfo[]; selected: string | null }>(status?.ollama.available ? '/api/models' : null, [status?.ollama.available])
  const toast = useToast()
  const [saving, setSaving] = useState(false)
  const [query, setQuery] = useState('')
  const [level, setLevel] = useState<LevelFilter>('all')
  const [unlocking, setUnlocking] = useState<CatalogItem | null>(null)
  const [typed, setTyped] = useState('')
  const [newRoot, setNewRoot] = useState('')
  const [newCommand, setNewCommand] = useState('')
  const [newLevel, setNewLevel] = useState<'read' | 'sensitive'>('sensitive')
  const [url, setUrl] = useState<string | null>(null)

  // Le réglage change à l'écran tout de suite, puis prend la valeur confirmée par le serveur (ou revient en arrière).
  const [local, setLocal] = useState<Settings | null>(null)
  const s = local ?? settings.data

  const save = async (patch: SettingsPatch, done: string): Promise<boolean> => {
    const current = local ?? settings.data
    if (!current) return false
    setSaving(true)
    setLocal({
      model: patch.model === undefined ? current.model : patch.model,
      engine: { ...current.engine, ...patch.engine },
      allowlist: { ...current.allowlist, ...patch.allowlist },
      ollama: { ...current.ollama, ...patch.ollama },
    })
    try {
      setLocal(await api<Settings>('PUT', '/api/settings', patch))
      toast('ok', done)
      policy.reload()
      refresh()
      return true
    } catch (err) {
      setLocal(null)
      settings.reload()
      toast('erreur', 'Réglage refusé', errorMessage(err))
      return false
    } finally {
      setSaving(false)
    }
  }

  const items = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (policy.data?.items ?? []).filter((i) => (level === 'all' || i.level === level) && (!q || i.name.includes(q) || i.category.toLowerCase().includes(q) || i.note.toLowerCase().includes(q)))
  }, [policy.data, query, level])
  const counts = useMemo(() => {
    const c: Record<CatalogLevel, number> = { read: 0, sensitive: 0, destructive: 0, forbidden: 0 }
    for (const i of policy.data?.items ?? []) c[i.level]++
    return c
  }, [policy.data])

  if (!s) {
    return (
      <div className="page">
        <PageHead kicker="Régler" title="Réglages" />
        {settings.error ? <ErrorBlock message={settings.error} onRetry={settings.reload} /> : <div className="carte carte-pad pile"><Skeleton height={22} width="40%" /><Skeleton height={120} /></div>}
      </div>
    )
  }

  const key = (name: string): string => name.replace(/\.exe$/, '')
  const toggleUnlock = (item: CatalogItem, on: boolean): Promise<boolean> =>
    save({ allowlist: { unlocked: on ? [...s.allowlist.unlocked, key(item.name)] : s.allowlist.unlocked.filter((u) => u !== key(item.name)) } }, on ? `${item.name} débloquée` : `${item.name} reverrouillée`)

  const addRoot = (e: FormEvent): void => {
    e.preventDefault()
    const root = newRoot.trim()
    if (!root) return
    void save({ engine: { roots: [...s.engine.roots, root] } }, 'Dossier autorisé ajouté').then((ok) => ok && setNewRoot(''))
  }
  const addCommand = (e: FormEvent): void => {
    e.preventDefault()
    const name = newCommand.trim()
    if (!name) return
    void save({ allowlist: { custom: [...s.allowlist.custom.filter((c) => c.name.toLowerCase() !== name.toLowerCase()), { name, level: newLevel }] } }, `${name} ajoutée à ta liste`).then((ok) => ok && setNewCommand(''))
  }

  return (
    <div className="page">
      <PageHead kicker="Régler" title="Réglages">
        {fr('Les réglages sont enregistrés sur cette machine, et chaque changement est écrit au journal.')}
      </PageHead>

      <div className="grille-1-1">
        <section className="carte carte-reflet">
          <div className="carte-tete">
            <Brain size={17} />
            <h2>Cerveau</h2>
          </div>
          <div className="carte-corps pile">
            <label className="champ">
              <span>Modèle utilisé</span>
              <select className="saisie" value={models.data?.selected ?? s.model ?? ''} disabled={saving || !models.data || models.data.installed.length === 0} onChange={(e) => void save({ model: e.target.value }, 'Modèle changé')}>
                {models.data ? null : <option value="">{status?.ollama.available ? 'Chargement…' : 'Ollama injoignable'}</option>}
                {(models.data?.installed ?? []).map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name} {m.capabilities.includes('tools') ? '' : '(texte seulement)'}
                  </option>
                ))}
              </select>
              <small>Seuls les modèles qui gèrent les outils peuvent proposer des commandes.</small>
            </label>
            <form
              className="champ"
              onSubmit={(e) => {
                e.preventDefault()
                if (url !== null) void save({ ollama: { baseUrl: url.trim() } }, 'Adresse d’Ollama enregistrée').then((ok) => ok && setUrl(null))
              }}
            >
              <span>Adresse d’Ollama</span>
              <div className="rangee" style={{ flexWrap: 'nowrap' }}>
                <input className="saisie mono" value={url ?? s.ollama.baseUrl} onChange={(e) => setUrl(e.target.value)} spellCheck={false} aria-label="Adresse d’Ollama" />
                <button type="submit" className="btn btn-trait" disabled={saving || url === null || url.trim() === s.ollama.baseUrl}>
                  Enregistrer
                </button>
              </div>
              <small>Par défaut, la variable OLLAMA_HOST, sinon 127.0.0.1:11434.</small>
            </form>
            <label className="champ">
              <span>Délai avant la première réponse : {s.ollama.replyTimeoutSec} s</span>
              <input type="range" min={30} max={600} step={30} value={s.ollama.replyTimeoutSec} disabled={saving} onChange={(e) => void save({ ollama: { replyTimeoutSec: Number(e.target.value) } }, 'Délai enregistré')} />
              <small>Ce délai couvre le chargement du modèle en mémoire.</small>
            </label>
          </div>
        </section>

        <section className="carte carte-reflet">
          <div className="carte-tete">
            <Cpu size={17} />
            <h2>Moteur d’exécution</h2>
          </div>
          <div className="carte-corps pile">
            <label className="bascule">
              <input type="checkbox" checked={s.engine.constrainedLanguage} disabled={saving} onChange={(e) => void save({ engine: { constrainedLanguage: e.target.checked } }, e.target.checked ? 'Mode contraint activé' : 'Mode contraint désactivé')} />
              <span>
                <b>Mode de langage contraint</b>
                <small className="t3"> · PowerShell bloque lui-même les appels .NET pendant l’exécution, en plus de la liste blanche.</small>
              </span>
            </label>
            <label className="bascule">
              <input type="checkbox" checked={s.engine.confirmRead} disabled={saving} onChange={(e) => void save({ engine: { confirmRead: e.target.checked } }, e.target.checked ? 'Confirmation des lectures activée' : 'Lectures du terminal sans confirmation')} />
              <span>
                <b>Confirmer aussi les commandes de lecture</b>
                <small className="t3"> · Sans cette option, une lecture tapée dans le terminal part directement. Les commandes proposées par le modèle demandent toujours ton accord.</small>
              </span>
            </label>
            <label className="champ">
              <span>Délai maximal d’une commande : {s.engine.timeoutSec} s</span>
              <input type="range" min={10} max={300} step={10} value={s.engine.timeoutSec} disabled={saving} onChange={(e) => void save({ engine: { timeoutSec: Number(e.target.value) } }, 'Délai enregistré')} />
            </label>
            <div className="champ">
              <span>
                <FolderOpen size={14} /> Dossiers autorisés
              </span>
              <ul className="perimetre">
                {s.engine.roots.map((root) => (
                  <li key={root}>
                    <span className="mono">{root}</span>
                    <span className="espace" />
                    <button type="button" className="btn btn-nu btn-s btn-carre" disabled={saving || s.engine.roots.length === 1} onClick={() => void save({ engine: { roots: s.engine.roots.filter((r) => r !== root) } }, 'Dossier retiré')} aria-label={`Retirer ${root}`}>
                      <Trash2 size={14} />
                    </button>
                  </li>
                ))}
              </ul>
              <form className="rangee" style={{ flexWrap: 'nowrap' }} onSubmit={addRoot}>
                <input className="saisie mono" value={newRoot} onChange={(e) => setNewRoot(e.target.value)} placeholder="D:\Labo" spellCheck={false} aria-label="Nouveau dossier autorisé" />
                <button type="submit" className="btn btn-trait" disabled={saving || !newRoot.trim()}>
                  <Plus size={15} /> Ajouter
                </button>
              </form>
              <small>Les commandes s’exécutent dans ces dossiers, et aucune écriture n’est permise en dehors.</small>
            </div>
          </div>
        </section>
      </div>

      <section className="carte carte-reflet">
        <div className="carte-tete">
          <ShieldCheck size={17} />
          <div>
            <h2>Liste blanche</h2>
            <p className="t3">Tout ce qui n’y figure pas est refusé.</p>
          </div>
        </div>
        <div className="carte-corps filtres">
          <div className="segments" role="group" aria-label="Niveau">
            <button type="button" aria-pressed={level === 'all'} onClick={() => setLevel('all')}>
              Toutes ({num(policy.data?.items.length ?? 0)})
            </button>
            {(Object.keys(LEVEL) as CatalogLevel[]).map((l) => (
              <button key={l} type="button" aria-pressed={level === l} onClick={() => setLevel(l)}>
                {LEVEL[l].label} ({counts[l]})
              </button>
            ))}
          </div>
          <label className="champ-ligne recherche">
            <Search size={15} />
            <span className="sr">Rechercher une commande</span>
            <input className="saisie" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher : get-content, réseau, nmap…" />
          </label>
        </div>
        {policy.error ? <div className="carte-corps"><ErrorBlock message={policy.error} onRetry={policy.reload} /></div> : null}
        <div className="tableau-zone liste-blanche">
          <table className="tableau">
            <thead>
              <tr>
                <th>Commande</th>
                <th>Niveau</th>
                <th>Catégorie</th>
                <th>Effet</th>
                <th className="droite">Action</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={`${item.name}-${item.custom ? 'c' : 'b'}`}>
                  <td className="mono">{item.name}</td>
                  <td>
                    <span className={cx('badge', item.level === 'destructive' && item.unlocked ? 'badge-alerte' : LEVEL[item.level].tone)}>{item.level === 'destructive' && item.unlocked ? 'Débloquée' : LEVEL[item.level].label}</span>
                  </td>
                  <td className="t2">{item.category}</td>
                  <td className="t2">{item.note || LEVEL[item.level].help}</td>
                  <td className="droite">
                    {item.level === 'destructive' ? (
                      item.unlocked ? (
                        <button type="button" className="btn btn-trait btn-s" disabled={saving} onClick={() => void toggleUnlock(item, false)}>
                          <Lock size={14} /> Reverrouiller
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-danger btn-s"
                          disabled={saving}
                          onClick={() => {
                            setTyped('')
                            setUnlocking(item)
                          }}
                        >
                          <LockOpen size={14} /> Débloquer
                        </button>
                      )
                    ) : item.custom ? (
                      <button type="button" className="btn btn-nu btn-s" disabled={saving} onClick={() => void save({ allowlist: { custom: s.allowlist.custom.filter((c) => c.name !== item.name) } }, `${item.name} retirée de ta liste`)}>
                        <Trash2 size={14} /> Retirer
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
              {items.length === 0 && policy.data ? (
                <tr>
                  <td colSpan={5} className="t3">
                    Aucune commande ne correspond.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <form className="carte-corps pile" onSubmit={addCommand}>
          <h3>Ajouter une commande à ta liste</h3>
          <div className="rangee">
            <input className="saisie mono" style={{ maxWidth: 260 }} value={newCommand} onChange={(e) => setNewCommand(e.target.value)} placeholder="cargo, git, Get-Clipboard…" spellCheck={false} aria-label="Nom de la commande" />
            <div className="segments" role="group" aria-label="Niveau de la commande ajoutée">
              <button type="button" aria-pressed={newLevel === 'read'} onClick={() => setNewLevel('read')}>
                Lecture
              </button>
              <button type="button" aria-pressed={newLevel === 'sensitive'} onClick={() => setNewLevel('sensitive')}>
                Sensible
              </button>
            </div>
            <button type="submit" className="btn btn-trait" disabled={saving || !newCommand.trim()}>
              {saving ? <Spinner size={14} /> : <Plus size={15} />} Ajouter
            </button>
          </div>
          <Callout tone="alerte">Les arguments d’une commande ajoutée à la main ne sont pas contrôlés. Les commandes interdites (interpréteurs, code dynamique) restent refusées même si tu les ajoutes.</Callout>
        </form>
      </section>

      <section className="carte carte-reflet">
        <div className="carte-tete">
          <Server size={17} />
          <h2>Serveur local</h2>
        </div>
        <dl className="carte-corps faits">
          <div>
            <dt>Version</dt>
            <dd>{status?.server.version ?? '…'}</dd>
          </div>
          <div>
            <dt>Écoute</dt>
            <dd className="mono">{status?.server.listen ?? '…'} (inaccessible depuis le réseau)</dd>
          </div>
          <div>
            <dt>Données</dt>
            <dd className="mono">{status?.server.dataDir ?? '…'}</dd>
          </div>
          <div>
            <dt>Protection de l’API</dt>
            <dd>jeton de session, contrôle de l’hôte et de l’origine</dd>
          </div>
        </dl>
      </section>

      {unlocking ? (
        <Modal
          title={`Débloquer ${unlocking.name} ?`}
          subtitle={unlocking.note || 'Commande destructrice'}
          onClose={() => setUnlocking(null)}
          width={520}
          footer={
            <>
              <button type="button" className="btn btn-trait" onClick={() => setUnlocking(null)}>
                Annuler
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={typed.trim().toLowerCase() !== unlocking.name.toLowerCase() || saving}
                onClick={() => {
                  const item = unlocking
                  setUnlocking(null)
                  void toggleUnlock(item, true)
                }}
              >
                <LockOpen size={15} /> Débloquer
              </button>
            </>
          }
        >
          <Callout tone="danger">
            Une fois débloquée, cette commande pourra s’exécuter après une confirmation renforcée, y compris quand c’est le modèle qui la propose. Les écritures restent limitées à tes dossiers autorisés.
          </Callout>
          <label className="champ">
            <span>
              Pour confirmer, tape <span className="mono">{unlocking.name}</span>
            </span>
            <input className="saisie mono" value={typed} onChange={(e) => setTyped(e.target.value)} data-autofocus="" spellCheck={false} autoComplete="off" />
          </label>
        </Modal>
      ) : null}
    </div>
  )
}
