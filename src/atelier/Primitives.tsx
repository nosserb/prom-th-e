/**
 * Atelier, partie F3 : chaque primitive dans chaque état, les motifs, les tailles au doigt, et les points à trancher par le CD.
 * Un état qui demande un geste (survol, focus, appui) est montré par `data-force` : la feuille du composant le lit comme le geste.
 * Aucune donnée ne vient de l'API : les exemples sont écrits ici, et aucun bouton de cette page ne lance quoi que ce soit.
 */
import { Download, Play, ScanSearch, Search, ShieldX, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Flame, Logo, Meander, MeanderGauge } from '@/components/brand.tsx'
import { Button, ButtonLink, IconButton, type Variante } from '@/components/Button.tsx'
import { CopyButton, Kbd, Output, Ps } from '@/components/Code.tsx'
import { Checkbox, Field, Input, Range, SearchField, Select, Switch, Textarea } from '@/components/Field.tsx'
import { Empty, ErrorBlock, Loading, Message, Skeleton } from '@/components/Message.tsx'
import { ConfirmDialog, Modal, Notification, PanneauCalque, Toasts, Volet } from '@/components/Overlay.tsx'
import { Band, Cell, DataList, Fact, Register } from '@/components/Register.tsx'
import { Section } from '@/components/Section.tsx'
import { Issue, Level, SeverityGauge } from '@/components/Status.tsx'
import { Table, type Colonne } from '@/components/Table.tsx'
import { Segmented, TabPanel, Tabs } from '@/components/Tabs.tsx'
import { Label, Ordinal, PageHead, Repli } from '@/components/Text.tsx'
import { issueDeLaFin, issueDuJournal, ISSUE_DE_LA_PROPOSITION, type IssueKind } from '@/lib/tons.ts'
import { ToastProvider, useToast } from '@/services/stores.tsx'

const rien = (): void => undefined

function Partie({ id, titre, chapeau, children }: { id: string; titre: string; chapeau?: ReactNode; children: ReactNode }) {
  return (
    <section className="atelier-partie" aria-labelledby={id}>
      <h2 id={id} className="t-titre-2">
        {titre}
      </h2>
      {chapeau ? <p className="atelier-chapeau t-interface">{chapeau}</p> : null}
      {children}
    </section>
  )
}

function Sous({ children }: { children: ReactNode }) {
  return <h3 className="t-titre-3 atelier-sous-titre">{children}</h3>
}

/** Pose data-force sur les éléments choisis d'un composant qui ne le transmet pas (onglets, segments). */
function Force({ etat, selecteur, children }: { etat: string; selecteur: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    for (const el of ref.current?.querySelectorAll(selecteur) ?? []) el.setAttribute('data-force', etat)
  })
  return (
    <div ref={ref} className="atelier-force">
      {children}
    </div>
  )
}

/** Une grille d'états : une ligne par variante, une colonne par état. */
function Grille({ colonnes, lignes }: { colonnes: string[]; lignes: { nom: ReactNode; cases: ReactNode[] }[] }) {
  return (
    <div className="atelier-grille" style={{ gridTemplateColumns: `minmax(7rem, auto) repeat(${colonnes.length}, minmax(max-content, 1fr))` }}>
      <span />
      {colonnes.map((c) => (
        <span key={c} className="t-etiquette rubrique">
          {c}
        </span>
      ))}
      {lignes.map((l, i) => (
        <div key={i} className="atelier-grille-ligne">
          <span className="t-donnee atelier-emploi">{l.nom}</span>
          {l.cases.map((c, j) => (
            <span key={j} className="atelier-grille-case">
              {c}
            </span>
          ))}
        </div>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ Points à trancher

function PointsCD() {
  return (
    <Partie
      id="atelier-cd"
      titre="Arbitrage du CD"
      chapeau="Les neuf points ouverts en F3 sont tranchés (C-arbitrage-atelier.md, partie 1). Ce que cette page montre depuis, avant le gel des jetons."
    >
      <ol className="atelier-points t-interface">
        <li>
          <p>
            Commentaire du code en <span className="t-donnee">#728aa1</span> : gardé, dans un bloc de code seulement, en italique.
          </p>
          <Ps as="bloc" code={'# Pare-feu : les trois profils\nGet-NetFirewallProfile | Select-Object Name, Enabled'} />
        </li>
        <li>Coin cranté du feu gardé. Survol : le haut du dégradé à 70 % d’ambre vers le blanc cassé, le bas à l’ambre. Contour : bord en cendre claire. Danger : fond rouge à 12 %.</li>
        <li>Issue : la marque porte la couleur, le mot reste en texte principal. « Refusée » : le bouclier barré en rouge à la place du carré. Un échec se dit « échec, code 1 ».</li>
        <li>Ton refus d’une proposition du modèle : « Écartée par toi », neutre, jamais le rouge ni le bouclier.</li>
        <li>Jauge de méandre : or et trait 2. Bascule active : contour et pouce or, piste sans teinte.</li>
        <li>Onglets à 40 px au pointeur fin et 44 au doigt (jeton de rangée). Segments à la hauteur du contrôle, contour du groupe rentré.</li>
        <li>Cellule de 2 px réservée en jeton. Chaque motif s’écrit en cellules, le calage sur des pixels entiers arrive en F4.</li>
        <li>Au doigt, la colonne « survol » montre le repos.</li>
        <li>Un bouton qui peut être occupé porte une icône : l’icône cède sa place à un carré de 2 × 2 cases.</li>
      </ol>
    </Partie>
  )
}

// ------------------------------------------------------------------ Boutons

const ETATS = ['repos', 'survol', 'focus', 'actif', 'désactivé', 'chargement'] as const
type Etat = (typeof ETATS)[number]

/** Un état sans geste : survol, focus et appui forcés, désactivé. L'état « chargement » passe par EtatBouton. */
const forcer = (etat: Etat): { 'data-force'?: string; disabled?: boolean } =>
  etat === 'survol' || etat === 'focus' || etat === 'actif' ? { 'data-force': etat } : etat === 'désactivé' ? { disabled: true } : {}

const BOUTONS: { variant: Variante; libelle: string; icone?: ReactNode }[] = [
  { variant: 'feu', libelle: 'Exécuter', icone: <Play aria-hidden="true" /> },
  { variant: 'contour', libelle: 'Analyser', icone: <ScanSearch aria-hidden="true" /> },
  { variant: 'nu', libelle: 'Annuler' },
  { variant: 'danger', libelle: 'Supprimer', icone: <Trash2 aria-hidden="true" /> },
]

/** Un bouton dans un état. Sans icône, un bouton n'est jamais occupé (CD, décision 11) : la case le dit. */
function EtatBouton({ b, etat }: { b: (typeof BOUTONS)[number]; etat: Etat }) {
  if (etat === 'chargement') {
    return b.icone ? (
      <Button variant={b.variant} icon={b.icone} busy>
        {b.libelle}
      </Button>
    ) : (
      <span className="t-note atelier-emploi">jamais occupé</span>
    )
  }
  return (
    <Button variant={b.variant} icon={b.icone} {...forcer(etat)}>
      {b.libelle}
    </Button>
  )
}

function Boutons() {
  return (
    <Partie id="atelier-boutons" titre="Boutons" chapeau="Quatre variantes, trois tailles. Un seul bouton feu par calque visible : cette page en montre plusieurs pour les comparer.">
      <Grille
        colonnes={[...ETATS]}
        lignes={BOUTONS.map((b) => ({
          nom: b.variant,
          cases: ETATS.map((e) => <EtatBouton key={e} b={b} etat={e} />),
        }))}
      />
      <Sous>Boutons à icône seule (20 px dans un carré de la hauteur du contrôle)</Sous>
      <Grille
        colonnes={[...ETATS]}
        lignes={(['nu', 'contour', 'danger'] as const).map((v) => ({
          nom: v,
          cases: ETATS.map((e) => (
            <IconButton key={e} variant={v} label={v === 'danger' ? 'Supprimer' : 'Rechercher'} icon={v === 'danger' ? <Trash2 /> : <Search />} busy={e === 'chargement'} {...forcer(e)} />
          )),
        }))}
      />
      <Sous>Tailles</Sous>
      <div className="atelier-rangee">
        {(['s', 'm', 'l'] as const).map((t) => (
          <Button key={t} size={t} variant="contour" icon={<Download aria-hidden="true" />}>
            Taille {t}
          </Button>
        ))}
        {(['s', 'm', 'l'] as const).map((t) => (
          <IconButton key={t} size={t} variant="contour" label={`Télécharger, taille ${t}`} icon={<Download />} />
        ))}
        <ButtonLink href="#atelier-boutons" variant="contour">
          Lien en bouton
        </ButtonLink>
      </div>
      <div className="atelier-etroit">
        <Button variant="feu" block>
          Bouton pleine largeur
        </Button>
      </div>
    </Partie>
  )
}

// ------------------------------------------------------------------ Champs

function Champs() {
  const [coche, setCoche] = useState(false)
  const [bascule, setBascule] = useState(true)
  const [niveau, setNiveau] = useState('3')
  return (
    <Partie id="atelier-champs" titre="Champs" chapeau="Le libellé au-dessus, l’aide dessous, l’erreur sous l’aide. 16 px de texte saisi sous 37,5 rem ou au doigt.">
      <div className="atelier-colonnes">
        <Field label="Repos" help="Une adresse IPv4 ou un nom d’hôte.">
          <Input placeholder="127.0.0.1" />
        </Field>
        <Field label="Survol">
          <Input data-force="survol" defaultValue="127.0.0.1" mono />
        </Field>
        <Field label="Focus">
          <Input data-force="focus" defaultValue="127.0.0.1" mono />
        </Field>
        <Field label="Désactivé" help="Rien à saisir tant que l’audit tourne.">
          <Input disabled defaultValue="127.0.0.1" mono />
        </Field>
        <Field label="Erreur" error="Cette adresse n’est pas sur la liste de tes cibles." optional>
          <Input defaultValue="192.0.2.10" mono />
        </Field>
        <Field label="Liste">
          <Select defaultValue="souple">
            <option value="stricte">Stricte</option>
            <option value="souple">Souple</option>
          </Select>
        </Field>
        <Field label="Recherche" hideLabel>
          <SearchField placeholder="Chercher une commande" />
        </Field>
        <Field label={`Niveau de détail (${niveau})`}>
          <Range min={1} max={5} value={niveau} onChange={(e) => setNiveau(e.target.value)} />
        </Field>
        <Field label="Texte long" help="Plusieurs lignes, redimensionnable en hauteur.">
          <Textarea defaultValue={'Analyse les ports ouverts de cette machine\net dis-moi lesquels sont exposés.'} />
        </Field>
      </div>
      <Sous>Cases et bascules</Sous>
      <Grille
        colonnes={['repos', 'cochée', 'survol', 'focus', 'désactivé']}
        lignes={[
          {
            nom: 'case',
            cases: [
              <Checkbox key="r" label="J’ai lu la commande" checked={coche} onChange={setCoche} />,
              <Checkbox key="c" label="J’ai lu la commande" checked onChange={rien} />,
              <Checkbox key="s" label="J’ai lu la commande" checked={false} onChange={rien} data-force="survol" />,
              <Checkbox key="f" label="J’ai lu la commande" checked={false} onChange={rien} data-force="focus" />,
              <Checkbox key="d" label="J’ai lu la commande" checked={false} onChange={rien} disabled />,
            ],
          },
          {
            nom: 'bascule',
            cases: [
              <Switch key="r" label="Mode strict" checked={false} onChange={rien} />,
              <Switch key="c" label="Mode strict" checked={bascule} onChange={setBascule} />,
              <Switch key="s" label="Mode strict" checked={false} onChange={rien} data-force="survol" />,
              <Switch key="f" label="Mode strict" checked onChange={rien} data-force="focus" />,
              <Switch key="d" label="Mode strict" checked={false} onChange={rien} disabled />,
            ],
          },
        ]}
      />
      <div className="atelier-etroit">
        <Checkbox
          label="J’ai lu la commande et je confirme qu’elle peut modifier ma machine ou contacter le réseau."
          description="La confirmation renforcée d’une écriture : « Exécuter » reste éteint tant que la case est vide."
          checked={coche}
          onChange={setCoche}
        />
        <Switch label="Journal détaillé" description="Garde la sortie complète de chaque commande." checked={bascule} onChange={setBascule} />
      </div>
    </Partie>
  )
}

// ------------------------------------------------------------------ Onglets et segments

const ONGLETS = [
  { id: 'exemples', label: 'Exemples' },
  { id: 'historique', label: 'Historique' },
  { id: 'aide', label: 'Aide' },
]
const RESULTATS = [
  { value: 'tout', label: 'Tout', count: 128 },
  { value: 'reussies', label: 'Réussies', count: 117 },
  { value: 'refus', label: 'Refus', count: 9 },
  { value: 'echecs', label: 'Échecs', count: 2 },
]

const GRAVITES = [
  { value: 'toutes', label: 'Toutes' },
  { value: 'critique', label: 'Critique' },
  { value: 'elevee', label: 'Élevée' },
  { value: 'moyenne', label: 'Moyenne' },
  { value: 'faible', label: 'Faible' },
]

function Onglets() {
  const [onglet, setOnglet] = useState('exemples')
  const [filtre, setFiltre] = useState('tout')
  const [long, setLong] = useState('tout')
  const [gravite, setGravite] = useState('toutes')
  return (
    <Partie id="atelier-onglets" titre="Onglets et segments" chapeau="Flèches, Début et Fin dans les onglets, un seul arrêt de tabulation. L’onglet actif a son filet or dessous.">
      <Tabs id="atelier-onglets-demo" label="Panneau du terminal" value={onglet} onChange={setOnglet} tabs={ONGLETS} />
      {ONGLETS.map((t) => (
        <TabPanel key={t.id} tabs="atelier-onglets-demo" id={t.id} active={onglet === t.id}>
          <p className="atelier-emploi">Panneau « {t.label} ».</p>
        </TabPanel>
      ))}
      <Grille
        colonnes={['survol', 'focus']}
        lignes={[
          {
            nom: 'onglet',
            cases: [
              <Force key="s" etat="survol" selecteur=".onglet:nth-child(2)">
                <Tabs id="atelier-onglets-survol" label="Survol" value="exemples" onChange={rien} tabs={ONGLETS} />
              </Force>,
              <Force key="f" etat="focus" selecteur=".onglet:nth-child(2)">
                <Tabs id="atelier-onglets-focus" label="Focus" value="exemples" onChange={rien} tabs={ONGLETS} />
              </Force>,
            ],
          },
          {
            nom: 'segment',
            cases: [
              <Force key="s" etat="survol" selecteur=".segment:nth-child(3)">
                <Segmented label="Survol" value="tout" onChange={rien} options={RESULTATS} />
              </Force>,
              <Force key="f" etat="focus" selecteur=".segment:nth-child(3)">
                <Segmented label="Focus" value="tout" onChange={rien} options={RESULTATS} />
              </Force>,
            ],
          },
        ]}
      />
      <Sous>Segments</Sous>
      <Segmented label="Filtrer par résultat" value={filtre} onChange={setFiltre} options={RESULTATS} />
      <p className="atelier-emploi t-note">Plus de quatre choix dans moins de 28 rem : une liste native, un seul des deux rendus dans la page.</p>
      <div className="atelier-cadre-24" data-essai="segments-etroit">
        <Segmented label="Filtrer par type" value={long} onChange={setLong} collapse options={[...RESULTATS, { value: 'annulees', label: 'Annulées', count: 0 }]} />
      </div>
      <p className="atelier-emploi t-note">
        Cinq choix courts dans un cadre large : les segments restent. La mesure porte sur la place disponible, pas sur la largeur des segments.
      </p>
      <div className="atelier-cadre-large" data-essai="segments-large">
        <Segmented label="Filtrer par gravité" value={gravite} onChange={setGravite} collapse options={GRAVITES} />
      </div>
    </Partie>
  )
}

// ------------------------------------------------------------------ Registres, faits, relevé

interface Operation {
  id: string
  heure: string
  commande: string
  type: string
  kind: IssueKind
  mot: string
}
const OPERATIONS: Operation[] = [
  { id: '1', heure: '14:02:11', commande: 'Get-Date', type: 'Commande', kind: 'reussie', mot: 'code 0' },
  { id: '2', heure: '14:03:40', commande: 'Remove-Item C:\\Temp\\rapport.txt', type: 'Refus', ...issueDuJournal({ kind: 'refusal', outcome: 'refused' }) },
  { id: '3', heure: '14:05:02', commande: 'Get-NetFirewallProfile', type: 'Commande', kind: 'reussie', mot: 'code 0' },
  { id: '4', heure: '14:06:57', commande: 'Test-NetConnection 127.0.0.1 -Port 445', type: 'Audit', ...issueDeLaFin({ exitCode: 1, cancelled: false, timedOut: false }) },
]
const COLONNES: Colonne<Operation>[] = [
  { key: 'heure', label: 'Heure', render: (o) => <span className="t-donnee">{o.heure}</span> },
  { key: 'operation', label: 'Opération', render: (o) => <Ps code={o.commande} /> },
  { key: 'type', label: 'Type', priority: 2, render: (o) => o.type },
  { key: 'resultat', label: 'Résultat', render: (o) => <Issue kind={o.kind}>{o.mot}</Issue> },
]

function EtatSysteme() {
  return (
    <Register columns={4} label="État du système">
      <Cell label="Pare-feu">
        <p className="t-titre-3">Actif</p>
        <p className="t-donnee atelier-emploi">3 profils sur 3</p>
      </Cell>
      <Cell label="Politique">
        <p className="t-titre-3">Stricte</p>
        <p className="atelier-emploi">256 commandes autorisées</p>
      </Cell>
      <Cell label="Modèle">
        <p className="t-titre-3">Chargé</p>
        <p className="t-donnee atelier-emploi">prometheus:4b</p>
      </Cell>
      <Cell label="Dernier audit">
        <p className="t-titre-3">2 constats</p>
        <SeverityGauge severity="high" />
      </Cell>
    </Register>
  )
}

function Registres() {
  return (
    <Partie id="atelier-registres" titre="Bandes, registres, faits, relevés" chapeau="Ni boîte ni fond : un filet de tête, des filets entre cellules. Le registre et le relevé suivent la largeur de leur conteneur.">
      <Band head={<h3 className="t-titre-3">État du système</h3>} actions={<Button size="s">Actualiser</Button>}>
        <EtatSysteme />
      </Band>
      <div className="atelier-cadres">
        <div className="atelier-cadre-40">
          <p className="t-note atelier-emploi">Conteneur de 40 rem</p>
          <EtatSysteme />
        </div>
        <div className="atelier-cadre-24">
          <p className="t-note atelier-emploi">Conteneur de 24 rem</p>
          <EtatSysteme />
        </div>
      </div>
      <Sous>Faits</Sous>
      <div className="atelier-colonnes">
        <DataList>
          <Fact label="Dossier" literal>
            C:\Users\toi\Documents
          </Fact>
          <Fact label="PowerShell" literal>
            7.5.2
          </Fact>
          <Fact label="Mode">langage contraint</Fact>
        </DataList>
        <DataList layout="pile">
          <Fact label="Adresse" literal>
            127.0.0.1:4410
          </Fact>
          <Fact label="Durée" literal>
            1,2 s
          </Fact>
        </DataList>
      </div>
      <Sous>Relevé</Sous>
      <Table caption="Dernières opérations" showCaption columns={COLONNES} rows={OPERATIONS} rowKey={(o) => o.id} stack="28" selected={(o) => o.id === '3'} />
      <div className="atelier-cadres">
        <div className="atelier-cadre-40">
          <p className="t-note atelier-emploi">Conteneur de 40 rem : la colonne « Type » (priorité 2) se retire</p>
          <Table caption="Dernières opérations" columns={COLONNES} rows={OPERATIONS} rowKey={(o) => o.id} stack="28" />
        </div>
        <div className="atelier-cadre-24">
          <p className="t-note atelier-emploi">Conteneur de 24 rem : des blocs, chaque cellule avec sa rubrique</p>
          <Table caption="Dernières opérations" columns={COLONNES} rows={OPERATIONS} rowKey={(o) => o.id} stack="28" />
        </div>
      </div>
    </Partie>
  )
}

// ------------------------------------------------------------------ Niveaux, issues, gravité

const ISSUES: [IssueKind, string][] = [
  ['en-cours', 'En cours, 12 s'],
  ['a-toi', 'À confirmer'],
  ['reussie', 'code 0'],
  ['echec', 'échec, code 1'],
  ['refusee', 'Refusée'],
  ['neutre', 'Annulée'],
  ['neutre', 'Écartée par toi'],
]

/** Les deux refus du journal (UX C9) : la politique, puis toi. Même outcome, deux issues. */
const DEUX_REFUS = [
  { kind: 'refusal', titre: 'Commande refusée par la politique' },
  { kind: 'ai', titre: 'Proposition du modèle que tu as écartée' },
] as const

function Signaux() {
  return (
    <Partie id="atelier-signaux" titre="Niveaux, issues, gravité" chapeau="Le niveau d’une commande : icône et mot, colorés. L’issue d’une opération : une marque colorée et un mot en texte principal. Jamais dans le même élément.">
      <div className="atelier-colonnes">
        <div className="atelier-pile">
          <Label>Niveaux</Label>
          <Level level="read" />
          <Level level="sensitive" />
          <Level level="destructive" />
          <Level level="forbidden" />
        </div>
        <div className="atelier-pile">
          <Label>Issues</Label>
          {ISSUES.map(([k, mot]) => (
            <Issue key={mot} kind={k}>
              {mot}
            </Issue>
          ))}
        </div>
        <div className="atelier-pile">
          <Label>Gravité</Label>
          {(['info', 'low', 'medium', 'high', 'critical'] as const).map((s) => (
            <SeverityGauge key={s} severity={s} />
          ))}
        </div>
      </div>
      <Sous>Deux refus dans le journal</Sous>
      {/* En pile : le libellé long ne pousse pas la valeur hors de l’écran étroit (la colonne des libellés attend F4-11). */}
      <DataList layout="pile">
        {DEUX_REFUS.map((r) => {
          const issue = issueDuJournal({ kind: r.kind, outcome: 'refused' })
          return (
            <Fact key={r.kind} label={r.titre}>
              <Issue kind={issue.kind}>{issue.mot}</Issue>
            </Fact>
          )
        })}
      </DataList>
      <Sous>Proposition du modèle</Sous>
      <p className="atelier-ligne-etat">
        {Object.entries(ISSUE_DE_LA_PROPOSITION).map(([statut, issue]) => (
          <Issue key={statut} kind={issue.kind}>
            {issue.mot}
          </Issue>
        ))}
      </p>
      <Sous>Ligne d’état d’un bloc du terminal</Sous>
      <p className="atelier-ligne-etat">
        <Issue kind="reussie">code 0</Issue>
        <span className="t-donnee atelier-emploi">1,2 s</span>
        <Level level="read" />
      </p>
      <p className="atelier-ligne-etat">
        <Issue kind="refusee">Refusée</Issue>
        <Level level="destructive" />
      </p>
      <p className="atelier-ligne-etat">
        <Issue kind="echec">échec, code 1</Issue>
        <span className="t-donnee atelier-emploi">0,4 s</span>
        <Level level="read" />
      </p>
      <Sous>Ordinaux et rubriques</Sous>
      <p className="atelier-rangee">
        <Ordinal letter="α" name="module 1" />
        <span>Surface d’attaque</span>
        <Ordinal letter="β" name="module 2" />
        <span>Ports ouverts</span>
        <Label>Rubrique</Label>
      </p>
    </Partie>
  )
}

// ------------------------------------------------------------------ Messages et états

function Messages() {
  const [tour, setTour] = useState(0)
  const [occupe, setOccupe] = useState(true)
  return (
    <Partie id="atelier-messages" titre="Messages et états" chapeau="Filet de 2 px au ton, icône au ton, texte principal, aucun fond au repos. Une arrivée fraîche retombe en 400 ms.">
      <div className="atelier-pile atelier-mesure-texte">
        <Message title="Note">Le modèle répond en français. Les commandes restent en anglais.</Message>
        <Message tone="sur" title="Conforme">Le pare-feu est actif sur les trois profils.</Message>
        <Message tone="attention" title="Commande sensible" action={<Button size="s">Voir la liste blanche</Button>}>
          Elle écrit sur le disque. Tu devras cocher la case pour l’exécuter.
        </Message>
        <Message tone="eteint" title="Annulée">Tu as fermé la confirmation, rien n’a tourné.</Message>
        <Message
          key={tour}
          tone="danger"
          fresh={tour > 0}
          icon={<ShieldX aria-hidden="true" />}
          title="Refusée"
          action={
            <Button size="s" variant="nu" onClick={() => setTour((t) => t + 1)}>
              Rejouer l’arrivée
            </Button>
          }
        >
          <p>
            <span className="t-donnee">Remove-Item</span> n’est pas sur la liste blanche. <a href="#atelier-messages">Voir la liste blanche</a>
          </p>
        </Message>
        <ErrorBlock message="Ollama ne répond pas sur 127.0.0.1:11434." onRetry={rien} />
      </div>
      <Sous>Vide, chargement, squelette, occupé</Sous>
      <div className="atelier-colonnes">
        <Empty action={<a href="#atelier-messages">Lancer un premier audit</a>}>Aucun audit pour l’instant.</Empty>
        <Loading label="Analyse…" />
        <div className="atelier-pile">
          <Skeleton width="60%" />
          <Skeleton />
          <Skeleton width="80%" />
        </div>
        <div className="atelier-pile">
          <Button variant="feu" icon={<Play aria-hidden="true" />} busy={occupe} onClick={() => setOccupe((o) => !o)}>
            Exécuter
          </Button>
          <Button icon={<ScanSearch aria-hidden="true" />} busy={occupe}>
            Analyser
          </Button>
          <Button size="s" variant="nu" onClick={() => setOccupe((o) => !o)}>
            {occupe ? 'Arrêter l’attente' : 'Relancer l’attente'}
          </Button>
        </div>
      </div>
    </Partie>
  )
}

// ------------------------------------------------------------------ Code

const SCRIPT = `# Ports à l'écoute sur cette machine
$ports = Get-NetTCPConnection -State Listen
$ports | Where-Object { $_.LocalPort -lt 1024 } | Sort-Object LocalPort
[int]$total = $ports.Count
Write-Output "Ports : $total"`
const SORTIE = `Name    Enabled DefaultInboundAction DefaultOutboundAction LogAllowed LogBlocked LogFileName
----    ------- -------------------- --------------------- ---------- ---------- -----------
Domain     True                Block                 Allow      False      False %systemroot%\\system32\\LogFiles\\Firewall\\pfirewall.log
Private    True                Block                 Allow      False      False %systemroot%\\system32\\LogFiles\\Firewall\\pfirewall.log
Public     True                Block                 Allow      False      False %systemroot%\\system32\\LogFiles\\Firewall\\pfirewall.log`

function Code() {
  return (
    <Partie id="atelier-code" titre="Code" chapeau="Le code s’affiche sur le fond creux. Les classes de coloration sont celles que les tests lisent.">
      <p className="t-interface atelier-mesure-texte">
        Dans une phrase : lance <Ps code="Get-Date -Format o" /> pour lire l’heure, ou appuie sur <Kbd>Ctrl</Kbd> <Kbd>K</Kbd> pour la palette.
      </p>
      <Ps as="bloc" code={SCRIPT} />
      <Label>Commande à confirmer, jamais coupée</Label>
      <Ps as="commande" code="Get-ChildItem -Path C:\Users\toi\Documents\Rapports -Recurse -Filter *.json | Select-Object FullName, Length, LastWriteTime" />
      <Output label="Sortie de Get-NetFirewallProfile">{SORTIE}</Output>
      <div className="atelier-rangee">
        <CopyButton text="Get-NetFirewallProfile" />
        <CopyButton text="127.0.0.1" label="Copier l’adresse" />
      </div>
    </Partie>
  )
}

// ------------------------------------------------------------------ Calques

const DOSSIER = 'C:\\Users\\toi'
const CASE_SENSIBLE = 'J’ai lu la commande et je confirme qu’elle peut modifier ma machine ou contacter le réseau.'
const AIDE_CASE = '« Exécuter » reste éteint tant que la case est vide.'
const OBJET_SUPPRIME = 'Le rapport du 12 novembre quitte la liste des rapports. Ses constats restent dans le journal.'

function Calques() {
  const [ack, setAck] = useState(false)
  const [ackVrai, setAckVrai] = useState(false)
  const [ouvert, setOuvert] = useState<null | 'execution' | 'sensible' | 'suppression' | 'champ' | 'gauche' | 'droite' | 'bas'>(null)
  const fermer = (): void => setOuvert(null)
  return (
    <Partie
      id="atelier-calques"
      titre="Calques"
      chapeau="Les panneaux tels qu’ils s’ouvrent, posés dans la page. Les boutons du bas ouvrent les vrais calques : portail, page inerte, focus piégé. Aucun ne lance de commande."
    >
      <div className="atelier-scenes">
        <div className="atelier-scene">
          <PanneauCalque
            title="Exécuter cette commande ?"
            onClose={rien}
            lintel
            question
            size="l"
            footer={
              <>
                <Button variant="feu">Exécuter</Button>
                <Button>Annuler</Button>
              </>
            }
          >
            <Ps as="commande" code="Get-NetFirewallProfile | Select-Object Name, Enabled" />
            <p className="atelier-rangee">
              <Level level="read" />
              <span>Lecture seule : la commande ne modifie rien.</span>
            </p>
            <DataList>
              <Fact label="Dossier" literal>
                {DOSSIER}
              </Fact>
            </DataList>
          </PanneauCalque>
        </div>
        <div className="atelier-scene">
          <PanneauCalque
            title="Exécuter cette commande ?"
            onClose={rien}
            lintel
            question
            size="l"
            footer={
              <>
                <Button variant="feu" disabled={!ack}>
                  Exécuter
                </Button>
                <Button>Annuler</Button>
              </>
            }
          >
            <Ps as="commande" code="Set-NetFirewallProfile -Profile Public -Enabled True" />
            <p className="atelier-rangee">
              <Level level="sensitive" />
              <span>Elle écrit, contacte le réseau ou agit sur le système.</span>
            </p>
            <p className="atelier-emploi">Proposée par le modèle. Rien ne s’exécute sans ton accord.</p>
            <DataList>
              <Fact label="Dossier" literal>
                {DOSSIER}
              </Fact>
            </DataList>
            <Checkbox label={CASE_SENSIBLE} description={AIDE_CASE} checked={ack} onChange={setAck} />
          </PanneauCalque>
        </div>
        <div className="atelier-scene">
          <PanneauCalque
            title="Supprimer ce rapport ?"
            onClose={rien}
            question
            size="s"
            footer={
              <>
                <Button variant="danger">Supprimer</Button>
                <Button>Annuler</Button>
              </>
            }
          >
            <p>{OBJET_SUPPRIME}</p>
            <p className="atelier-emploi">Cette action ne se défait pas.</p>
          </PanneauCalque>
        </div>
        <div className="atelier-scene atelier-scene-notifications">
          <Notification toast={{ id: 1, tone: 'ok', title: 'Réglage enregistré' }} open pause onClose={rien} onParti={rien} />
          <Notification toast={{ id: 2, tone: 'info', title: 'Rapport exporté', body: 'rapport-2026-11-12.json' }} open pause onClose={rien} onParti={rien} />
          <Notification toast={{ id: 3, tone: 'erreur', title: 'Ollama ne répond pas', body: 'Elle reste jusqu’à ce que tu la fermes.' }} open pause onClose={rien} onParti={rien} />
        </div>
      </div>
      <Sous>Ouvrir les vrais calques</Sous>
      <div className="atelier-rangee">
        <Button onClick={() => setOuvert('execution')}>Confirmation ancrée en bas</Button>
        <Button
          onClick={() => {
            setAckVrai(false)
            setOuvert('sensible')
          }}
        >
          Confirmation sensible
        </Button>
        <Button onClick={() => setOuvert('suppression')}>Suppression centrée</Button>
        <Button onClick={() => setOuvert('champ')}>Dialogue avec un champ</Button>
        <Button onClick={() => setOuvert('gauche')}>Volet gauche</Button>
        <Button onClick={() => setOuvert('droite')}>Volet droit</Button>
        <Button onClick={() => setOuvert('bas')}>Volet bas</Button>
      </div>
      <ToastProvider>
        <Pousser />
        <Toasts />
      </ToastProvider>
      {/* Une lecture tapée par toi : le seul cas où « Exécuter » prend le focus (ARB U7). */}
      <ConfirmDialog
        open={ouvert === 'execution'}
        title="Exécuter cette commande ?"
        confirmLabel="Exécuter"
        confirmIcon={<Play aria-hidden="true" />}
        initialFocus="confirm"
        placement="bas"
        size="l"
        lintel
        onConfirm={fermer}
        onCancel={fermer}
      >
        <Ps as="commande" id="atelier-commande" code="Get-Date" />
        <p className="atelier-rangee">
          <Level level="read" />
          <span>Lecture seule : la commande ne modifie rien.</span>
        </p>
        <p className="atelier-emploi">Exemple de l’atelier : « Exécuter » ferme ce dialogue sans rien lancer.</p>
      </ConfirmDialog>
      {/* Proposée par le modèle, sensible : le focus va à la case, « Exécuter » reste éteint tant qu'elle est vide. */}
      <ConfirmDialog
        open={ouvert === 'sensible'}
        title="Exécuter cette commande ?"
        confirmLabel="Exécuter"
        confirmIcon={<Play aria-hidden="true" />}
        confirmDisabled={!ackVrai}
        placement="bas"
        size="l"
        lintel
        onConfirm={fermer}
        onCancel={fermer}
      >
        <Ps as="commande" code="Set-NetFirewallProfile -Profile Public -Enabled True" />
        <p className="atelier-rangee">
          <Level level="sensitive" />
          <span>Elle écrit, contacte le réseau ou agit sur le système.</span>
        </p>
        <p className="atelier-emploi">Proposée par le modèle. Exemple de l’atelier : rien ne s’exécute.</p>
        <Checkbox label={CASE_SENSIBLE} description={AIDE_CASE} checked={ackVrai} onChange={setAckVrai} />
      </ConfirmDialog>
      <ConfirmDialog
        open={ouvert === 'suppression'}
        title="Supprimer ce rapport ?"
        tone="danger"
        confirmLabel="Supprimer"
        confirmIcon={<Trash2 aria-hidden="true" />}
        size="s"
        onConfirm={fermer}
        onCancel={fermer}
      >
        <p>{OBJET_SUPPRIME}</p>
        <p className="atelier-emploi">Exemple de l’atelier : rien n’est supprimé.</p>
      </ConfirmDialog>
      <Modal open={ouvert === 'champ'} title="Déclarer une cible" onClose={fermer} footer={<Button onClick={fermer}>Fermer</Button>}>
        <Field label="Adresse" help="Sous 37,5 rem, ce dialogue s’ancre en haut : le clavier ne le couvre pas.">
          <Input mono defaultValue="127.0.0.1" />
        </Field>
      </Modal>
      {(['gauche', 'droite', 'bas'] as const).map((cote) => (
        <Volet key={cote} side={cote} title={`Volet ${cote}`} open={ouvert === cote} onClose={fermer}>
          <p>Toujours monté. Fermé, il est caché et inerte.</p>
        </Volet>
      ))}
    </Partie>
  )
}

function Pousser() {
  const push = useToast()
  return (
    <div className="atelier-rangee">
      <Button onClick={() => push('ok', 'Réglage enregistré')}>Notification de succès</Button>
      <Button onClick={() => push('info', 'Rapport exporté', 'rapport-2026-11-12.json')}>Notification d’information</Button>
      <Button onClick={() => push('erreur', 'Ollama ne répond pas', 'Elle reste jusqu’à ce que tu la fermes.')}>Notification d’erreur</Button>
    </div>
  )
}

// ------------------------------------------------------------------ Tailles au doigt

function Commandes({ id }: { id: string }) {
  return (
    <div className="atelier-pile">
      <div className="atelier-rangee">
        <Button variant="feu">Exécuter</Button>
        <Button>Annuler</Button>
        <IconButton label="Rechercher" icon={<Search />} />
      </div>
      <Field label="Commande">
        <Input mono defaultValue="Get-Date" />
      </Field>
      <Tabs id={id} label="Onglets" value="exemples" onChange={rien} tabs={ONGLETS} />
      <Switch label="Mode strict" checked onChange={rien} />
      <Table caption="Lignes" columns={COLONNES.slice(0, 2)} rows={OPERATIONS.slice(0, 2)} rowKey={(o) => o.id} />
    </div>
  )
}

function Tactile() {
  return (
    <Partie
      id="atelier-tactile"
      titre="Tailles au pointeur fin et au doigt"
      chapeau="À gauche, la densité du pointeur fin (contrôles de 28, 32 et 44 px). À droite, les jetons remappés comme sous 37,5 rem ou au doigt (44, 44 et 48 px, lignes de 44, saisie à 16 px)."
    >
      <div className="atelier-colonnes">
        <div>
          <Label>Pointeur fin</Label>
          <Commandes id="atelier-fin" />
        </div>
        <div className="atelier-tactile">
          <Label>Au doigt</Label>
          <Commandes id="atelier-doigt" />
        </div>
      </div>
    </Partie>
  )
}

// ------------------------------------------------------------------ Motifs

function Motifs() {
  const [dpr, setDpr] = useState(1)
  const [cssPx, setCssPx] = useState(2)
  useEffect(() => {
    setDpr(window.devicePixelRatio || 1)
    setCssPx(Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--cellule')) || 2)
  }, [])
  const nombre = (n: number): string => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 }).format(n)
  const ecran = Math.round(cssPx * dpr * 1000) / 1000
  return (
    <Partie
      id="atelier-motifs"
      titre="Motifs"
      chapeau={`Densité de cette fenêtre : ${nombre(dpr)}. La cellule y fait ${nombre(cssPx)} px CSS, soit ${nombre(ecran)} pixels d’écran${Number.isInteger(ecran) ? '' : ', pas un nombre entier'} (lib/pixels.ts).`}
    >
      <div className="atelier-motifs">
        <figure>
          <Flame className="atelier-motif-flamme" />
          <figcaption className="t-note atelier-emploi">Flamme, 18 cellules</figcaption>
        </figure>
        <figure>
          <Meander className="atelier-motif-frise" opacity={1} />
          <figcaption className="t-note atelier-emploi">Frise du linteau, 6 cellules de haut</figcaption>
        </figure>
        <figure>
          <MeanderGauge done={3} total={9} />
          <figcaption className="t-note atelier-emploi">Jauge d’un audit, une clé par vérification</figcaption>
        </figure>
        <figure>
          <MeanderGauge done={9} total={9} />
          <figcaption className="t-note atelier-emploi">Jauge pleine</figcaption>
        </figure>
        <figure className="atelier-motif-large">
          <Logo className="atelier-motif-logo" />
          <figcaption className="t-note atelier-emploi">Logo au palier de 330 px</figcaption>
        </figure>
      </div>
      <Sous>En-tête de page et liste repliée</Sous>
      <PageHead title="Journal" actions={<Button size="s">Exporter</Button>}>
        Chaque commande, chaque refus et chaque audit, dans l’ordre.
      </PageHead>
      <Repli shown={3} label="étapes" as="ol" className="atelier-liste-repli t-interface">
        {['Ta demande', 'Le modèle propose', 'La politique vérifie', 'Tu confirmes', 'PowerShell exécute', 'Le journal garde la trace'].map((t) => (
          <li key={t}>{t}</li>
        ))}
      </Repli>
    </Partie>
  )
}

function Ossature() {
  return (
    <Partie
      id="atelier-ossature"
      titre="Ossature des pages"
      chapeau="Une partie de la présentation (Section.tsx, vue.css, partie.css). À partir de 75 rem de fenêtre, l’ordinal et le mot passent en marge, sur deux colonnes de douze. En dessous, ils forment une ligne au-dessus du titre."
    >
      <div className="atelier-ossature">
        <Section
          id="atelier-exemple-partie"
          letter="β"
          name="section 2"
          word="Validation"
          title="Rien ne part sans ton accord"
          lead="Exemple écrit pour l’atelier : le chapeau d’une partie, sous son titre."
        >
          <p className="t-interface">Contenu de la partie.</p>
        </Section>
      </div>
    </Partie>
  )
}

export default function Primitives() {
  return (
    <>
      <PointsCD />
      <Boutons />
      <Champs />
      <Onglets />
      <Registres />
      <Signaux />
      <Messages />
      <Code />
      <Calques />
      <Tactile />
      <Motifs />
      <Ossature />
    </>
  )
}
