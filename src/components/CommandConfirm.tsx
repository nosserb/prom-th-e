/**
 * Confirmation d'une commande (UX C4, CD partie 3 F4-3), la même pour le terminal (P3) et le Cerveau (P4). Une page ne compose
 * pas la sienne : l'ordre, le focus et ce qui est lu à l'ouverture viennent d'ici.
 *
 * Dans l'ordre (ARB 3.3 point 6) : la question, la commande en --t-commande, jamais coupée, la ligne du niveau (mot et phrase sur
 * la même ligne de base), puis ce que la politique a relevé, la note du modèle s'il la propose, le dossier et ce que la commande
 * touche, la case si le niveau l'exige, enfin « Exécuter » et « Annuler ». Aucun sous-titre entre la question et la commande
 * (UX C5), aucune croix, role alertdialog (UX C8).
 *
 * Focus à l'ouverture (ARB U7) : « Exécuter » pour une lecture tapée par toi et seulement elle, « Annuler » pour une lecture
 * proposée par le modèle, la case pour une commande sensible, d'où qu'elle vienne.
 * Lu à l'ouverture (UX C3) : la question, puis la commande, puis la ligne du niveau. Pas la case : son libellé et son aide sont
 * lus quand elle prend le focus, une seule fois (QA, recette F3 §6).
 */
import { Play } from 'lucide-react'
import { useId, useState } from 'react'
import type { Preview, RiskLevel, Verdict } from '@shared/types.ts'
import { niveauDuRisque } from '@/lib/tons.ts'
import { Ps } from './Code.tsx'
import { Checkbox } from './Field.tsx'
import { Button } from './Button.tsx'
import { ConfirmDialog, PanneauCalque } from './Overlay.tsx'
import { DataList, Fact } from './Register.tsx'
import { Level } from './Status.tsx'

/** Un niveau qui se confirme. Un refus (denied) n'a rien à confirmer : il n'arrive jamais ici. */
export type NiveauAConfirmer = Exclude<RiskLevel, 'denied'>

/** Une prévisualisation que le serveur laisse exécuter : lecture ou sensible. */
export type PreviewAConfirmer = Omit<Preview, 'verdict'> & { verdict: Verdict & { level: NiveauAConfirmer } }

/** Vrai si la prévisualisation se confirme. Faux pour un refus, qui se montre par son issue, sans dialogue. */
export function aConfirmer(preview: Preview): preview is PreviewAConfirmer {
  return preview.verdict.level !== 'denied'
}

/** La phrase qui suit le mot du niveau. Elle ne le répète pas : « Lecture », puis « Elle lit sans rien modifier. » */
export const PHRASE_DU_NIVEAU: Record<NiveauAConfirmer, string> = {
  read: 'Elle lit sans rien modifier.',
  sensitive: 'Elle écrit, contacte le réseau ou agit sur le système.',
}

export const CASE_SENSIBLE = 'J’ai lu la commande et je confirme qu’elle peut modifier ma machine ou contacter le réseau.'
/** Pourquoi « Exécuter » est éteint (UX C7). Toujours sur la case. */
export const AIDE_CASE = '« Exécuter » reste éteint tant que la case est vide.'

/** Qui propose la commande : toi dans le terminal, ou le modèle dans le Cerveau. */
export type OrigineCommande = 'toi' | 'modele'

export interface CommandConfirmProps {
  preview: PreviewAConfirmer
  origine: OrigineCommande
  /** Ce que le modèle dit de sa proposition. Après la ligne du niveau, jamais avant la commande (UX C5). */
  explication?: string
  /** L'exécution est partie : l'indicateur à la place de l'icône, Échap, le voile et « Annuler » ne ferment plus (UX C6). */
  busy?: boolean
  open?: boolean
  /** acquitte : la case est cochée. Le serveur l'exige pour une commande sensible. */
  onConfirm(acquitte: boolean): void
  onCancel(): void
}

const alias = (c: { name: string; resolved: string | null }): boolean => c.resolved !== null && c.resolved.toLowerCase() !== c.name.toLowerCase()

export function CommandConfirm({ preview, origine, explication, busy = false, open = true, onConfirm, onCancel }: CommandConfirmProps) {
  const sensible = preview.verdict.level === 'sensitive'
  const [acquitte, setAcquitte] = useState(false)
  // La case repart vide à chaque ouverture et pour chaque commande.
  const [vue, setVue] = useState({ open, command: preview.command })
  if (vue.open !== open || vue.command !== preview.command) {
    setVue({ open, command: preview.command })
    if (open) setAcquitte(false)
  }
  const idCommande = useId()
  const idNiveau = useId()
  return (
    <ConfirmDialog
      open={open}
      title={QUESTION}
      confirmLabel="Exécuter"
      confirmIcon={<Play aria-hidden="true" />}
      busy={busy}
      confirmDisabled={sensible && !acquitte}
      initialFocus={sensible ? 'field' : origine === 'toi' ? 'confirm' : 'cancel'}
      placement="bas"
      size="l"
      lintel
      describedBy={`${idCommande} ${idNiveau}`}
      onConfirm={() => onConfirm(acquitte)}
      onCancel={onCancel}
    >
      <Corps {...{ preview, origine, explication, acquitte, idCommande, idNiveau }} onAcquitte={setAcquitte} />
    </ConfirmDialog>
  )
}

const QUESTION = 'Exécuter cette commande ?'

/**
 * La même confirmation, posée dans la page sans calque ni action : pour l'atelier, qui la montre à côté des autres panneaux.
 * Le corps est celui de CommandConfirm, au caractère près.
 */
export function ApercuCommandConfirm({ preview, origine, explication }: Pick<CommandConfirmProps, 'preview' | 'origine' | 'explication'>) {
  const [acquitte, setAcquitte] = useState(false)
  const idCommande = useId()
  const idNiveau = useId()
  return (
    <PanneauCalque
      title={QUESTION}
      onClose={() => undefined}
      question
      alerte
      lintel
      size="l"
      describedBy={`${idCommande} ${idNiveau}`}
      footer={
        <>
          <Button variant="feu" icon={<Play aria-hidden="true" />} disabled={preview.verdict.level === 'sensitive' && !acquitte}>
            Exécuter
          </Button>
          <Button>Annuler</Button>
        </>
      }
    >
      <div className="calque-pile">
        <Corps {...{ preview, origine, explication, acquitte, idCommande, idNiveau }} onAcquitte={setAcquitte} />
      </div>
    </PanneauCalque>
  )
}

interface CorpsProps extends Pick<CommandConfirmProps, 'preview' | 'origine' | 'explication'> {
  acquitte: boolean
  onAcquitte(acquitte: boolean): void
  idCommande: string
  idNiveau: string
}

function Corps({ preview, origine, explication, acquitte, onAcquitte, idCommande, idNiveau }: CorpsProps) {
  const { command, cwd, verdict } = preview
  const avis = verdict.reasons.filter((r) => r.severity === 'warn')
  const notes = verdict.reasons.filter((r) => r.severity === 'info')
  // Le détail par commande : seulement pour un pipeline ou un alias, où il apprend quelque chose.
  const detail = verdict.commands.length > 1 || verdict.commands.some(alias)
  return (
    <>
      <Ps as="commande" id={idCommande} code={command} />
      <div id={idNiveau} className="confirmation-niveau">
        <Level level={verdict.level} />
        <p className="confirmation-phrase">{PHRASE_DU_NIVEAU[verdict.level]}</p>
        {avis.map((r) => (
          <p key={r.code + r.message} className="confirmation-phrase">
            {r.message}
          </p>
        ))}
      </div>
      {origine === 'modele' ? <p className="phrase-note">Proposée par le modèle. Rien ne s’exécute sans ton accord.</p> : null}
      {explication ? <p className="phrase-note">{explication}</p> : null}
      <DataList>
        <Fact label="Dossier" literal>
          {cwd}
        </Fact>
        {verdict.writes.length > 0 ? (
          <Fact label="Écrit dans" literal>
            {verdict.writes.map((chemin) => (
              <span key={chemin} className="confirmation-ligne">
                {chemin}
              </span>
            ))}
          </Fact>
        ) : null}
        {verdict.network.length > 0 ? (
          <Fact label="Contacte" literal>
            {verdict.network.join(', ')}
          </Fact>
        ) : null}
        {detail ? (
          <Fact label="Commandes" literal>
            {verdict.commands.map((c, i) => {
              const niveau = niveauDuRisque(c.level)
              return (
                <span key={`${c.name}-${i}`} className="confirmation-ligne">
                  {alias(c) ? `${c.name} → ${c.resolved}` : c.name}
                  {niveau ? <Level level={niveau} /> : null}
                </span>
              )
            })}
          </Fact>
        ) : null}
      </DataList>
      {notes.map((r) => (
        <p key={r.code + r.message} className="phrase-note">
          {r.message}
        </p>
      ))}
      {verdict.level === 'sensitive' ? <Checkbox label={CASE_SENSIBLE} description={AIDE_CASE} checked={acquitte} onChange={onAcquitte} /> : null}
    </>
  )
}
