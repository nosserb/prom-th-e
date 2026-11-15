/**
 * ε, le modèle et son banc d'essai (P9 ; MVP 2 ε ; RESP 5.4 et 6). Le graphique et ses trois images, le détail modèle par
 * modèle, la fiche de ce qui tourne sous Prométhée, puis deux faits.
 *
 * Deux seeds, deux images : à l'entrée, une fois, la seed 42 puis la seed 7, chacune tenue TENUE (1 680 ms), puis la moyenne.
 * La note d'un même modèle bouge d'un tirage à l'autre et le classement s'inverse : c'est la phrase « à égalité », montrée.
 * Les segments « Seed 42 », « Seed 7 », « Moyenne » suivent l'image, et un geste prend la main. La colonne du détail que la
 * barre représente est marquée (Note s42 ou Note s7). Sous reduce ou sans IntersectionObserver : la moyenne, le segment reste.
 *
 * Le détail défile de côté sous 44 rem de conteneur (RESP 5.4 : comparaison ligne à ligne, première colonne collante, zone
 * focalisable et nommée, fondu à droite tant qu'il reste à voir). En étroit (fenêtre sous 37,5 rem, le seuil de Repli), il se
 * replie sous sa légende avec la phrase des thèmes, et la fiche sous son titre. Rien n'est retiré du DOM.
 */
import '@/styles/presentation/modele.css'
import { useEffect, useId, useRef, useState, type UIEvent } from 'react'
import { DataList, Fact } from '@/components/Register.tsx'
import { Section } from '@/components/Section.tsx'
import { Segmented } from '@/components/Tabs.tsx'
import { fr } from '@/lib/format.ts'
import { TENUE, useReducedMotion } from '@/lib/mouvement.ts'
import { SEUILS_FENETRE_REM, useAuMoins } from '@/lib/seuils.ts'
import { useEntree } from '@/lib/useEntree.ts'
import { useSequence } from '@/lib/useSequence.ts'
import { BENCH_TABLE } from '../data.ts'
import { BenchChart, TITRES, type ImageBanc } from '../widgets/BenchChart.tsx'
import { section } from './Nav.tsx'

const IMAGES: readonly ImageBanc[] = ['s42', 's7', 'moyenne']
const PAS = [TENUE, TENUE, 0] as const
const SEGMENTS = [
  { value: 's42', label: 'Seed 42' },
  { value: 's7', label: 'Seed 7' },
  { value: 'moyenne', label: 'Moyenne' },
] as const
const COLONNES = ['Modèle', 'Seed 42', 'Seed 7', 'Hallucinations sur 17', 'Tokens/s', 'Sur GPU', 'Mots par réponse'] as const
/**
 * Les 13 thèmes des 17 questions, en tête du détail (texte de l'UX, C-libelles-P8 §5), vérifiés contre questions.json.
 * Une espace insécable tient « à hallucination » ensemble : à 390, « à » finissait seul une ligne (coordinateur, clôture de C).
 */
const THEMES = 'Les 13 thèmes : reconnaissance réseau, web, revue de code, analyse de logs, élévation de privilèges sous Linux, examen d’un poste Windows, crypto, CTF, Active Directory, programmation en Python, pièges à\u00a0hallucination, concision et conversation à plusieurs tours.'
/** La colonne du détail que la barre représente, selon l'image. La moyenne n'est pas une colonne. */
const COLONNE_LUE: Record<ImageBanc, number | null> = { s42: 1, s7: 2, moyenne: null }

function Banc() {
  const reduce = useReducedMotion()
  const anime = !reduce && typeof IntersectionObserver === 'function'
  const cadre = useRef<HTMLDivElement>(null)
  const [choix, setChoix] = useState<ImageBanc | null>(null)
  const { index, etat, jouer, arreter } = useSequence(PAS, cadre)
  const entree = useEntree(cadre, 'modele')
  useEffect(() => {
    if (entree) jouer()
  }, [entree, jouer])

  const image: ImageBanc = choix ?? (!anime ? 'moyenne' : etat === 'avant' ? 's42' : etat === 'joue' ? (IMAGES[index] ?? 'moyenne') : 'moyenne')
  const choisir = (v: string): void => {
    arreter()
    setChoix(v as ImageBanc)
  }

  return (
    <div className="modele-banc" ref={cadre}>
      <Segmented label="Image du banc d’essai" value={image} onChange={choisir} options={SEGMENTS} className="modele-images" />
      <BenchChart image={image} />
      <p className="sr" aria-live={choix ? 'polite' : 'off'}>
        {choix ? `${TITRES[image].titre}.` : ''}
      </p>
      <Detail lue={COLONNE_LUE[image]} />
    </div>
  )
}

/** Le détail, modèle par modèle : un vrai tableau, qui défile de côté en étroit et se replie sous sa légende. */
function Detail({ lue }: { lue: number | null }) {
  const id = useId()
  const large = useAuMoins(SEUILS_FENETRE_REM.etroit)
  const [ouvert, setOuvert] = useState(false)
  const [fin, setFin] = useState(false)
  const zone = useRef<HTMLDivElement>(null)
  const plie = !large && !ouvert
  // Le fondu de droite dit qu'il reste à voir : il part quand la zone est au bout, ou quand elle ne défile pas.
  const suivre = (el: HTMLElement | null): void => {
    if (el) setFin(el.scrollLeft + el.clientWidth >= el.scrollWidth - 1)
  }
  useEffect(() => {
    const el = zone.current
    if (!el) return
    suivre(el)
    if (typeof ResizeObserver === 'undefined') return
    const obs = new ResizeObserver(() => suivre(el))
    obs.observe(el)
    return () => obs.disconnect()
  }, [plie])
  return (
    <div className="modele-detail">
      <p className="modele-detail-legende" id={`${id}-legende`}>
        Le détail, modèle par modèle
      </p>
      {large ? null : (
        <button type="button" className="modele-plier" aria-expanded={ouvert} aria-controls={`${id}-zone`} onClick={() => setOuvert((o) => !o)}>
          {ouvert ? 'Replier le détail' : `Afficher le détail (${BENCH_TABLE.length} modèles)`}
        </button>
      )}
      <p id={`${id}-themes`} className="modele-detail-themes" data-plie={plie ? '' : undefined}>
        {fr(THEMES)}
      </p>
      <div
        ref={zone}
        id={`${id}-zone`}
        className="modele-tableau-zone"
        role="region"
        aria-labelledby={`${id}-legende`}
        tabIndex={0}
        data-plie={plie ? '' : undefined}
        data-fin={fin ? '' : undefined}
        onScroll={(e: UIEvent<HTMLDivElement>) => suivre(e.currentTarget)}
      >
        <table className="modele-tableau">
          <caption className="sr">Le détail, modèle par modèle</caption>
          <thead>
            <tr>
              {COLONNES.map((h, j) => (
                <th key={h} scope="col" data-lue={j === lue ? '' : undefined}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {BENCH_TABLE.map((row, i) => (
              <tr key={row[0]} data-choisie={i === 0 ? '' : undefined}>
                {row.map((cell, j) =>
                  j === 0 ? (
                    <th key={j} scope="row">
                      {cell}
                    </th>
                  ) : (
                    <td key={j} data-lue={j === lue ? '' : undefined}>
                      {fr(cell)}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** La fiche de ce qui tourne sous Prométhée : cinq faits et un extrait du prompt. En étroit, repliée sous son titre. */
function Fiche() {
  const id = useId()
  const large = useAuMoins(SEUILS_FENETRE_REM.etroit)
  const [ouvert, setOuvert] = useState(false)
  return (
    <div className="modele-fiche">
      <h3 className="t-titre-3 modele-fiche-titre">Ce qui tourne sous Prométhée</h3>
      {large ? null : (
        <button type="button" className="modele-plier" aria-expanded={ouvert} aria-controls={`${id}-fiche`} onClick={() => setOuvert((o) => !o)}>
          {ouvert ? 'Replier la fiche' : 'Afficher la fiche et l’extrait du prompt'}
        </button>
      )}
      <div id={`${id}-fiche`} className="modele-fiche-corps" data-plie={!large && !ouvert ? '' : undefined}>
        <DataList>
          <Fact label="Base">RedSage-Qwen3-8B-DPO (RISys-Lab, ICLR 2026)</Fact>
          <Fact label="Fichier">GGUF quantifié en Q4_K_M</Fact>
          <Fact label="Contexte">{fr('8 192 tokens, cache KV en q8_0 : environ 72 Ko par token, 600 Mo au total')}</Fact>
          <Fact label="Réglages">{fr('température 0,5 · top_p 0,9 · 2 048 tokens max par réponse')}</Fact>
          <Fact label="Carte">{fr('100 % sur le GPU d’une RTX 5060 Laptop')}</Fact>
        </DataList>
        <figure className="modele-citation">
          <blockquote>{fr('« Si tu n’es pas sûr d’une information (numéro de CVE, version, option de commande), dis-le clairement au lieu d’inventer. »')}</blockquote>
          <figcaption>Extrait du prompt système</figcaption>
        </figure>
      </div>
    </div>
  )
}

export function Modele() {
  const s = section('modele')
  return (
    <Section
      id={s.id}
      letter={s.lettre}
      name={s.nom}
      word={s.mot}
      title="Le modèle, choisi sur un banc d’essai"
      lead={<span className="modele-chapeau">{fr('Les mêmes 17 questions en français pour chaque modèle, notées à la main de 0 à 3.')}</span>}
    >
      <Banc />
      <div className="modele-suite">
        <Fiche />
        <ul className="modele-constats">
          <li className="modele-constat">
            <strong>Même RedSage invente.</strong> {fr('Il a reçu le drapeau « hallucination » sur 10 des 17 questions avec la seed 42, et sur 9 avec la seed 7.')}
          </li>
          <li className="modele-constat">
            <strong>Aucun modèle testé ne décode correctement le Base64 du CTF.</strong> Ils inventent le flag ou ne le donnent pas.
          </li>
        </ul>
      </div>
    </Section>
  )
}
