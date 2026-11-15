/**
 * Tableau de bord (P2) : ce que console.test.tsx ne garde pas. Les textes relus par l'UX (C-libelles-P2), la légende des
 * constats avec ses zéros (C-arbitrage-P2 §1), « Stricte » et sa phrase, les marques de chaque ligne de « À traiter » (le carré
 * d'échec et son mot, le demi-carré « à toi » d'une console ouverte au réseau, C-arbitrage-P2-P9 §3), les rubriques du détail
 * en casse de phrase (C-arbitrage-P2-P9 §2) et un état avec des données : ordre, compte, graphique et sa table.
 */
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { PlatformStatus } from '@shared/types.ts'
import App from '@/App.tsx'
import { EXPOSEE } from '@/lib/tons.ts'
import { STATUS, fakeApi } from './fakeApi.ts'

const open = (hash: string): void => {
  window.location.hash = hash
  render(<App />)
}

const LIGNE_DU_MODULE = 'TLS / SSL : dernier passage en échec'

const AVEC_DONNEES: PlatformStatus = {
  ...STATUS,
  stats: {
    ...STATUS.stats,
    days: STATUS.stats.days.map((d, i) => ({ ...d, executed: i, failed: i % 3 === 0 ? 1 : 0, refused: i % 4 })),
    executed: 91,
    failed: 5,
    refused: 21,
    audits: 3,
    aiReplies: 4,
    speeds: [38.2, 41, 40.5, 44.1],
    findings: { critical: 1, high: 2, medium: 3, low: 1, info: 4 },
  },
  alerts: [
    { id: 'f1', at: '2026-11-12T10:00:00.000Z', severity: 'critical', title: 'Pare-feu désactivé', detail: 'Cette machine · Profil public', source: 'audit' },
    { id: 'f2', at: '2026-11-12T10:00:00.000Z', severity: 'high', title: 'SMBv1 activé', detail: 'Cette machine · Protocole ancien', source: 'audit' },
    { id: 'g', at: '2026-11-12T10:00:00.000Z', severity: 'medium', title: '2 requêtes refusées par la garde de l’API', detail: 'Dernier motif : origine refusée.', source: 'guard' },
    // Le titre du serveur (server/status.ts) : la page regroupe ces refus sur une ligne, avec ses propres mots.
    ...[1, 2, 3, 4, 5].map((n) => ({ id: `r${n}`, at: '2026-11-12T10:00:00.000Z', severity: 'low' as const, title: 'Commande refusée par la politique', detail: 'Remove-Item', source: 'policy' as const })),
  ],
  audits: [
    { module: 'tls', title: 'TLS / SSL', last: { id: 'x', module: 'tls', target: '127.0.0.1', startedAt: '2026-11-12T09:00:00.000Z', durationMs: 1200, status: 'error', counts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 } } },
    { module: 'config', title: 'Configuration de la machine', last: null },
  ],
}

describe('tableau de bord : textes et marques', () => {
  it('vide : la légende garde ses cinq zéros, la couverture, les connexions et la politique se disent en mots', async () => {
    fakeApi()
    open('#console')
    await screen.findByRole('group', { name: 'Cerveau' })
    expect(screen.getByText('Rien à traiter')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Constats ouverts' })).getAllByText('0')).toHaveLength(5)
    // Un seul module dans STATUS : la forme au singulier (UX §2).
    expect(screen.getByText('Le module d’audit n’a pas été lancé', { exact: false })).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Connexions' })).getByText('Cette machine seulement')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Politique' })).getByText('Stricte')).toBeInTheDocument()
    expect(screen.getByText(/^Stricte.: une commande hors de la liste blanche est refusée, même tapée par toi\.$/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Vitesse du modèle', level: 3 })).toBeInTheDocument()
  })

  it('une panne : le carré d’échec dans la bande, le carré et son mot dans « À traiter »', async () => {
    fakeApi({ 'GET /api/status': { ...STATUS, ollama: { ...STATUS.ollama, available: false, version: null, latencyMs: null, error: 'Ollama ne répond pas sur http://127.0.0.1:11434.' } } })
    open('#console')
    const cerveau = await screen.findByRole('group', { name: 'Cerveau' })
    expect(within(cerveau).getByText('Ollama injoignable')).toBeInTheDocument()
    expect(cerveau.querySelector('[data-issue="echec"]')).not.toBeNull()
    const ligne = screen.getAllByText('Ollama injoignable').map((e) => e.closest('li')).find((li) => li !== null) as HTMLElement
    expect(within(ligne).getByText('Échec')).toBeInTheDocument()
  })

  it('détail des systèmes : rubriques en casse de phrase, les capitales restent à la bande', async () => {
    fakeApi()
    open('#console')
    await screen.findByRole('group', { name: 'Cerveau' })
    const detail = screen.getByText('Détail des systèmes').closest('details') as HTMLElement
    expect(within(detail).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Cerveau', 'Moteur d’exécution', 'Politique', 'Connexions'])
    expect(detail.querySelector('.rubrique')).toBeNull()
    expect(document.querySelectorAll('.tdb-etat .registre-grille .rubrique')).toHaveLength(4)
  })

  it('console ouverte au réseau : demi-carré « à toi » et son mot, ligne en tête de « À traiter », lien vers le serveur, sans rouge', async () => {
    fakeApi({ 'GET /api/status': { ...STATUS, server: { ...STATUS.server, listen: '0.0.0.0:4317' } } })
    open('#console')
    const connexions = await screen.findByRole('group', { name: 'Connexions' })
    expect(within(connexions).getByText('Ouvertes au réseau')).toBeInTheDocument()
    expect(connexions.querySelector('[data-issue="a-toi"]')).not.toBeNull()
    const premiere = document.querySelector('.tdb-ligne') as HTMLElement
    expect(within(premiere).getByText('Console ouverte au réseau')).toBeInTheDocument()
    const detail = within(premiere).getByText(/^Écoute.: 0\.0\.0\.0:4317\. Telle qu’elle est livrée, la console n’écoute que sur 127\.0\.0\.1\.$/)
    // L'adresse est liée à « sur » par une espace insécable : elle ne finit jamais seule une ligne. getByText ramène les espaces
    // insécables à des espaces, le texte brut les garde.
    expect(detail.textContent).toMatch(/ sur 127\.0\.0\.1\.$/)
    expect(premiere.querySelector('[data-issue="a-toi"]')).not.toBeNull()
    // Le mot de la marque vient de tons.ts, pas le mot par défaut de « à toi ».
    expect(within(premiere).getByText(EXPOSEE.mot)).toBeInTheDocument()
    expect(within(premiere).queryByText('À confirmer')).toBeNull()
    // Texte vu « Voir le serveur », nom lu qui le reprend (WCAG 2.5.3), vers la partie Serveur des Réglages.
    const lien = within(premiere).getByRole('link', { name: 'Voir le serveur dans les réglages' })
    expect(lien).toHaveTextContent('Voir le serveur')
    expect(lien).toHaveAttribute('href', '#console-reglages-serveur')
    // Le rouge reste aux échecs et aux refus : aucun dans la ligne ni dans la bande.
    expect(premiere.querySelector('[data-issue="echec"], [data-issue="refusee"]')).toBeNull()
    expect(document.querySelector('.tdb-etat [data-issue="echec"], .tdb-etat [data-issue="refusee"]')).toBeNull()
  })
})

describe('tableau de bord avec des données', () => {
  it('liste ce qui est à traiter, dans l’ordre, avec le compte et les mots de l’UX', async () => {
    fakeApi({ 'GET /api/status': AVEC_DONNEES })
    open('#console')
    const titre = await screen.findByRole('heading', { name: /À traiter/ })
    // 2 constats, Moyenne, Faible, module en échec, garde, refus regroupés.
    expect(titre).toHaveTextContent('À traiter 7')
    expect(screen.queryByText('Rien à traiter')).not.toBeInTheDocument()
    expect(screen.getByText('Au moins 5 commandes refusées par la politique sur 7 jours')).toBeInTheDocument()
    expect(within(screen.getByText(LIGNE_DU_MODULE).closest('li') as HTMLElement).getByText('Échec')).toBeInTheDocument()
    // Texte vu « Ouvrir le module », nom lu qui le reprend puis nomme le module (WCAG 2.5.3).
    expect(screen.getByRole('link', { name: 'Ouvrir le module TLS / SSL' })).toHaveTextContent('Ouvrir le module')
    expect(screen.getByText('1 module d’audit lancé sur 2, le dernier', { exact: false })).toBeInTheDocument()
  })

  it('la légende des constats, seule, sous « À traiter » : cinq gravités dans l’ordre, sans barre', async () => {
    fakeApi({ 'GET /api/status': AVEC_DONNEES })
    open('#console')
    const legende = await screen.findByRole('list', { name: 'Constats ouverts' })
    expect(within(legende).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Critique1', 'Élevée2', 'Moyenne3', 'Faible1', 'Information4'])
    expect(document.querySelector('.graphique-gravite-barre')).toBeNull()
    expect(screen.getAllByText(/commandes autorisées/)).toHaveLength(1)
  })

  it('le graphique : aucune barre n’est un arrêt de tabulation, la table repliée porte les valeurs', async () => {
    fakeApi({ 'GET /api/status': AVEC_DONNEES })
    open('#console')
    expect(await screen.findByRole('img', { name: /Commandes par jour/ })).toBeInTheDocument()
    expect(document.querySelectorAll('.graphique-zone [tabindex]')).toHaveLength(0)
    expect(screen.getByText('Le tableau, jour par jour')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Commandes par jour sur 14 jours' })).toBeInTheDocument()
    expect(screen.getByText('44,1')).toBeInTheDocument()
  })
})
