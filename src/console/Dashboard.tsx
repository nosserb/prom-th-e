/**
 * Tableau de bord (P2) : l'état réel de la machine, ce qui demande une action, l'activité et les dernières opérations
 * (ARB 3.2, U8, UX 4.1, RESP 5.3 et 5.4). Tout vient du serveur, relu toutes les 5 s : aucune valeur n'est inventée, un état
 * vide le dit en mots. Aucune animation au montage, aucune boucle au repos.
 *
 * 1. En-tête : `h1`, une phrase, l'heure du dernier relevé.
 * 2. Bande d'état : quatre cellules (rubrique, mot d'état, une valeur), chacune un groupe nommé par son système. Carré d'issue
 *    seulement en cas d'anomalie : carré d'échec pour une panne, demi-carré « à toi » pour une console ouverte au réseau. Les faits de chaque système sont dans un `details` sous la bande.
 * 3. « À traiter » (2/3) : une console ouverte au réseau en tête, constats ouverts, puis systèmes en panne, puis refus, chacun sur une ligne avec son lien. Vide, la
 *    page le dit et donne les trois points de départ (U8). Dessous, les cinq gravités et leur nombre, zéros compris (la légende
 *    de la barre, seule : la barre pleine largeur passait seule le plafond de pixels chauds, critère 2), puis la couverture des
 *    audits. « Activité sur 14 jours » (1/3) : trois nombres et la vitesse du modèle.
 * 4. Graphique des 14 jours, pleine largeur.
 * 5. Dernières opérations : 8 lignes, et le lien vers le journal.
 */
import { ArrowRight } from 'lucide-react'
import { memo, useId, type ReactNode } from 'react'
import type { DayStat, JournalEntry, JournalKind, PlatformStatus } from '@shared/types.ts'
import { ButtonLink } from '@/components/Button.tsx'
import { ActivityChart, SeverityLegend, Sparkline } from '@/components/charts.tsx'
import { Ps } from '@/components/Code.tsx'
import { Empty, ErrorBlock, Skeleton } from '@/components/Message.tsx'
import { Band, Cell, DataList, Fact, Register } from '@/components/Register.tsx'
import { Issue, MarqueIssue, SeverityGauge } from '@/components/Status.tsx'
import { Table, type Colonne } from '@/components/Table.tsx'
import { PageHead } from '@/components/Text.tsx'
import { ago, bytes, fr, num, plural } from '@/lib/format.ts'
import { detailDuJournal, frCadre, titreDuJournal } from '@/lib/litteraux.ts'
import { ECOUTE_EXPOSEE, ECOUTE_LOCALE, ECOUTE_TELEPHONE, enLocal, sansSchema } from '@/lib/reseau.ts'
import { href } from '@/lib/router.ts'
import { EXPOSEE, issueDuJournal, type IssueKind } from '@/lib/tons.ts'
import { useStatus } from '@/services/stores.tsx'
import '@/styles/console/tableau-de-bord.css'

const PHRASE = fr('Tout ce qui s’affiche ici est mesuré sur cette machine : rien n’est simulé.')
const NOMS = ['Cerveau', 'Moteur d’exécution', 'Politique', 'Connexions'] as const

// ------------------------------------------------------------------ Bande d'état

interface Systeme {
  nom: (typeof NOMS)[number]
  etat: string
  /** La marque devant le mot d'état, seulement en cas d'anomalie. */
  marque?: IssueKind | undefined
  /** La valeur unique de la cellule. Un littéral (nom de modèle, version, adresse) est en mono, une phrase non (critère 19). */
  valeur?: { texte: string; litteral: boolean }
}

function systemes(s: PlatformStatus): Systeme[] {
  const modele = s.models.installed.find((m) => m.name === s.models.selected)
  const version = s.engine.version?.split('.').slice(0, 2).join('.')
  return [
    {
      nom: 'Cerveau',
      etat: !s.ollama.available ? 'Ollama injoignable' : s.models.installed.length === 0 ? 'Aucun modèle installé' : modele ? 'Prêt' : 'Aucun modèle choisi',
      marque: !s.ollama.available || !modele ? 'echec' : undefined,
      ...(modele ? { valeur: { texte: modele.name, litteral: true } } : !s.ollama.available ? { valeur: { texte: s.ollama.baseUrl, litteral: true } } : {}),
    },
    {
      nom: 'Moteur d’exécution',
      etat: !s.engine.available ? 'PowerShell indisponible' : s.engine.running > 0 ? plural(s.engine.running, 'commande en cours', 'commandes en cours') : 'Prêt',
      marque: !s.engine.available ? 'echec' : undefined,
      ...(s.engine.available && version ? { valeur: { texte: `PowerShell ${version}`, litteral: true } } : {}),
    },
    {
      nom: 'Politique',
      // Le mode que la console applique toujours : « stricte », par opposition au mode « souple » de la TUI (shared/types.ts,
      // PolicyMode). Le serveur ne le transmet pas, parce qu'il ne change pas : il est écrit ici (arbitrage du CD sur P2).
      etat: 'Stricte',
      valeur: { texte: `${num(s.policy.read + s.policy.sensitive)} commandes autorisées`, litteral: false },
    },
    // L'accès depuis le téléphone ouvert (Réglages, Téléphone) : un état voulu, sans marque. L'adresse est celle que le téléphone
    // ouvre, suivie du nombre d'appareils appairés.
    enLocal(s.server.listen) && s.server.phone.active
      ? {
          nom: 'Connexions',
          etat: ECOUTE_TELEPHONE,
          valeur: { texte: `${sansSchema(s.server.phone.urls[0] ?? s.server.listen)} · ${plural(s.server.phone.devices, 'appareil', 'appareils')}`, litteral: false },
        }
      : {
          nom: 'Connexions',
          etat: enLocal(s.server.listen) ? ECOUTE_LOCALE : 'Ouvertes au réseau',
          // Le serveur marche, il est joignable : ce n'est pas un échec, c'est à toi d'agir (arbitrage du CD sur P2 et P9, §3).
          marque: enLocal(s.server.listen) ? undefined : 'a-toi',
          valeur: { texte: s.server.listen, litteral: true },
        },
  ]
}

/**
 * Une cellule de la bande. Le groupe porte le nom du système (contrat de F0, console.test.tsx) : la rubrique visible est cachée
 * au lecteur d'écran, qui lit déjà ce nom à l'entrée du groupe.
 */
function CelluleSysteme({ systeme }: { systeme: Systeme }) {
  return (
    <Cell label={<span aria-hidden="true">{systeme.nom}</span>} className="tdb-systeme">
      <div role="group" aria-label={systeme.nom} className="tdb-systeme-corps">
        <p className="tdb-systeme-etat t-titre-3">
          {systeme.marque ? <MarqueIssue kind={systeme.marque} /> : null}
          <span>{systeme.etat}</span>
        </p>
        {systeme.valeur ? (
          <p className="tdb-systeme-valeur" data-litteral={systeme.valeur.litteral ? '' : undefined} title={systeme.valeur.texte}>
            {systeme.valeur.texte}
          </p>
        ) : null}
      </div>
    </Cell>
  )
}

/**
 * Les faits de chaque système, ceux d'avant la refonte, tous. Repliés sous la bande (ARB 3.2). En pile à toutes les largeurs,
 * le libellé au-dessus de la valeur : une cellule de 254 px coupait les libellés en deux (arbitrage du CD sur P2, §6).
 */
function Faits({ s, latence }: { s: PlatformStatus; latence: number | null }) {
  const modele = s.models.installed.find((m) => m.name === s.models.selected)
  const charge = s.models.loaded.find((m) => m.name === s.models.selected)
  const local = enLocal(s.server.listen)
  return (
    <details className="tdb-faits">
      <summary>Détail des systèmes</summary>
      <Register columns={4}>
        <Cell>
          <h3 className="t-interface tdb-faits-rubrique">Cerveau</h3>
          <DataList layout="pile">
            {s.ollama.available ? (
              <>
                <Fact label="Ollama" literal>
                  {s.ollama.version} · {s.ollama.latencyMs} ms
                </Fact>
                {modele ? (
                  <Fact label="Modèle" literal>
                    {[modele.parameterSize, modele.quantization, modele.family].filter(Boolean).join(' · ')}
                  </Fact>
                ) : null}
                <Fact label="En mémoire">{charge ? `${bytes(charge.sizeVram)} sur le GPU` : 'non chargé'}</Fact>
                <Fact label="Installés">{plural(s.models.installed.length, 'modèle', 'modèles')}</Fact>
              </>
            ) : (
              <Fact label="Diagnostic">{s.ollama.error ?? 'pas de réponse'}</Fact>
            )}
          </DataList>
        </Cell>
        <Cell>
          <h3 className="t-interface tdb-faits-rubrique">Moteur d’exécution</h3>
          <DataList layout="pile">
            {s.engine.available ? (
              <>
                <Fact label="PowerShell" literal>
                  {s.engine.version}
                </Fact>
                <Fact label="Isolation">{s.engine.constrained ? 'langage contraint' : 'langage complet'}</Fact>
                <Fact label="Délai par commande" literal>
                  {s.engine.timeoutSec} s
                </Fact>
                <Fact label="Page de codes" literal>
                  {s.engine.codePage}
                </Fact>
              </>
            ) : (
              <Fact label="Diagnostic">{s.engine.error ?? 'pas de réponse'}</Fact>
            )}
          </DataList>
        </Cell>
        <Cell>
          <h3 className="t-interface tdb-faits-rubrique">Politique</h3>
          {/* Le mot d'état de la bande, expliqué (UX, C-libelles-P2 §12). Vrai pour la console : le moteur juge la commande sans
              regarder qui l'a tapée, et un refus ne donne aucun ticket. */}
          <p className="phrase-note">{fr('Stricte : une commande hors de la liste blanche est refusée, même tapée par toi.')}</p>
          <DataList layout="pile">
            <Fact label="De lecture">{num(s.policy.read)}</Fact>
            <Fact label="Sensibles">{num(s.policy.sensitive)}</Fact>
            <Fact label="Destructrices">{num(s.policy.destructive)}</Fact>
            <Fact label="Interdites">{num(s.policy.forbidden)}</Fact>
            <Fact label="Périmètre réseau">{s.policy.targets === 0 ? 'aucune cible' : plural(s.policy.targets, 'cible', 'cibles')}</Fact>
          </DataList>
        </Cell>
        <Cell>
          <h3 className="t-interface tdb-faits-rubrique">Connexions</h3>
          <DataList layout="pile">
            <Fact label="Interface ↔ serveur" literal={latence !== null}>
              {latence === null ? 'mesure en cours' : `${latence}\u00a0ms`}
            </Fact>
            <Fact label="Serveur ↔ Ollama" literal={s.ollama.available}>
              {s.ollama.available ? `${s.ollama.latencyMs}\u00a0ms` : 'coupée'}
            </Fact>
            <Fact label="Serveur ↔ PowerShell">{s.engine.available ? 'opérationnelle' : 'coupée'}</Fact>
            {/* La recherche web : SearXNG, sur cette machine. Désactivée dans les réglages, le serveur ne l'interroge pas. */}
            <Fact label="Serveur ↔ SearXNG" literal={s.search.enabled && s.search.available}>
              {!s.search.enabled ? 'recherche désactivée' : s.search.available ? `${s.search.latencyMs ?? '?'} ms` : 'coupée'}
            </Fact>
            <Fact label="TUI prmt">
              {!s.tui.linked ? (
                <>
                  non reliée (<span className="t-donnee">npm run lier</span>)
                </>
              ) : s.tui.lastAt ? (
                `dernière action ${ago(s.tui.lastAt)}`
              ) : (
                'reliée, aucune action enregistrée'
              )}
            </Fact>
            <Fact label="Depuis le réseau">{!local ? 'accessible' : s.server.phone.active ? 'appareils appairés seulement, en HTTPS' : 'inaccessible'}</Fact>
          </DataList>
        </Cell>
      </Register>
      <p className="phrase-note tdb-faits-note">
        Le modèle, l’isolation, le délai par commande et la recherche web se changent dans les <a href={href({ page: 'settings' })}>réglages</a>.
      </p>
    </details>
  )
}

// ------------------------------------------------------------------ À traiter

interface Ligne {
  cle: string
  marque: ReactNode
  objet: ReactNode
  detail?: ReactNode
  /** `nom` : nom lu du lien, quand le texte vu ne dit pas où il mène. Il commence par ce texte (WCAG 2.5.3). */
  action?: { libelle: string; href: string; nom?: string }
}

const RAPPORTS = { libelle: 'Rapports', href: href({ page: 'reports' }) }
const REGLAGES = { libelle: 'Réglages', href: href({ page: 'settings' }) }
const JOURNAL = { libelle: 'Journal', href: href({ page: 'journal' }) }

/** Le serveur garde au plus 5 refus notables sur 7 jours (server/status.ts) : à 5, il y en a peut-être plus. */
const REFUS_GARDES = 5

/**
 * Ce qui appelle une action, dans l'ordre de l'UX (4.1) : constats ouverts, systèmes en panne, puis la garde et les refus de la
 * politique, regroupés sur une ligne. Le regroupement se fait à l'affichage : les alertes du serveur ne changent pas.
 */
function aTraiter(s: PlatformStatus): Ligne[] {
  const lignes: Ligne[] = []
  const modele = s.models.installed.find((m) => m.name === s.models.selected)

  // La console elle-même, en tête : ouverte au réseau, alors qu'elle est livrée sur 127.0.0.1 (server/config.ts). Le cas n'arrive
  // que si le serveur a été changé. Aucune action ne prétend refermer l'accès, aucun réglage ne le fait : le lien mène à la
  // partie Serveur des Réglages, qui montre l'écoute (CD, P2 et P9, §3). Mots de l'UX (C-libelles-P2 §13), le mot de la marque
  // pris dans tons.ts.
  if (!enLocal(s.server.listen)) {
    lignes.push({
      cle: 'exposee',
      marque: <Issue {...EXPOSEE} />,
      objet: ECOUTE_EXPOSEE,
      // Espace insécable avant l'adresse : « 127.0.0.1. » ne finit jamais seul une ligne (recette de clôture du QA).
      detail: fr(`Écoute : ${s.server.listen}. Telle qu’elle est livrée, la console n’écoute que sur 127.0.0.1.`),
      action: { libelle: 'Voir le serveur', nom: 'Voir le serveur dans les réglages', href: href({ page: 'settings', partie: 'serveur' }) },
    })
  }


  for (const a of s.alerts) {
    if (a.source === 'audit') lignes.push({ cle: a.id, marque: <SeverityGauge severity={a.severity} />, objet: frCadre(a.title), detail: a.detail, action: RAPPORTS })
  }
  for (const g of ['medium', 'low'] as const) {
    const n = s.stats.findings[g]
    if (n > 0) lignes.push({ cle: `constats-${g}`, marque: <SeverityGauge severity={g} />, objet: plural(n, 'constat ouvert', 'constats ouverts'), action: RAPPORTS })
  }

  // Le carré et son mot, comme sur les autres lignes et dans les dernières opérations (B-arbitrage §2.1, recette de P2).
  const panne = <Issue kind="echec" />
  if (!s.ollama.available) lignes.push({ cle: 'ollama', marque: panne, objet: 'Ollama injoignable', detail: s.ollama.error ?? undefined, action: REGLAGES })
  else if (s.models.installed.length === 0) lignes.push({ cle: 'modele', marque: panne, objet: 'Aucun modèle installé', action: REGLAGES })
  else if (!modele) lignes.push({ cle: 'modele', marque: panne, objet: 'Aucun modèle choisi', action: REGLAGES })
  for (const a of s.alerts) {
    if (a.source === 'system') lignes.push({ cle: a.id, marque: panne, objet: a.title, detail: a.detail })
  }
  for (const m of s.audits) {
    if (m.last?.status === 'error') lignes.push({ cle: `audit-${m.module}`, marque: panne, objet: fr(`${m.title} : dernier passage en échec`), action: { libelle: 'Ouvrir le module', nom: `Ouvrir le module ${m.title}`, href: href({ page: 'audit', module: m.module }) } })
  }

  for (const a of s.alerts) {
    if (a.source === 'guard') lignes.push({ cle: a.id, marque: <Issue kind="refusee" />, objet: fr(a.title), detail: frCadre(a.detail), action: JOURNAL })
  }
  const refus = s.alerts.filter((a) => a.source === 'policy').length
  if (refus > 0) {
    const objet = refus >= REFUS_GARDES ? `Au moins ${num(REFUS_GARDES)} commandes refusées par la politique sur 7 jours` : `${plural(refus, 'commande refusée', 'commandes refusées')} par la politique sur 7 jours`
    lignes.push({ cle: 'refus', marque: <Issue kind="refusee" />, objet, action: JOURNAL })
  }
  return lignes
}

function Couverture({ s }: { s: PlatformStatus }) {
  const lances = s.audits.filter((a) => a.last)
  const dernier = lances.map((a) => a.last?.startedAt ?? '').sort().at(-1)
  const total = s.audits.length
  // « Aucun des 8 modules d’audit n’a été lancé » : « lancé sur 8 », sans nombre devant, se lisait comme une cible (UX, C-libelles-P2 §2).
  const aucun = total === 1 ? 'Le module d’audit n’a pas été lancé' : `Aucun des ${num(total)} modules d’audit n’a été lancé`
  const compte = lances.length === 0 ? aucun : `${plural(lances.length, 'module d’audit lancé', 'modules d’audit lancés')} sur ${num(total)}`
  return (
    <p className="phrase-note tdb-couverture">
      {compte}
      {dernier ? `, le dernier ${ago(dernier)}` : ''}. <a href={href({ page: 'audits' })}>Ouvrir les audits</a>
    </p>
  )
}

const DEPARTS = [
  { libelle: 'Ouvrir le terminal', href: href({ page: 'terminal' }) },
  { libelle: 'Poser une question', href: href({ page: 'brain' }) },
  { libelle: 'Auditer cette machine', href: href({ page: 'audits' }) },
] as const

function ATraiter({ s }: { s: PlatformStatus }) {
  const titre = useId()
  const lignes = aTraiter(s)
  return (
    <Band
      className="tdb-a-traiter"
      labelledBy={titre}
      head={
        <h2 id={titre} className="tdb-a-traiter-titre t-titre-3">
          À traiter <span className="t-chiffre">{num(lignes.length)}</span>
        </h2>
      }
    >
      {lignes.length > 0 ? (
        <ul className="tdb-lignes">
          {lignes.map((l) => (
            <li key={l.cle} className="tdb-ligne">
              <span className="tdb-ligne-marque">{l.marque}</span>
              <span className="tdb-ligne-objet">
                <span className="tdb-ligne-titre">{l.objet}</span>
                {l.detail ? <span className="tdb-ligne-detail">{l.detail}</span> : null}
              </span>
              {l.action ? (
                <ButtonLink variant="nu" size="s" href={l.action.href} aria-label={l.action.nom} iconEnd={<ArrowRight aria-hidden="true" />} className="tdb-ligne-action">
                  {l.action.libelle}
                </ButtonLink>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <div className="tdb-rien">
          <p className="tdb-rien-phrase">Rien à traiter</p>
          <ul className="tdb-departs">
            {DEPARTS.map((d) => (
              <li key={d.libelle}>
                <ButtonLink variant="nu" size="s" href={d.href} iconEnd={<ArrowRight aria-hidden="true" />}>
                  {d.libelle}
                </ButtonLink>
              </li>
            ))}
          </ul>
        </div>
      )}
      <SeverityLegend counts={s.stats.findings} title="Constats ouverts" />
      <Couverture s={s} />
    </Band>
  )
}

// ------------------------------------------------------------------ Activité

function Activite({ s }: { s: PlatformStatus }) {
  const titre = useId()
  const ran = s.stats.executed + s.stats.failed
  const vitesse = s.stats.speeds.at(-1)
  return (
    <Band className="tdb-activite" labelledBy={titre} head={<h2 id={titre} className="t-titre-3">Activité sur 14 jours</h2>}>
      <DataList className="tdb-chiffres">
        <Fact label="Exécutées">
          <span className="t-chiffre-s">{num(ran)}</span>
        </Fact>
        <Fact label="Dont en échec">
          <span className="t-chiffre-s">{num(s.stats.failed)}</span>
        </Fact>
        <Fact label="Refusées par la politique">
          <span className="t-chiffre-s">{num(s.stats.refused)}</span>
        </Fact>
      </DataList>
      <div className="tdb-vitesse">
        <h3 className="t-interface tdb-vitesse-titre">Vitesse du modèle</h3>
        {vitesse === undefined ? (
          <Empty>
            <span className="tdb-vide-tete">Pas encore de réponse</span>. La vitesse s’affiche dès la première réponse du modèle.
          </Empty>
        ) : (
          <>
            <p className="tdb-vitesse-valeur">
              <span className="t-chiffre-s">{num(vitesse)}</span> tokens par seconde, dernière réponse
            </p>
            {s.stats.speeds.length >= 3 ? <Sparkline values={s.stats.speeds} unit="tokens/s" /> : null}
            <p className="phrase-note">{plural(s.stats.aiReplies, 'réponse enregistrée', 'réponses enregistrées')} au journal.</p>
          </>
        )}
      </div>
    </Band>
  )
}

/** Le graphique ne change que si les jours changent : le relevé de la latence, toutes les 5 s, ne le redessine pas. */
const Graphique = memo(function Graphique({ days, vide }: { days: readonly DayStat[]; vide: boolean }) {
  const titre = useId()
  return (
    <Band className="tdb-graphique" labelledBy={titre} head={<h2 id={titre} className="t-titre-3">Commandes par jour</h2>}>
      {vide ? (
        <Empty>
          <span className="tdb-vide-tete">Aucune commande pour l’instant</span>. Le graphique se remplira avec tes commandes et celles que le modèle propose.
        </Empty>
      ) : (
        <ActivityChart days={days} />
      )}
    </Band>
  )
})

// ------------------------------------------------------------------ Dernières opérations

const TYPE: Record<JournalKind, string> = { command: 'Commande', refusal: 'Refus', audit: 'Audit', ai: 'Cerveau', search: 'Recherche', scope: 'Périmètre', settings: 'Réglages', security: 'Garde', system: 'Système' }

/** Titre de l'opération (une commande en mono, colorée comme au journal), la marque TUI, le type sous 44 rem, puis le détail. */
function Operation({ entree }: { entree: JournalEntry }) {
  const commande = typeof entree.data?.command === 'string' ? entree.data.command : null
  const detail = entree.kind === 'security' ? undefined : detailDuJournal(entree)?.split('\n')[0]
  const refus = issueDuJournal(entree)?.kind === 'refusee'
  return (
    <span className="tdb-operation">
      <span className="tdb-operation-titre">
        {commande === entree.title ? <Ps code={entree.title} /> : titreDuJournal(entree)}
        {entree.data?.origin === 'tui' ? <span className="tdb-operation-tui">TUI</span> : null}
        {entree.data?.via === 'telephone' ? <span className="tdb-operation-tui">Téléphone</span> : null}
      </span>
      <span className="tdb-operation-type">{TYPE[entree.kind]}</span>
      {detail ? (
        <span className="tdb-operation-detail" data-raison={refus ? '' : undefined}>
          {detail}
        </span>
      ) : null}
    </span>
  )
}

const COLONNES: readonly Colonne<JournalEntry>[] = [
  { key: 'quand', label: 'Quand', render: (e) => <time dateTime={e.at}>{ago(e.at)}</time> },
  { key: 'type', label: 'Type', priority: 2, render: (e) => TYPE[e.kind] },
  { key: 'operation', label: 'Opération', render: (e) => <Operation entree={e} /> },
  {
    key: 'resultat',
    label: 'Résultat',
    render: (e) => {
      const issue = issueDuJournal(e)
      return issue ? <Issue {...issue} /> : null
    },
  },
]

const Operations = memo(function Operations({ recent }: { recent: readonly JournalEntry[] }) {
  const titre = useId()
  return (
    <Band
      className="tdb-operations"
      labelledBy={titre}
      head={
        <h2 id={titre} className="t-titre-3">
          Dernières opérations
        </h2>
      }
      actions={
        <ButtonLink variant="nu" size="s" href={href({ page: 'journal' })} iconEnd={<ArrowRight aria-hidden="true" />}>
          Journal complet
        </ButtonLink>
      }
    >
      {recent.length === 0 ? <Empty>Le journal se remplit dès la première action.</Empty> : <Table caption="Dernières opérations" columns={COLONNES} rows={recent} rowKey={(e) => e.id} stack="28" />}
    </Band>
  )
})

// ------------------------------------------------------------------ Page

export default function Dashboard() {
  const { status: s, error, latencyMs, updatedAt, refresh } = useStatus()
  const etat = useId()

  if (!s) {
    return (
      <div className="vue">
        <div className="vue-contenu tdb-page">
          <PageHead title="Tableau de bord">{PHRASE}</PageHead>
          {error ? <ErrorBlock message={error} onRetry={refresh} /> : null}
          <section className="tdb-etat" aria-labelledby={etat} aria-busy="true">
            <h2 id={etat} className="t-titre-3 sr">
              État des systèmes
            </h2>
            <Register columns={4}>
              {NOMS.map((nom) => (
                <Cell key={nom} label={nom} className="tdb-systeme">
                  <div className="tdb-systeme-corps">
                    <p className="tdb-systeme-etat t-titre-3">
                      <Skeleton signs={8} />
                    </p>
                    <p className="tdb-systeme-valeur" data-litteral="">
                      <Skeleton signs={16} />
                    </p>
                  </div>
                </Cell>
              ))}
            </Register>
          </section>
        </div>
      </div>
    )
  }

  return (
    <div className="vue">
      <div className="vue-contenu tdb-page">
        <PageHead title="Tableau de bord" actions={updatedAt ? <p className="phrase-note">Actualisé {ago(new Date(updatedAt).toISOString())}</p> : null}>
          {PHRASE}
        </PageHead>

        <section className="tdb-etat" aria-labelledby={etat}>
          <h2 id={etat} className="t-titre-3 sr">
            État des systèmes
          </h2>
          <Register columns={4}>
            {systemes(s).map((systeme) => (
              <CelluleSysteme key={systeme.nom} systeme={systeme} />
            ))}
          </Register>
          <Faits s={s} latence={latencyMs} />
        </section>

        <div className="tdb-milieu">
          <ATraiter s={s} />
          <Activite s={s} />
        </div>

        <Graphique days={s.stats.days} vide={s.stats.executed + s.stats.failed + s.stats.refused === 0} />

        <Operations recent={s.recent} />
      </div>
    </div>
  )
}
