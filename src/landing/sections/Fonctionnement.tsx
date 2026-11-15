/**
 * δ, ce qui se passe entre la demande et la réponse (P9 ; MVP 2 δ ; UX 4.9 ; RESP 6). Les huit étapes en lignes numérotées,
 * sur deux colonnes de quatre à partir de 56 rem de conteneur. Plus rien ne s'allume au défilement (MVT 2).
 *
 * Deux séquences, sur le carré de marge de chaque étape (le texte ne bouge pas et garde son contraste) :
 * - le trajet d'une commande en lecture, joué une fois à l'entrée : 240 ms par étape, 480 ms sur 05 « Politique », 720 ms
 *   sur 06 « Ta validation », deux barrières (2,64 s) ;
 * - le même trajet, refusé, sur le segment « Refusée » : 01 à 04, 05 tenue 480 ms, puis le refus tombe sur 05 (retombe),
 *   06 et 07 « non atteinte », 08 atteinte, le modèle reçoit la raison et te répond (1,68 s).
 * Une légende en mots suit chaque état, lue (aria-live) après un geste seulement. Sous reduce ou sans IntersectionObserver :
 * l'état final, et un segment bascule sans délai.
 * En étroit (fenêtre sous 37,5 rem, le seuil de Repli), le texte des étapes se replie derrière un bouton : les numéros, les
 * titres et les faits restent, le trajet reste lisible en entier. Rien n'est retiré du DOM.
 */
import '@/styles/presentation/fonctionnement.css'
import { useEffect, useId, useRef, useState } from 'react'
import { Section } from '@/components/Section.tsx'
import { Segmented } from '@/components/Tabs.tsx'
import { fr } from '@/lib/format.ts'
import { PAS_FEU, useReducedMotion } from '@/lib/mouvement.ts'
import { SEUILS_FENETRE_REM, useAuMoins } from '@/lib/seuils.ts'
import { useEntree } from '@/lib/useEntree.ts'
import { useSequence } from '@/lib/useSequence.ts'
import { STEPS } from '../data.ts'
import { section } from './Nav.tsx'

type Trajet = 'lecture' | 'refus'
type EtatEtape = 'a-venir' | 'courante' | 'passee' | 'refusee' | 'non-atteinte'

interface Image {
  etats: readonly EtatEtape[]
  legende: string
}

const N = STEPS.length
const POLITIQUE = 4
const VALIDATION = 5
const REPONSE = N - 1

const nomEtape = (i: number): string => `Étape ${i + 1} sur ${N} : ${STEPS[i]?.title ?? ''}.`
const courante = (i: number): EtatEtape[] => STEPS.map((_, j) => (j < i ? 'passee' : j === i ? 'courante' : 'a-venir'))

const LEGENDE_LECTURE = `Lecture : les ${N} étapes.`
const LEGENDE_REFUS = 'Refusée à l’étape 5 : ni validation ni exécution.'
const refusee = (fin: boolean): EtatEtape[] =>
  STEPS.map((_, j) => (j === POLITIQUE ? 'refusee' : j === VALIDATION || j === VALIDATION + 1 ? 'non-atteinte' : j === REPONSE ? (fin ? 'passee' : 'courante') : 'passee'))

const IMAGES: Record<Trajet, readonly Image[]> = {
  lecture: [...STEPS.map((_, i) => ({ etats: courante(i), legende: nomEtape(i) })), { etats: STEPS.map(() => 'passee' as const), legende: LEGENDE_LECTURE }],
  refus: [
    ...STEPS.slice(0, POLITIQUE + 1).map((_, i) => ({ etats: courante(i), legende: nomEtape(i) })),
    { etats: refusee(false), legende: LEGENDE_REFUS },
    { etats: refusee(true), legende: LEGENDE_REFUS },
  ],
}
/** Durées : multiples de PAS_FEU. Les deux barrières tiennent plus longtemps. */
const PAS: Record<Trajet, readonly number[]> = {
  lecture: STEPS.map((_, i) => (i === POLITIQUE ? 4 : i === VALIDATION ? 6 : 2) * PAS_FEU).concat(0),
  refus: [...STEPS.slice(0, POLITIQUE).map(() => 2 * PAS_FEU), 4 * PAS_FEU, 2 * PAS_FEU, 0],
}
const TRAJETS = [
  { value: 'lecture', label: 'En lecture' },
  { value: 'refus', label: 'Refusée' },
] as const

function Trajet() {
  const reduce = useReducedMotion()
  const anime = !reduce && typeof IntersectionObserver === 'function'
  const racine = useRef<HTMLDivElement>(null)
  const liste = useRef<HTMLOListElement>(null)
  const id = useId()
  const [trajet, setTrajet] = useState<Trajet>('lecture')
  const [geste, setGeste] = useState(false)
  const [detail, setDetail] = useState(false)
  const large = useAuMoins(SEUILS_FENETRE_REM.etroit)
  const [frais, setFrais] = useState(false)
  const { index, etat, jouer } = useSequence(PAS[trajet], liste)
  const entree = useEntree(racine, 'fonctionnement')
  useEffect(() => {
    if (entree) jouer()
  }, [entree, jouer])

  const images = IMAGES[trajet]
  const dernier = images.length - 1
  const montre = !anime ? dernier : etat === 'avant' ? 0 : etat === 'joue' ? index : dernier
  const image = images[montre] ?? images[dernier]!
  // Le refus tombe : la retombée part quand 05 devient « refusée », une fois.
  const refusVu = trajet === 'refus' && image.etats[POLITIQUE] === 'refusee'
  useEffect(() => {
    if (refusVu && anime) setFrais(true)
  }, [refusVu, anime])

  const choisir = (v: string): void => {
    setTrajet(v as Trajet)
    setGeste(true)
    setFrais(false)
    jouer()
  }

  return (
    <div className="trajet" ref={racine}>
      <div className="trajet-tete">
        <Segmented label="Trajet d’une commande" value={trajet} onChange={choisir} options={TRAJETS} className="trajet-choix" />
        <p className="trajet-legende" aria-live={geste ? 'polite' : 'off'}>
          {fr(image.legende)}
        </p>
      </div>
      <ol ref={liste} id={`${id}-etapes`} className="trajet-etapes" data-plie={!large && !detail ? '' : undefined}>
        {STEPS.map((step, i) => {
          const e = image.etats[i] ?? 'a-venir'
          return (
            <li
              key={step.title}
              className="trajet-etape"
              data-etat={e}
              data-frais={frais && i === POLITIQUE && e === 'refusee' ? '' : undefined}
              aria-current={e === 'courante' ? 'step' : undefined}
              onAnimationEnd={() => setFrais(false)}
            >
              <span className="trajet-marque">
                <span className="trajet-numero">{String(i + 1).padStart(2, '0')}</span>
                {e === 'refusee' ? <span className="trajet-mot">Refusée</span> : e === 'non-atteinte' ? <span className="trajet-mot">Non atteinte</span> : null}
              </span>
              <h3 className="t-titre-3 trajet-titre">{step.title}</h3>
              <p className="trajet-fait">{fr(step.chip)}</p>
              <p className="trajet-texte">{fr(step.text)}</p>
            </li>
          )
        })}
      </ol>
      {large ? null : (
        <button type="button" className="trajet-plier" aria-expanded={detail} aria-controls={`${id}-etapes`} onClick={() => setDetail((d) => !d)}>
          {detail ? 'Masquer le détail des étapes' : `Afficher le détail des ${N} étapes`}
        </button>
      )}
    </div>
  )
}

export function Fonctionnement() {
  const s = section('fonctionnement')
  return (
    <Section
      id={s.id}
      letter={s.lettre}
      name={s.nom}
      word={s.mot}
      title="Ce qui se passe entre ta demande et la réponse"
      lead={fr('Le modèle fait 8 milliards de paramètres et tourne sur la carte graphique d’un portable. Autour de lui, l’interface classe la demande, vérifie les commandes, attend ton accord et contrôle la réponse.')}
    >
      <Trajet />
    </Section>
  )
}
