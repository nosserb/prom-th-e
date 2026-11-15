/**
 * Banc d'essai (P9 ; MVP 2 ε ; RESP 6) : la note de chaque modèle sur 3, pour une image donnée, seed 42, seed 7 ou la moyenne.
 * Chaque image est un graphique vrai et titré. La barre est à sa longueur dès la première image et saute d'une valeur à
 * l'autre, sans transition (MVT 2). Sans mesure pour cette image (qwen3.5:9b et deephat n'ont que la seed 42) : pas de
 * barre, « une seule seed », jamais une barre à zéro. WhiteRabbitNeo n'a pas de détail par seed : « ≈ 1,0 » dans les trois.
 * Chaque ligne est focalisable, de --ligne-min de haut : son nom accessible dit la note de l'image et le détail. L'infobulle le
 * montre sans transition : au survol (souris, stylet), au focus, et au toucher (un appui ouvre, un appui ailleurs ferme).
 * Échap la ferme. Elle part du début de la ligne en étroit, de la piste au large, et ne sort jamais de la ligne.
 * L'invite au détail suit le pointeur (CSS, hover) : « Survole une barre » là où l'on peut survoler, « Touche une barre » au
 * doigt (textes de l'UX). Si AIDE.toucher était vide, aucune invite au doigt plutôt qu'une fausse.
 * Aucune couleur hors jetons : une seule série (--serie-1, neutre). Le modèle choisi porte le mot « Prométhée » et sa barre
 * est en --or, la couleur de la sélection (modele.css, C-arbitrage-P2-P9 §1).
 */
import { useEffect, useState, type CSSProperties, type PointerEvent } from 'react'
import { fr } from '@/lib/format.ts'
import { BENCH, type BenchRow } from '../data.ts'

export type ImageBanc = 's42' | 's7' | 'moyenne'

/**
 * La valeur que dit un texte affiché (« 1,74 », « ≈ 1,0 »). La barre mesure ce que lit le lecteur (M9) : foundation-sec a
 * 1,735 de moyenne et affiche 1,74, sa barre fait 1,74. Le fait de `data.ts` ne change pas.
 */
const affichee = (texte: string, sinon: number): number => {
  const v = Number(texte.replace('≈', '').replace(',', '.').trim())
  return Number.isFinite(v) ? v : sinon
}

/** Ce que l'image montre pour un modèle : une note et son texte, ou rien (pas de mesure). */
function noteDe(row: BenchRow, image: ImageBanc): { valeur: number; texte: string } | null {
  // Sans aucun détail par seed, la note est la même dans les trois images.
  if (image === 'moyenne' || (row.s42 === undefined && row.s7 === undefined)) return { valeur: affichee(row.shown, row.score), texte: row.shown }
  const v = image === 's42' ? row.s42 : row.s7
  return v === undefined ? null : { valeur: v, texte: v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }
}

/**
 * Le titre et la phrase de chaque image, et si l'invite au détail la suit. Les trois sont dans la page, empilés : la plus haute
 * fixe la hauteur.
 */
export const TITRES: Record<ImageBanc, { titre: string; phrase: string; aide: boolean }> = {
  s42: { titre: 'Note sur 3, seed 42', phrase: 'Les 17 questions, une passe avec la seed 42.', aide: true },
  s7: { titre: 'Note sur 3, seed 7', phrase: 'La même passe avec la seed 7. qwen3.5:9b et deephat n’ont tourné qu’avec la seed 42.', aide: false },
  moyenne: { titre: 'Note moyenne sur 3', phrase: 'Moyenne des seeds 42 et 7 quand le modèle a tourné deux fois.', aide: true },
}
/** L'invite au détail, selon le pointeur (C-libelles-P8 §6). Vide, rien ne s'affiche au doigt. */
const AIDE = { survol: 'Survole une barre pour le détail.', toucher: 'Touche une barre pour le détail.' }
/** Le doigt ne survole pas : il ouvre l'infobulle par un appui. La souris et le stylet l'ouvrent au survol. */
const auDoigt = (e: PointerEvent): boolean => e.pointerType === 'touch'
const ORDRE: readonly ImageBanc[] = ['s42', 's7', 'moyenne']

export function BenchChart({ image }: { image: ImageBanc }) {
  const [bulle, setBulle] = useState<string | null>(null)
  // Ouverte au toucher, l'infobulle se ferme sur un appui hors des lignes (un appui sur une autre ligne l'y déplace).
  useEffect(() => {
    if (!bulle) return
    const ailleurs = (e: globalThis.PointerEvent): void => {
      if (!(e.target as Element | null)?.closest?.('.graphe-banc-ligne')) setBulle(null)
    }
    document.addEventListener('pointerdown', ailleurs)
    return () => document.removeEventListener('pointerdown', ailleurs)
  }, [bulle])
  return (
    <figure className="graphe-banc">
      <div className="graphe-banc-tete">
        {ORDRE.map((i) => (
          <div key={i} className="graphe-banc-image" data-etat={i === image ? 'montre' : undefined} aria-hidden={i === image ? undefined : true}>
            <h3 className="t-titre-3 graphe-banc-titre">{TITRES[i].titre}</h3>
            <p className="graphe-banc-phrase">
              {fr(TITRES[i].phrase)}
              {TITRES[i].aide ? (
                <>
                  <span className="graphe-banc-aide" data-pointeur="survol">{` ${AIDE.survol}`}</span>
                  {AIDE.toucher ? <span className="graphe-banc-aide" data-pointeur="toucher">{` ${fr(AIDE.toucher)}`}</span> : null}
                </>
              ) : null}
            </p>
          </div>
        ))}
      </div>
      <div className="graphe-banc-lignes" role="list" aria-label={TITRES[image].titre}>
        {BENCH.map((row) => {
          const note = noteDe(row, image)
          return (
            <div
              key={row.name}
              className="graphe-banc-ligne"
              data-choisi={row.pick ? '' : undefined}
              role="listitem"
              tabIndex={0}
              aria-label={`${row.name}${row.pick ? ', le modèle de Prométhée' : ''} : ${note ? `${note.texte} sur 3` : 'une seule seed, pas de note pour la seed 7'}. ${row.tip.join('. ')}`}
              onPointerEnter={(e) => {
                if (!auDoigt(e)) setBulle(row.name)
              }}
              onPointerLeave={(e) => {
                if (!auDoigt(e)) setBulle(null)
              }}
              onPointerDown={(e) => {
                if (auDoigt(e)) setBulle(row.name)
              }}
              onFocus={() => setBulle(row.name)}
              onBlur={() => setBulle(null)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setBulle(null)
              }}
            >
              <span className="graphe-banc-nom">
                {row.name}
                {row.pick ? <span className="graphe-banc-choix">Prométhée</span> : null}
              </span>
              <span className="graphe-banc-piste" style={note ? ({ '--valeur': note.valeur } as CSSProperties) : undefined} data-mesure={note ? undefined : 'aucune'}>
                {note ? <span className="graphe-banc-barre" /> : null}
                <span className="graphe-banc-valeur">{note ? note.texte : 'une seule seed'}</span>
              </span>
              {bulle === row.name ? (
                <span className="graphe-banc-bulle" role="tooltip">
                  <b>{row.name}</b>
                  {row.tip.map((ligne) => (
                    <span key={ligne}>{fr(ligne)}</span>
                  ))}
                </span>
              ) : null}
            </div>
          )
        })}
      </div>
      <div className="graphe-banc-axe" aria-hidden="true">
        {[0, 1, 2, 3].map((n) => (
          <span key={n}>{n}</span>
        ))}
      </div>
      <figcaption className="graphe-banc-pied">{fr('Entre deux seeds, la note d’un même modèle bouge jusqu’à 0,4. RedSage et qwen3.5:4b sont donc à égalité.')}</figcaption>
    </figure>
  )
}
