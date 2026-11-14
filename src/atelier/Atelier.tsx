/**
 * Atelier : page interne, servie en développement seulement (#atelier). Elle montre les jetons tels que la page les calcule :
 * chaque couleur est lue dans le navigateur au moment de l'affichage, chaque contraste est calculé sur ces valeurs.
 * F2 : couleurs et contrastes, styles de texte, échelles. F3 : primitives, motifs, tailles au doigt (Primitives.tsx).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Flame } from '@/components/brand.tsx'
import { analyserCouleur, contraste, hexa, superposer, type Rgba } from '@/lib/contraste.ts'
import Primitives from './Primitives.tsx'
import '@/styles/atelier.css'

interface Teinte {
  jeton: string
  emploi: string
}

const FONDS: Teinte[] = [
  { jeton: '--creux', emploi: 'terminal, bloc de code, champ' },
  { jeton: '--fond', emploi: 'page, registres, bandes' },
  { jeton: '--surface-1', emploi: 'dialogue, notification, menu' },
  { jeton: '--surface-2', emploi: 'ligne sélectionnée, lien actif' },
  { jeton: '--surface-3', emploi: 'survol d’une ligne, infobulle' },
]
const TEXTES: Teinte[] = [
  { jeton: '--texte', emploi: 'texte principal, raison d’un refus' },
  { jeton: '--texte-2', emploi: 'texte secondaire, état normal' },
  { jeton: '--texte-3', emploi: 'aides, exemples, inactif' },
  { jeton: '--or', emploi: 'lien, élément actif, ordinal' },
  { jeton: '--ambre', emploi: 'attention' },
  { jeton: '--patine', emploi: 'Lecture, issue réussie' },
  { jeton: '--danger', emploi: 'Destructrice, Interdite, refus, échec' },
  { jeton: '--code-commentaire', emploi: 'commentaire PowerShell, en italique' },
]
const TRAITS: (Teinte & { seuil?: number })[] = [
  { jeton: '--trait', emploi: 'séparation de lignes, décoratif' },
  { jeton: '--trait-2', emploi: 'tête de registre, contour d’un objet, décoratif' },
  { jeton: '--trait-fort', emploi: 'contour de tout contrôle', seuil: 3 },
  { jeton: '--bronze', emploi: 'frise seulement, jamais du texte' },
]
const GRAVITE = [
  { jeton: '--sev-info', nom: 'Information', nombre: '--texte' },
  { jeton: '--sev-low', nom: 'Faible', nombre: '--encre' },
  { jeton: '--sev-medium', nom: 'Moyenne', nombre: '--encre' },
  { jeton: '--sev-high', nom: 'Haute', nombre: '--encre' },
  { jeton: '--sev-critical', nom: 'Critique', nombre: '--encre' },
]
const APLATS = ['--ambre', '--feu', '--danger', '--or']
// Jeton et classe de la coloration (lib/psHighlight.ts) : l'échantillon porte la vraie classe, il montre ce que la page peint.
const CODE: [string, string][] = [['--code-commande', 'cmd'], ['--code-parametre', 'param'], ['--code-chaine', 'str'], ['--code-variable', 'var'], ['--code-nombre', 'num'], ['--code-operateur', 'op'], ['--code-commentaire', 'com'], ['--code-mot', 'mot'], ['--code-type', 'type']]
const SERIES = ['--serie-1', '--serie-2']
const TONS = [
  { ton: 'sur', mot: 'Lecture', niveau: '--niveau-lecture' },
  { ton: 'attention', mot: 'Sensible', niveau: '--niveau-sensible' },
  { ton: 'danger', mot: 'Destructrice', niveau: '--niveau-destructrice' },
  { ton: 'eteint', mot: 'Annulée', niveau: null },
]

const STYLES = [
  { classe: 't-affiche', emploi: 'h1 de la présentation', exemple: 'Une IA de cybersécurité qui tourne sur ton PC' },
  { classe: 't-titre-1', emploi: 'h2 de section, présentation', exemple: 'Ce qui se passe entre ta demande et la réponse' },
  { classe: 't-titre-2', emploi: 'h1 de page, console (20 px en étroit)', exemple: 'Tableau de bord' },
  { classe: 't-titre-3', emploi: 'titre de registre, mot d’état, h3', exemple: 'Pare-feu actif sur les trois profils' },
  { classe: 't-chapeau', emploi: 'chapeau', exemple: 'Le modèle propose, l’interpréteur vérifie, et rien ne s’exécute sans ton accord.' },
  { classe: 't-corps', emploi: 'prose de la présentation', exemple: 'Chaque commande passe par une liste d’autorisation avant d’atteindre PowerShell.' },
  { classe: 't-interface', emploi: 'console', exemple: 'Dernier audit il y a 3 jours, 2 constats à traiter.' },
  { classe: 't-note', emploi: 'aides, états, niveaux', exemple: 'Lecture seule, sans effet sur le système.' },
  { classe: 't-chiffre', emploi: 'compte de « À traiter »', exemple: '12 480' },
  { classe: 't-chiffre-s', emploi: 'statistiques', exemple: '38,4 tokens/s' },
  { classe: 't-commande', emploi: 'commande à confirmer (16 px en étroit)', exemple: 'Get-NetFirewallProfile' },
  { classe: 't-code', emploi: 'terminal, blocs de code', exemple: 'Get-ChildItem -Path C:\\Temp -Filter *.log' },
  { classe: 't-saisie', emploi: 'saisie du terminal (16 px en étroit ou au doigt)', exemple: 'Get-Date' },
  { classe: 't-donnee', emploi: 'littéraux', exemple: '127.0.0.1:8080' },
  { classe: 't-etiquette', emploi: 'en-tête de colonne, rubrique', exemple: 'Gravité' },
]

const ESPACES = ['--esp-1', '--esp-2', '--esp-3', '--esp-4', '--esp-5', '--esp-6', '--esp-7', '--esp-8', '--esp-9', '--esp-10', '--esp-section', '--esp-gouttiere', '--esp-gouttiere-presentation', '--esp-colonnes']
const DIMENSIONS = ['--page-max', '--page-max-presentation', '--lat-l', '--barre-h', '--barre-h-presentation']
const CONTROLES = ['--ctl-s', '--ctl-m', '--ctl-l', '--ligne-min', '--cible-min', '--rangee']
const ICONES = ['--ico-s', '--ico-m']
const RAYONS = ['--r-0', '--r-controle', '--r-flottant']
const DUREES = ['--duree-1', '--duree-2', '--duree-3', '--duree-4', '--pas-feu', '--attente', '--allumage']
const COURBES = ['--courbe-entree', '--courbe-sortie', '--courbe-standard', '--mvt-survol', '--mvt-etat', '--mvt-entree', '--mvt-entree-s', '--mvt-sortie']
const PILE = ['--z-collant', '--z-barre', '--z-tiroir', '--z-calque', '--z-notification']

const deux = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const px = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })

interface Lecture {
  couleur: Map<string, Rgba>
  longueur: Map<string, number>
  brut: Map<string, string>
  selection: Rgba | null
  styles: Map<string, string>
}

/** Lit tous les jetons à travers une sonde : la couleur et la longueur calculées, et le texte brut de la propriété. */
function lire(sonde: HTMLElement, exemples: Map<string, HTMLElement>): Lecture {
  const racine = getComputedStyle(document.documentElement)
  const couleur = new Map<string, Rgba>()
  const longueur = new Map<string, number>()
  const brut = new Map<string, string>()
  const teintes = [...FONDS, ...TEXTES, ...TRAITS].map((t) => t.jeton)
  for (const jeton of [...teintes, ...GRAVITE.map((g) => g.jeton), '--encre', '--feu', '--anneau', '--voile', ...CODE.map(([j]) => j), ...SERIES]) {
    sonde.style.color = `var(${jeton})`
    const c = analyserCouleur(getComputedStyle(sonde).color)
    if (c) couleur.set(jeton, c)
  }
  sonde.style.color = ''
  for (const jeton of [...ESPACES, ...DIMENSIONS, ...CONTROLES, ...ICONES, ...RAYONS, '--flamme', '--cellule']) {
    sonde.style.width = `var(${jeton})`
    longueur.set(jeton, parseFloat(getComputedStyle(sonde).width))
  }
  sonde.style.width = ''
  for (const jeton of [...DUREES, ...COURBES, ...PILE, '--elev-flottant', '--opsz']) brut.set(jeton, racine.getPropertyValue(jeton).trim())
  const styles = new Map<string, string>()
  for (const [classe, el] of exemples) {
    const cs = getComputedStyle(el)
    const famille = cs.fontFamily.split(',')[0]?.replace(/['"]/g, '').replace(' Variable', '') ?? ''
    const opsz = /"opsz"\s+([\d.]+)/.exec(cs.fontVariationSettings)?.[1]
    const approche = cs.letterSpacing === 'normal' ? '' : `, approche ${px.format(parseFloat(cs.letterSpacing))} px`
    styles.set(classe, `${famille} ${cs.fontWeight}, ${px.format(parseFloat(cs.fontSize))} / ${px.format(parseFloat(cs.lineHeight))} px${famille.startsWith('Bricolage') && opsz ? `, opsz ${opsz}` : ''}${approche}`)
  }
  return { couleur, longueur, brut, selection: analyserCouleur(getComputedStyle(sonde, '::selection').backgroundColor), styles }
}

function Verdict({ ok }: { ok: boolean | null }) {
  if (ok === null) return <td className="atelier-verdict">décoratif</td>
  return <td className={ok ? 'atelier-verdict' : 'atelier-verdict atelier-echec'}>{ok ? 'ok' : 'ECHEC'}</td>
}

function Partie({ id, titre, children }: { id: string; titre: string; children: ReactNode }) {
  return (
    <section className="atelier-partie" aria-labelledby={id}>
      <h2 id={id} className="t-titre-2">{titre}</h2>
      {children}
    </section>
  )
}

/** Un tableau large défile dans son cadre, pas la page (RESP R3). La zone se prend au clavier et porte le nom du tableau. */
function Defile({ nom, children }: { nom: string; children: ReactNode }) {
  return (
    <div className="atelier-defile" role="region" aria-label={nom} tabIndex={0}>
      {children}
    </div>
  )
}

/** Une ligne par teinte, une case par fond : le nombre est écrit dans la teinte, sur le fond. */
function TableSurFonds({ titre, teintes, seuil, c }: { titre: string; teintes: (Teinte & { seuil?: number })[]; seuil: number | null; c: Map<string, Rgba> }) {
  return (
    <Defile nom={titre}>
    <table className="atelier-table">
      <caption className="t-titre-3">{titre}</caption>
      <thead className="t-etiquette">
        <tr>
          <th scope="col">Jeton</th>
          <th scope="col">Valeur</th>
          {FONDS.map((f) => <th key={f.jeton} scope="col">{f.jeton.slice(2)}</th>)}
          <th scope="col">Mini</th>
          <th scope="col">Verdict</th>
        </tr>
      </thead>
      <tbody>
        {teintes.map((t) => {
          const teinte = c.get(t.jeton)
          const rapports = FONDS.map((f) => {
            const fond = c.get(f.jeton)
            return teinte && fond ? contraste(teinte, fond) : 0
          })
          const mini = Math.min(...rapports)
          const s = t.seuil ?? seuil
          return (
            <tr key={t.jeton}>
              <th scope="row"><span className="t-donnee">{t.jeton}</span><span className="atelier-emploi t-note">{t.emploi}</span></th>
              <td className="t-donnee">{teinte ? hexa(teinte) : '?'}</td>
              {FONDS.map((f, i) => (
                <td key={f.jeton} className="atelier-case t-donnee" style={{ background: `var(${f.jeton})`, color: `var(${t.jeton})` }}>
                  {deux.format(rapports[i] ?? 0)}
                </td>
              ))}
              <td className="t-donnee">{deux.format(mini)}</td>
              <Verdict ok={s === null ? null : mini >= s} />
            </tr>
          )
        })}
      </tbody>
    </table>
    </Defile>
  )
}

function Couleurs({ m }: { m: Lecture }) {
  const c = m.couleur
  const ratio = (a: string, b: string): number => {
    const x = c.get(a)
    const y = c.get(b)
    return x && y ? contraste(x, y) : 0
  }
  const voile = c.get('--voile')
  const texte = c.get('--texte')
  const fond = c.get('--fond')
  const voileRapport = voile && texte && fond ? contraste(superposer(voile, texte), superposer(voile, fond)) : 0
  const selection = m.selection && texte ? contraste(texte, m.selection) : 0
  return (
    <Partie id="atelier-couleurs" titre="Couleurs et contrastes">
      <p className="atelier-chapeau t-interface">
        Chaque nombre est le rapport de contraste WCAG de la teinte de sa ligne, écrite sur le fond de sa colonne. Les valeurs sont lues dans la page à
        l’affichage. Le même calcul que <span className="t-donnee">.equipe/cd-contraste-final.ts</span> doit donner les mêmes nombres.
      </p>
      <ul className="atelier-nuancier">
        {FONDS.map((f) => (
          <li key={f.jeton}>
            <span className="atelier-pastille" style={{ background: `var(${f.jeton})` }} />
            <span className="t-donnee">{f.jeton}</span>
            <span className="t-note atelier-emploi">{f.emploi}</span>
            <span className="t-donnee atelier-emploi">{c.get(f.jeton) ? hexa(c.get(f.jeton)!) : '?'}</span>
          </li>
        ))}
      </ul>
      <TableSurFonds titre="Textes, seuil 4,5" teintes={TEXTES} seuil={4.5} c={c} />
      <TableSurFonds titre="Traits, seuil 3 pour le contour d’un contrôle" teintes={TRAITS} seuil={null} c={c} />
      <TableSurFonds titre="Anneau de focus, seuil 3" teintes={[{ jeton: '--anneau', emploi: '2 px, décalé de 2 px' }]} seuil={3} c={c} />

      <Defile nom="Gravité : segment et nombre">
      <table className="atelier-table">
        <caption className="t-titre-3">Gravité : segment sur surface 1 (seuil 3), nombre dans le segment (seuil 4,5)</caption>
        <thead className="t-etiquette">
          <tr>
            <th scope="col">Cran</th>
            <th scope="col">Valeur</th>
            <th scope="col">Sur surface 1</th>
            <th scope="col">Sur surface 2</th>
            <th scope="col">Nombre</th>
            <th scope="col">Écart avec le précédent</th>
            <th scope="col">Verdict</th>
          </tr>
        </thead>
        <tbody>
          {GRAVITE.map((g, i) => {
            const s1 = ratio(g.jeton, '--surface-1')
            const nombre = ratio(g.nombre, g.jeton)
            const precedent = GRAVITE[i - 1]
            return (
              <tr key={g.jeton}>
                <th scope="row"><span className="t-donnee">{g.jeton}</span><span className="atelier-emploi t-note">{g.nom}</span></th>
                <td className="t-donnee">{c.get(g.jeton) ? hexa(c.get(g.jeton)!) : '?'}</td>
                <td className="t-donnee">{deux.format(s1)}</td>
                <td className="t-donnee">{deux.format(ratio(g.jeton, '--surface-2'))}</td>
                <td className="atelier-case t-donnee" style={{ background: `var(${g.jeton})`, color: `var(${g.nombre})` }}>{deux.format(nombre)}</td>
                <td className="t-donnee">{precedent ? deux.format(ratio(g.jeton, precedent.jeton)) : ''}</td>
                <Verdict ok={s1 >= 3 && nombre >= 4.5} />
              </tr>
            )
          })}
        </tbody>
      </table>
      </Defile>

      <Defile nom="Aplats, voile, sélection, séries">
      <table className="atelier-table">
        <caption className="t-titre-3">Aplats, voile, sélection, séries</caption>
        <thead className="t-etiquette">
          <tr>
            <th scope="col">Cas</th>
            <th scope="col">Échantillon</th>
            <th scope="col">Rapport</th>
            <th scope="col">Exigé</th>
            <th scope="col">Verdict</th>
          </tr>
        </thead>
        <tbody>
          {APLATS.map((a) => {
            const r = ratio('--encre', a)
            return (
              <tr key={a}>
                <th scope="row" className="t-donnee">--encre sur {a}</th>
                <td className="atelier-case t-donnee" style={{ background: `var(${a})`, color: 'var(--encre)' }}>Exécuter</td>
                <td className="t-donnee">{deux.format(r)}</td>
                <td className="t-donnee">4,5 au moins</td>
                <Verdict ok={r >= 4.5} />
              </tr>
            )
          })}
          <tr>
            <th scope="row" className="t-donnee">--texte à travers --voile</th>
            <td className="atelier-case t-donnee atelier-voile">
              <span className="atelier-voile-texte">Texte sous le dialogue</span>
              <span className="atelier-voile-calque" aria-hidden="true" />
            </td>
            <td className="t-donnee">{deux.format(voileRapport)}</td>
            <td className="t-donnee">moins de 3</td>
            <Verdict ok={voileRapport < 3} />
          </tr>
          <tr>
            <th scope="row" className="t-donnee">::selection</th>
            <td className="atelier-case t-donnee atelier-selection">{m.selection ? hexa(m.selection) : '?'}</td>
            <td className="t-donnee">{deux.format(selection)}</td>
            <td className="t-donnee">4,5 au moins</td>
            <Verdict ok={selection >= 4.5} />
          </tr>
          {SERIES.map((s) => {
            const r = ratio(s, '--surface-1')
            return (
              <tr key={s}>
                <th scope="row" className="t-donnee">{s} sur --surface-1</th>
                <td className="atelier-case" style={{ background: 'var(--surface-1)' }}><span className="atelier-barre" style={{ background: `var(${s})` }} /></td>
                <td className="t-donnee">{deux.format(r)}</td>
                <td className="t-donnee">3 au moins</td>
                <Verdict ok={r >= 3} />
              </tr>
            )
          })}
        </tbody>
      </table>
      </Defile>

      <Defile nom="Coloration PowerShell sur le fond creux">
      <table className="atelier-table">
        <caption className="t-titre-3">Coloration PowerShell sur le fond creux, seuil 4,5 (valeurs de l’héritage, sauf le commentaire)</caption>
        <thead className="t-etiquette">
          <tr>
            <th scope="col">Jeton</th>
            <th scope="col">Échantillon</th>
            <th scope="col">Rapport</th>
            <th scope="col">Verdict</th>
          </tr>
        </thead>
        <tbody>
          {CODE.map(([j, classe]) => {
            const r = ratio(j, '--creux')
            return (
              <tr key={j}>
                <th scope="row" className="t-donnee">{j}</th>
                <td className="atelier-case" style={{ background: 'var(--creux)' }}>
                  <span className="ps">
                    <span className={`k-${classe}`}>Get-Date -Format o</span>
                  </span>
                </td>
                <td className="t-donnee">{deux.format(r)}</td>
                <Verdict ok={r >= 4.5} />
              </tr>
            )
          })}
        </tbody>
      </table>
      </Defile>

      <h3 className="t-titre-3 atelier-sous-titre">Tons et niveaux</h3>
      <ul className="atelier-tons">
        {TONS.map((t) => (
          <li key={t.ton} data-ton={t.ton} className="atelier-ton t-note">
            <span className="atelier-carre" aria-hidden="true" />
            <span>
              <span className="t-donnee">data-ton="{t.ton}"</span> {t.mot}
              {t.niveau ? <span className="atelier-emploi"> {t.niveau}</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </Partie>
  )
}

function Textes({ m, exemples }: { m: Lecture | null; exemples: (classe: string) => (el: HTMLElement | null) => void }) {
  return (
    <Partie id="atelier-textes" titre="Styles de texte">
      <p className="atelier-chapeau t-interface">
        Une classe par style. Le relevé à droite est calculé par le navigateur sur l’exemple, à la largeur actuelle de la fenêtre.
      </p>
      <ul className="atelier-styles">
        {STYLES.map((s) => (
          <li key={s.classe}>
            <div className="atelier-style-tete">
              <span className="t-donnee">.{s.classe}</span>
              <span className="t-note atelier-emploi">{s.emploi}</span>
              <span className="t-note atelier-emploi">{m?.styles.get(s.classe) ?? ''}</span>
            </div>
            <p ref={exemples(s.classe)} className={s.classe}>{s.exemple}</p>
          </li>
        ))}
      </ul>
    </Partie>
  )
}

function Ligne({ jeton, valeur, children }: { jeton: string; valeur: string; children?: ReactNode }) {
  return (
    <li className="atelier-mesure">
      <span className="t-donnee">{jeton}</span>
      <span className="t-donnee atelier-emploi">{valeur}</span>
      <span className="atelier-trace">{children}</span>
    </li>
  )
}

function Echelles({ m }: { m: Lecture }) {
  const l = (j: string): string => `${px.format(m.longueur.get(j) ?? 0)} px`
  return (
    <Partie id="atelier-echelles" titre="Échelles">
      <h3 className="t-titre-3 atelier-sous-titre">Espacements</h3>
      <ul className="atelier-liste">
        {ESPACES.map((j) => (
          <Ligne key={j} jeton={j} valeur={l(j)}><span className="atelier-regle" style={{ inlineSize: `var(${j})` }} /></Ligne>
        ))}
      </ul>
      <h3 className="t-titre-3 atelier-sous-titre">Dimensions</h3>
      <ul className="atelier-liste">
        {DIMENSIONS.map((j) => <Ligne key={j} jeton={j} valeur={l(j)} />)}
      </ul>
      <h3 className="t-titre-3 atelier-sous-titre">Contrôles et cibles (44 px sous 37,5 rem ou au doigt)</h3>
      <ul className="atelier-liste">
        {CONTROLES.map((j) => (
          <Ligne key={j} jeton={j} valeur={l(j)}><span className="atelier-controle" style={{ minBlockSize: `var(${j})` }} /></Ligne>
        ))}
      </ul>
      <h3 className="t-titre-3 atelier-sous-titre">Icônes et flamme</h3>
      <ul className="atelier-liste">
        {ICONES.map((j) => (
          <Ligne key={j} jeton={j} valeur={l(j)}><span className="atelier-icone" style={{ inlineSize: `var(${j})`, blockSize: `var(${j})` }} /></Ligne>
        ))}
        <Ligne jeton="--cellule" valeur={`${l('--cellule')}, l’unité de chaque motif`}>
          <span className="atelier-icone" style={{ inlineSize: 'var(--cellule)', blockSize: 'var(--cellule)' }} />
        </Ligne>
        <Ligne jeton="--flamme" valeur={`${l('--flamme')} de large, 18 cellules`}>
          <Flame className="atelier-flamme" />
        </Ligne>
      </ul>
      <h3 className="t-titre-3 atelier-sous-titre">Rayons et élévation</h3>
      <ul className="atelier-liste">
        {RAYONS.map((j) => (
          <Ligne key={j} jeton={j} valeur={l(j)}><span className="atelier-rayon" style={{ borderRadius: `var(${j})` }} /></Ligne>
        ))}
        <Ligne jeton="--elev-flottant" valeur={m.brut.get('--elev-flottant') ?? ''}><span className="atelier-flottant" /></Ligne>
      </ul>
      <h3 className="t-titre-3 atelier-sous-titre">Mouvement</h3>
      <ul className="atelier-liste">
        {DUREES.map((j) => <Ligne key={j} jeton={j} valeur={m.brut.get(j) ?? ''} />)}
        {COURBES.map((j) => <Ligne key={j} jeton={j} valeur={m.brut.get(j) ?? ''} />)}
      </ul>
      <h3 className="t-titre-3 atelier-sous-titre">Empilement</h3>
      <ul className="atelier-liste">
        {PILE.map((j) => <Ligne key={j} jeton={j} valeur={m.brut.get(j) ?? ''} />)}
      </ul>
    </Partie>
  )
}

export default function Atelier() {
  const sonde = useRef<HTMLSpanElement>(null)
  const exemples = useRef(new Map<string, HTMLElement>())
  const [m, setM] = useState<Lecture | null>(null)
  const exemple = useCallback(
    (classe: string) => (el: HTMLElement | null) => {
      if (el) exemples.current.set(classe, el)
      else exemples.current.delete(classe)
    },
    [],
  )

  useEffect(() => {
    document.title = 'Atelier · Prométhée'
    const relire = (): void => {
      if (sonde.current) setM(lire(sonde.current, exemples.current))
    }
    relire()
    // Les jetons changent avec la fenêtre (contrôles, titre de page) et quand les polices arrivent (hauteurs de ligne).
    window.addEventListener('resize', relire)
    // jsdom n'a pas document.fonts.
    void (document as { fonts?: FontFaceSet }).fonts?.ready.then(relire)
    return () => window.removeEventListener('resize', relire)
  }, [])

  return (
    <main className="atelier t-interface">
      <header className="atelier-tete">
        <p className="t-etiquette atelier-emploi">Page interne, en développement seulement</p>
        <h1 className="t-titre-2">Atelier des jetons</h1>
        <p className="t-interface atelier-emploi">
          Étape F3 : couleurs, styles de texte, échelles, puis chaque primitive dans chaque état. Axe optique à la racine : {m?.brut.get('--opsz') ?? '?'}.
        </p>
      </header>
      <span ref={sonde} className="atelier-sonde" aria-hidden="true" />
      {m ? <Couleurs m={m} /> : null}
      <Textes m={m} exemples={exemple} />
      {m ? <Echelles m={m} /> : null}
      <Primitives />
    </main>
  )
}
