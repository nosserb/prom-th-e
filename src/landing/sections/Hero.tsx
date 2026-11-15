/**
 * Haut de la présentation (ARB 3.1, U3, U4, T24, V9 ; RESP 6 ; MVT 5 ; MVP 2 ι).
 * Ligne d'ouverture, le logo seul sur sa rangée avec la seule lueur de la page, puis le titre, le chapeau, l'action qui suit
 * l'état et la ligne d'état. À droite, le relevé « Console locale » : trois lignes de registre en ligne, une phrase et le chemin
 * vers `#demarrer` sinon, jamais une valeur que la page n'a pas lue. Dessous, les quatre repères.
 */
import '@/styles/presentation/hero.css'
import { ArrowRight } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import type { PlatformStatus } from '@shared/types.ts'
import { Embers, Logo } from '@/components/brand.tsx'
import { ButtonLink } from '@/components/Button.tsx'
import { Ps } from '@/components/Code.tsx'
import { Cell, Register } from '@/components/Register.tsx'
import { MarqueIssue } from '@/components/Status.tsx'
import { cx, fr, num } from '@/lib/format.ts'
import { SEUILS_FENETRE_REM, SEUIL_HAUTEUR_REM, pxParRem } from '@/lib/seuils.ts'
import type { IssueKind } from '@/lib/tons.ts'
import { useConnection, type ConnectionPhase } from '@/services/stores.tsx'

/* ------------------------------------------------------------------ Logo à l'échelle entière */

/** Le logo en cellules : 21 pour la flamme et sa marge, 89 pour le nom. 22 de haut. */
const LOGO_L = 110
const LOGO_H = 22

/**
 * `palier` : celui du Responsive (2 à 8), avant le passage aux pixels d'écran. Le hero le porte en `data-palier` : sous ×8, dans la
 * mise en page large, le titre prend le bas de --t-affiche (CD, critère 21 à 1280 × 600). Une seule source, ce calcul.
 * `cellule` : la cellule en px CSS, n pixels d'écran entiers.
 */
export interface EchelleDuLogo {
  palier: number
  cellule: number
}

/**
 * Palier et cellule du logo (RESP 6, ARB T24, critère 11 amendé par le QA). Palier du Responsive d'abord, en px CSS par cellule :
 * 2, 3 ou 4 en étroit, 4, 6 ou 8 au-delà, le plus grand que la colonne contient, sous un plafond de hauteur (25 % de la fenêtre,
 * ×3 sous 30 rem de haut). Puis le palier est porté sur la grille de l'écran : n pixels d'écran entiers par cellule, 2 au moins,
 * le plus proche du palier sans sortir de la colonne ni du plafond. À densité 1, 2 et 3 le palier est exact.
 * `round()` en CSS ne voit pas la densité : à 1,25 et 1,5, 330 et 660 px tombaient entre deux pixels d'écran.
 */
export function celluleDuLogo(colonne: number, fenetre: { largeur: number; hauteur: number }, rem: number, densite: number): EchelleDuLogo {
  const etroit = fenetre.largeur < SEUILS_FENETRE_REM.etroit * rem
  const plafond = fenetre.hauteur < SEUIL_HAUTEUR_REM * rem ? 3 : (fenetre.hauteur * 0.25) / LOGO_H
  const paliers = etroit ? [4, 3, 2] : [8, 6, 4, 3, 2]
  const palier = paliers.find((p) => p * LOGO_L <= colonne && p <= plafond) ?? 2
  let n = Math.max(2, Math.round(palier * densite))
  while (n > 2 && ((LOGO_L * n) / densite > colonne + 0.01 || n / densite > plafond + 0.001)) n--
  return { palier, cellule: n / densite }
}

/** L'échelle du logo, mesurée avant la première image puis suivie : largeur de la rangée, fenêtre, densité (zoom compris). */
function useEchelleDuLogo(rangee: RefObject<HTMLElement | null>): EchelleDuLogo | null {
  const [echelle, setEchelle] = useState<EchelleDuLogo | null>(null)
  useLayoutEffect(() => {
    const el = rangee.current
    if (!el) return
    const lire = (): void => {
      const colonne = el.getBoundingClientRect().width
      const e = celluleDuLogo(colonne, { largeur: window.innerWidth, hauteur: window.innerHeight }, pxParRem(), window.devicePixelRatio || 1)
      setEchelle((avant) => (avant?.palier === e.palier && avant.cellule === e.cellule ? avant : e))
    }
    lire()
    const observateur = typeof ResizeObserver === 'function' ? new ResizeObserver(lire) : null
    observateur?.observe(el)
    window.addEventListener('resize', lire)
    return () => {
      observateur?.disconnect()
      window.removeEventListener('resize', lire)
    }
  }, [rangee])
  return echelle
}

/* ------------------------------------------------------------------ État de la console */

const LIGNE: Record<ConnectionPhase, { kind: IssueKind; mot: string }> = {
  online: { kind: 'reussie', mot: 'Console locale en marche' },
  connecting: { kind: 'en-cours', mot: 'Recherche de la console locale…' },
  offline: { kind: 'neutre', mot: 'La console ne répond pas' },
  statique: { kind: 'neutre', mot: 'Console injoignable depuis cette page' },
  appairage: { kind: 'a-toi', mot: 'Téléphone à appairer' },
}

/**
 * « La console répond » (MVP 2, ι) : vrai quand la connexion passe en ligne pendant la visite, après l'avoir vue hors ligne.
 * La ligne d'état reçoit alors `data-frais` : le ton retombe en 400 ms (absent sous mouvement réduit et sur la page statique).
 */
export function useConsoleRepond(phase: ConnectionPhase): boolean {
  const vueHorsLigne = useRef(false)
  const [frais, setFrais] = useState(false)
  useEffect(() => {
    if (phase === 'online') {
      if (vueHorsLigne.current) setFrais(true)
      vueHorsLigne.current = false
      return
    }
    if (phase === 'offline') vueHorsLigne.current = true
    setFrais(false)
  }, [phase])
  return frais
}

/** Ligne d'état : la marque de l'issue, le mot, l'adresse en mono quand le serveur répond. Hero et « Démarrer ». */
export function LigneEtat({ phase, adresse, frais, className }: { phase: ConnectionPhase; adresse: string | null; frais: boolean; className?: string }) {
  const { kind, mot } = LIGNE[phase]
  return (
    <p className={cx('presentation-ligne-etat', className)} data-ton={phase === 'online' ? 'sur' : undefined} data-frais={frais ? '' : undefined}>
      <MarqueIssue kind={kind} />
      <span className="presentation-ligne-etat-mot">{mot}</span>
      {phase === 'online' && adresse ? <span className="t-donnee presentation-ligne-etat-adresse">{adresse}</span> : null}
    </p>
  )
}

/** « 127.0.0.1 » est un littéral : mono (critère 19). */
const BOUCLE = <span className="t-donnee">127.0.0.1</span>

/**
 * Une ligne du relevé : la rubrique en note, la valeur, et la marque d'une issue seulement en cas d'anomalie (ARB 3.2.2).
 * Rubrique sans capitales : les quatre repères en ont déjà, la vue de 1440 × 900 en garde 4 sur 6 (critère 6).
 */
function LigneDuReleve({ rubrique, issue, className, children }: { rubrique: string; issue?: IssueKind; className?: string; children: ReactNode }) {
  return (
    <Cell>
      <p className={className ? `hero-releve-ligne ${className}` : 'hero-releve-ligne'}>
        <span className="hero-releve-rubrique">{rubrique}</span>
        <span className="hero-releve-valeur">
          {issue ? <MarqueIssue kind={issue} /> : null}
          {children}
        </span>
      </p>
    </Cell>
  )
}

/**
 * Relevé « Console locale ». Sa hauteur est celle de ses trois lignes dans tous les états (MVT 5) : les lignes restent en
 * place, invisibles et vides, tant qu'il n'y a rien de lu, et la phrase de l'état prend leur place.
 */
function Releve({ phase, statut }: { phase: ConnectionPhase; statut: PlatformStatus | null }) {
  const lu = phase === 'online' ? statut : null
  const vide = '\u00a0'
  // Vide, la ligne du cerveau a la structure de la valeur lue la plus courante (le modèle, en mono) : la ligne de base de la
  // rubrique et celle du mono donnent 20,3 px, celle du texte 20,8. Le relevé garde ainsi sa hauteur quand le modèle arrive.
  const cerveau: [IssueKind | undefined, ReactNode] = !lu
    ? [undefined, <span className="t-donnee">{vide}</span>]
    : !lu.ollama.available
      ? ['echec', 'Ollama injoignable']
      : lu.models.selected
        ? [undefined, <span className="t-donnee">{lu.models.selected}</span>]
        : ['a-toi', lu.models.installed.length === 0 ? 'aucun modèle installé' : 'aucun modèle choisi']
  const moteur: [IssueKind | undefined, ReactNode] = !lu
    ? [undefined, vide]
    : lu.engine.available
      ? [undefined, <>PowerShell {lu.engine.version ? <span className="t-donnee">{lu.engine.version}</span> : null}</>]
      : ['echec', 'PowerShell indisponible']
  return (
    <div className="hero-releve" data-etat={lu ? 'lu' : 'vide'}>
      <p className="hero-releve-titre">Console locale</p>
      <div className="hero-releve-corps">
        <Register columns={1} label="Console locale" className="hero-releve-lignes">
          <LigneDuReleve rubrique="Cerveau" issue={cerveau[0]}>
            {cerveau[1]}
          </LigneDuReleve>
          <LigneDuReleve rubrique="Moteur" issue={moteur[0]}>
            {moteur[1]}
          </LigneDuReleve>
          <LigneDuReleve rubrique="Politique" className="hero-releve-politique">{lu ? `Refus par défaut : ${num(lu.policy.read + lu.policy.sensitive)}\u00a0commandes autorisées, ${num(lu.policy.destructive)}\u00a0destructrices` : vide}</LigneDuReleve>
        </Register>
        {phase === 'offline' || phase === 'statique' ? (
          <div className="hero-releve-phrase">
            {phase === 'statique' ? (
              <p>La console est un serveur local. Telle qu’elle est livrée, elle n’écoute que sur {BOUCLE}{'\u00a0'}: une page publiée ne peut pas la joindre.</p>
            ) : (
              <p>
                La console est un serveur local. Si elle est arrêtée, lance <Ps code="npm start" /> dans le dossier du projet.
              </p>
            )}
            <a className="presentation-lien" href="#demarrer" data-seul="">
              Voir l’installation
            </a>
          </div>
        ) : null}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ Hero */

export function Hero({ statut }: { statut: PlatformStatus | null }) {
  const { phase } = useConnection()
  const logo = useRef<SVGSVGElement>(null)
  const foyer = useRef<HTMLDivElement>(null)
  const echelle = useEchelleDuLogo(foyer)
  const frais = useConsoleRepond(phase)
  const titre = useId()
  const variables = echelle === null ? undefined : ({ '--hero-cellule': `${echelle.cellule}px` } as CSSProperties)

  return (
    <section className="vue hero-bande" data-vue="presentation" data-palier={echelle?.palier} aria-labelledby={titre}>
      <div className="vue-contenu hero-contenu">
        <p className="hero-ouverture">{fr('Προμηθεύς, « celui qui pense avant »')}</p>
        <div ref={foyer} className="hero-foyer" style={variables}>
          <Embers anchor={logo} className="hero-braises" />
          <Logo className="hero-logo" svgRef={logo} entrance="inscription" />
        </div>
        <div className="hero-corps">
          <div className="hero-principal">
            <h1 id={titre} className="t-affiche hero-titre">
              Une IA de cybersécurité qui tourne sur ton PC et ne modifie rien sans toi.
            </h1>
            <p className="t-chapeau hero-phrase">
              {fr('Prométhée lance des commandes PowerShell, lit et modifie tes fichiers, et audite les systèmes que tu as le droit de tester. Le modèle tourne en local avec Ollama. Avant qu’une commande change quoi que ce soit, tu la vois en entier et tu réponds oui ou non.')}
            </p>
            <div className="hero-etat" role="region" aria-label="État de la console locale">
              <div className="hero-rangee">
                {phase === 'online' ? (
                  <ButtonLink variant="feu" size="l" href="#console" iconEnd={<ArrowRight aria-hidden="true" />}>
                    Ouvrir la console
                  </ButtonLink>
                ) : (
                  <ButtonLink variant="feu" size="l" href="#demarrer" iconEnd={<ArrowRight aria-hidden="true" />}>
                    Installer la console
                  </ButtonLink>
                )}
                <ButtonLink variant="contour" size="l" href="#demo">
                  Voir une session
                </ButtonLink>
              </div>
              <LigneEtat phase={phase} adresse={statut?.server.listen ?? null} frais={frais} className={phase === 'statique' ? undefined : 'hero-ligne-etat'} />
            </div>
          </div>
          <Releve phase={phase} statut={statut} />
        </div>
        <Register columns={4} narrowColumns={2} className="hero-reperes">
          <Cell label="Modèle">
            <span>
              <span className="t-donnee">RedSage-Qwen3-8B</span>, quantifié en <span className="t-donnee">Q4_K_M</span>
            </span>
          </Cell>
          <Cell label="Contexte">
            <span>{fr('8 192 tokens')}</span>
          </Cell>
          <Cell label="Vitesse">
            <span>≈{'\u00a0'}60{'\u00a0'}tokens/s sur une RTX 5060 Laptop</span>
          </Cell>
          <Cell label="Deux interfaces">
            <span>Console web locale, et TUI dans le terminal</span>
          </Cell>
        </Register>
      </div>
    </section>
  )
}
