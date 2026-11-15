/**
 * Savoir : les pages que Prométhée a lues en entier après une recherche web et gardées dans data/savoir.db (shared/types.ts,
 * KnowledgePage et KnowledgeList). Feuille : savoir.css.
 *
 * La page dit d'où vient ce savoir et ce qu'il est : le modèle ne change pas, il relit ces pages avant de répondre. Puis la taille
 * du savoir, une recherche (q, envoyée au serveur, qui cherche aussi dans le texte), et la liste, de la page la plus récemment lue
 * ou relue à la plus ancienne : le titre ouvre le texte retenu, « Ouvrir » la page d'origine dans un autre onglet, « Oublier »
 * l'efface après confirmation. « Tout oublier » dit combien de pages partent.
 * Le savoir se lit et s'efface même quand la recherche web ou l'apprentissage sont coupés (Réglages, Recherche web).
 * Après un oubli, le focus va au champ de recherche, ou au titre de la page quand il ne reste rien.
 */
import { ExternalLink, Settings as Reglages, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { KnowledgeList, KnowledgePage, Settings } from '@shared/types.ts'
import { Button, ButtonLink } from '@/components/Button.tsx'
import { Field, SearchField } from '@/components/Field.tsx'
import { Empty, ErrorBlock, Loading } from '@/components/Message.tsx'
import { ConfirmDialog, Modal } from '@/components/Overlay.tsx'
import { Band } from '@/components/Register.tsx'
import { PageHead } from '@/components/Text.tsx'
import { bytes, fr, num, plural } from '@/lib/format.ts'
import { href } from '@/lib/router.ts'
import { adresseWeb } from '@/lib/web.ts'
import { api, errorMessage } from '@/services/api.ts'
import { useLoad, useToast } from '@/services/stores.tsx'
import '@/styles/console/savoir.css'

/** Les pages montrées au plus. Au-delà, la recherche les trouve. */
export const LIMITE = 200
/** Le temps de laisser finir un mot avant de demander au serveur. */
const PAUSE_MS = 250

const PHRASE = 'Les pages que Prométhée a lues en entier après une recherche web. Elles restent sur ce PC, dans data/savoir.db.'
const EXPLICATION = fr('Le modèle lui-même ne change pas : avant de répondre, il relit les passages de ces pages qui collent à ta question et les cite comme des sources. Une page oubliée ici n’est plus relue.')

/** « 12 nov. 2026 », ou rien si la date est illisible. */
function jour(iso: string): string | null {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Combien de fois ses passages ont été donnés au modèle. */
const relue = (uses: number): string => (uses <= 0 ? 'jamais relue' : uses === 1 ? 'relue une fois' : `relue ${num(uses)} fois`)

/** Le chemin de la liste, avec la recherche tapée. */
export const cheminDuSavoir = (q: string): string => `/api/savoir?${new URLSearchParams(q ? { q, limit: String(LIMITE) } : { limit: String(LIMITE) })}`

type Lecture = { page: KnowledgePage; etat: 'attente' } | { page: KnowledgePage; etat: 'pret'; text: string } | { page: KnowledgePage; etat: 'echec'; message: string }

/** Une page du savoir : son titre, qui ouvre le texte retenu, d'où elle vient, quand elle a été lue, et ses deux actions. */
function Ligne({ page, onLire, onOublier }: { page: KnowledgePage; onLire(): void; onOublier(): void }) {
  const date = jour(page.learnedAt)
  return (
    <li className="savoir-ligne">
      <div className="savoir-ligne-texte">
        <button type="button" className="savoir-titre" aria-haspopup="dialog" onClick={onLire}>
          {page.title || page.host}
        </button>
        <p className="savoir-meta">
          <span className="t-donnee">{page.host}</span>
          {date ? <span>{`lue le ${date}`}</span> : null}
          <span>{relue(page.uses)}</span>
        </p>
        {page.query ? (
          <p className="savoir-requete">
            Recherche{' '}: «{' '}
            <span className="savoir-requete-texte">{page.query}</span>
            {' '}»
          </p>
        ) : null}
      </div>
      <div className="savoir-actions">
        {adresseWeb(page.url) ? (
          <ButtonLink variant="nu" size="s" icon={<ExternalLink aria-hidden="true" />} href={page.url} target="_blank" rel="noopener noreferrer" aria-label={`Ouvrir ${page.title || page.host}`}>
            Ouvrir
          </ButtonLink>
        ) : null}
        <Button variant="nu" size="s" icon={<Trash2 aria-hidden="true" />} aria-label={`Oublier ${page.title || page.host}`} onClick={onOublier}>
          Oublier
        </Button>
      </div>
    </li>
  )
}

/** Le texte retenu d'une page, lu à la demande (GET /api/savoir/:id), en paragraphes. */
function TexteRetenu({ lecture, onReessayer }: { lecture: Lecture; onReessayer(): void }) {
  if (lecture.etat === 'attente') return <Loading label="Lecture du texte retenu" />
  if (lecture.etat === 'echec') return <ErrorBlock message={lecture.message} onRetry={onReessayer} />
  const paragraphes = lecture.text.split(/\n{2,}/).filter((p) => p.trim() !== '')
  if (paragraphes.length === 0) return <p className="phrase-note">Aucun texte retenu pour cette page.</p>
  return (
    <div className="savoir-texte">
      {paragraphes.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </div>
  )
}

export default function SavoirPage() {
  const toast = useToast()
  const reglages = useLoad<Settings>('/api/settings')
  const [saisie, setSaisie] = useState('')
  const [q, setQ] = useState('')
  const liste = useLoad<KnowledgeList>(cheminDuSavoir(q))
  const [lecture, setLecture] = useState<Lecture | null>(null)
  const [aOublier, setAOublier] = useState<KnowledgePage | null>(null)
  const [toutOublier, setToutOublier] = useState(false)
  const [occupe, setOccupe] = useState(false)
  const vue = useRef<HTMLDivElement>(null)
  const champ = useRef<HTMLInputElement>(null)
  const refocaliser = useRef(false)
  const titreListe = useId()

  useEffect(() => {
    const t = setTimeout(() => setQ(saisie.trim()), PAUSE_MS)
    return () => clearTimeout(t)
  }, [saisie])

  // Après un oubli, quand la liste relue est là : le champ de recherche, ou le titre de la page s'il ne reste rien.
  useEffect(() => {
    if (!refocaliser.current || liste.loading) return
    refocaliser.current = false
    ;(champ.current ?? vue.current?.querySelector<HTMLElement>('h1'))?.focus()
  }, [liste.data, liste.loading])

  const lire = useCallback(async (page: KnowledgePage): Promise<void> => {
    setLecture({ page, etat: 'attente' })
    try {
      const { text } = await api<{ page: KnowledgePage; text: string }>('GET', `/api/savoir/${encodeURIComponent(page.id)}`)
      setLecture((l) => (l?.page.id === page.id ? { page, etat: 'pret', text } : l))
    } catch (err) {
      setLecture((l) => (l?.page.id === page.id ? { page, etat: 'echec', message: errorMessage(err) } : l))
    }
  }, [])

  const oublier = async (page: KnowledgePage): Promise<void> => {
    setOccupe(true)
    try {
      await api('DELETE', `/api/savoir/${encodeURIComponent(page.id)}`)
      toast('ok', 'Page oubliée', page.title || page.host)
      if (lecture?.page.id === page.id) setLecture(null)
      refocaliser.current = true
      liste.reload()
    } catch (err) {
      toast('erreur', 'Oubli impossible', errorMessage(err))
    } finally {
      setOccupe(false)
      setAOublier(null)
    }
  }

  const toutEffacer = async (): Promise<void> => {
    setOccupe(true)
    try {
      const { removed } = await api<{ removed: number }>('DELETE', '/api/savoir')
      toast('ok', 'Savoir effacé', plural(removed, 'page oubliée', 'pages oubliées'))
      setLecture(null)
      setSaisie('')
      setQ('')
      refocaliser.current = true
      liste.reload()
    } catch (err) {
      toast('erreur', 'Oubli impossible', errorMessage(err))
    } finally {
      setOccupe(false)
      setToutOublier(false)
    }
  }

  const data = liste.data
  const total = data?.total ?? 0
  const pages = data?.pages ?? []
  const apprentissage = reglages.data?.search
  const lienReglages = href({ page: 'settings', partie: 'recherche' })

  return (
    <div className="vue" ref={vue}>
      <div className="vue-contenu savoir-page">
        <PageHead
          title="Savoir"
          actions={
            total > 0 ? (
              <Button icon={<Trash2 aria-hidden="true" />} onClick={() => setToutOublier(true)}>
                Tout oublier
              </Button>
            ) : null
          }
        >
          {PHRASE}
        </PageHead>

        <div className="savoir-explication">
          <p className="phrase-note">{EXPLICATION}</p>
          {apprentissage && !apprentissage.learn ? (
            <p className="phrase-note">{fr('L’apprentissage est coupé : aucune page n’est plus retenue, et ce savoir n’est plus relu. Ce qui est ici reste jusqu’à ce que tu l’oublies.')}</p>
          ) : apprentissage && !apprentissage.enabled ? (
            <p className="phrase-note">{fr('La recherche web est coupée : aucune nouvelle page n’arrive.')}</p>
          ) : null}
          <a className="savoir-lien" href={lienReglages}>
            <Reglages aria-hidden="true" />
            Régler l’apprentissage
          </a>
        </div>

        {liste.error ? <ErrorBlock message={liste.error} onRetry={liste.reload} /> : null}
        {!data && liste.loading ? <Loading label="Lecture du savoir" /> : null}

        {data && total === 0 ? <Empty>Rien de retenu pour l’instant. Les pages lues après une recherche web arrivent ici.</Empty> : null}

        {data && total > 0 ? (
          <Band
            labelledBy={titreListe}
            className="savoir-bande"
            head={
              <div className="savoir-tete">
                <h2 id={titreListe} className="t-titre-3">
                  Pages retenues
                </h2>
                <p className="phrase-note savoir-taille">{fr(`${plural(total, 'page', 'pages')}, ${num(data.chars)} caractères de texte, ${bytes(data.bytes)} sur le disque`)}</p>
              </div>
            }
          >
            <Field label="Chercher dans le savoir" hideLabel className="savoir-recherche">
              <SearchField ref={champ} value={saisie} onChange={(e) => setSaisie(e.target.value)} placeholder="Titre, site, mot du texte…" />
            </Field>
            {q ? (
              <p className="phrase-note" role="status">
                {pages.length === 0 ? 'Aucune page' : plural(pages.length, 'page', 'pages')} sur {num(total)}
              </p>
            ) : null}
            {q && pages.length === 0 ? (
              <Empty
                action={{
                  label: 'Effacer la recherche',
                  onClick: () => {
                    setSaisie('')
                    champ.current?.focus()
                  },
                }}
              >
                Aucune page retenue ne contient «{' '}
                <span className="savoir-requete-texte">{q}</span>
                {' '}».
              </Empty>
            ) : (
              <ul className="savoir-liste" aria-labelledby={titreListe}>
                {pages.map((p) => (
                  <Ligne key={p.id} page={p} onLire={() => void lire(p)} onOublier={() => setAOublier(p)} />
                ))}
              </ul>
            )}
            {pages.length >= LIMITE ? <p className="phrase-note">{fr(`Les ${num(LIMITE)} plus récentes sont montrées. La recherche trouve les autres.`)}</p> : null}
          </Band>
        ) : null}

        {lecture ? (
          <Modal
            title={lecture.page.title || lecture.page.host}
            litteraux={[lecture.page.title]}
            subtitle={[lecture.page.host, jour(lecture.page.learnedAt) ? `lue le ${jour(lecture.page.learnedAt)}` : null, lecture.page.chars > 0 ? fr(`${num(lecture.page.chars)} caractères`) : null].filter(Boolean).join(' · ')}
            size="l"
            onClose={() => setLecture(null)}
            footer={
              adresseWeb(lecture.page.url) ? (
                <ButtonLink icon={<ExternalLink aria-hidden="true" />} href={lecture.page.url} target="_blank" rel="noopener noreferrer">
                  Ouvrir la page d’origine
                </ButtonLink>
              ) : undefined
            }
          >
            <TexteRetenu lecture={lecture} onReessayer={() => void lire(lecture.page)} />
          </Modal>
        ) : null}

        {aOublier ? (
          <ConfirmDialog title="Oublier cette page ?" tone="danger" confirmLabel="Oublier" confirmIcon={<Trash2 aria-hidden="true" />} busy={occupe} onCancel={() => setAOublier(null)} onConfirm={() => void oublier(aOublier)}>
            <p className="savoir-objet">{aOublier.title || aOublier.host}</p>
            <p>{fr('Son texte sort du savoir : Prométhée ne la relira plus. Une prochaine recherche pourra la lire à nouveau.')}</p>
          </ConfirmDialog>
        ) : null}

        {toutOublier ? (
          <ConfirmDialog title="Tout oublier ?" tone="danger" confirmLabel="Tout oublier" confirmIcon={<Trash2 aria-hidden="true" />} busy={occupe} onCancel={() => setToutOublier(false)} onConfirm={() => void toutEffacer()}>
            <p className="savoir-objet">{total > 1 ? `Les ${num(total)} pages retenues` : 'La page retenue'}</p>
            <p>{fr(`${total > 1 ? 'Leur texte sort' : 'Son texte sort'} du savoir : Prométhée ne relira plus rien avant de répondre, jusqu’à la prochaine recherche web.`)}</p>
          </ConfirmDialog>
        ) : null}
      </div>
    </div>
  )
}
