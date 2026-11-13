/**
 * Primitives de F3 (B-plan 1.4 et 1.5) : calques en portail, présence, confirmation armée, onglets, champs, signaux d'état,
 * notifications. Les sélecteurs passent par les rôles et les noms, sauf là où la forme est le contrat (portail, data-etat).
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect, useState, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Ps } from '@/components/Code.tsx'
import { Field, Input, Switch } from '@/components/Field.tsx'
import { ConfirmDialog, Modal, SECOURS_SORTIE_MS, Toasts, Volet, usePresence } from '@/components/Overlay.tsx'
import { Issue, Level } from '@/components/Status.tsx'
import { Segmented, TabPanel, Tabs } from '@/components/Tabs.tsx'
import { Repli } from '@/components/Text.tsx'
import { Modal as ModalHeritee, Toasts as ToastsHeritees } from '@/components/ui.tsx'
import { issueDeLaFin, niveauDuRisque } from '@/lib/tons.ts'
import { ToastProvider, useToast } from '@/services/stores.tsx'

afterEach(() => {
  vi.useRealTimers()
})

/**
 * Fin d'animation. Sans AnimationEvent (jsdom), React écoute la forme préfixée : les deux sont envoyées, il n'en entend qu'une.
 */
function finAnimation(el: Element): void {
  act(() => {
    el.dispatchEvent(new Event('animationend', { bubbles: true }))
    el.dispatchEvent(new Event('webkitAnimationEnd', { bubbles: true }))
  })
}

/** Un déclencheur et une modale : le cas de chaque page. */
function Banc({ legacy = false, children }: { legacy?: boolean; children?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const Fenetre = legacy ? ModalHeritee : Modal
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Ouvrir
      </button>
      {open ? (
        <Fenetre title="Supprimer l’audit ?" onClose={() => setOpen(false)}>
          {children ?? (
            <>
              <button type="button">Un</button>
              <button type="button">Deux</button>
            </>
          )}
        </Fenetre>
      ) : null}
    </>
  )
}

describe('calques en portail', () => {
  for (const legacy of [false, true]) {
    const nom = legacy ? 'modale héritée (ui.tsx)' : 'Modal'
    it(`${nom} : portail dans #calques, page inerte, focus piégé, Échap, focus rendu au déclencheur`, async () => {
      const user = userEvent.setup()
      const { container } = render(<Banc legacy={legacy} />)
      const ouvrir = screen.getByRole('button', { name: 'Ouvrir' })
      await user.click(ouvrir)

      const dialog = screen.getByRole('dialog', { name: 'Supprimer l’audit ?' })
      expect(dialog.closest('#calques')).not.toBeNull()
      expect(container.contains(dialog)).toBe(false)
      expect(container).toHaveAttribute('inert')

      const fermer = within(dialog).getByRole('button', { name: 'Fermer' })
      const deux = within(dialog).getByRole('button', { name: 'Deux' })
      expect(fermer).toHaveFocus()
      await user.tab()
      expect(within(dialog).getByRole('button', { name: 'Un' })).toHaveFocus()
      await user.tab()
      expect(deux).toHaveFocus()
      await user.tab()
      expect(fermer).toHaveFocus()
      await user.tab({ shift: true })
      expect(deux).toHaveFocus()

      await user.keyboard('{Escape}')
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(container).not.toHaveAttribute('inert')
      expect(ouvrir).toHaveFocus()
    })
  }

  it('le défilement de la page est rendu à la fermeture', async () => {
    const user = userEvent.setup()
    render(<Banc />)
    await user.click(screen.getByRole('button', { name: 'Ouvrir' }))
    expect(document.body.style.overflow).toBe('hidden')
    await user.keyboard('{Escape}')
    expect(document.body.style.overflow).toBe('')
  })

  it('un clic sur le voile ferme, un clic dans la fenêtre ne ferme pas', async () => {
    const user = userEvent.setup()
    render(<Banc />)
    await user.click(screen.getByRole('button', { name: 'Ouvrir' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Un' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    const voile = dialog.parentElement
    if (!voile) throw new Error('voile introuvable')
    fireEvent.mouseDown(voile)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('deux calques empilés : Échap ne ferme que celui du dessus, le dessous devient inerte', async () => {
    const user = userEvent.setup()
    const fermerVolet = vi.fn()
    function Empile() {
      const [detail, setDetail] = useState(false)
      return (
        <Volet side="droite" title="Exemples" open onClose={fermerVolet}>
          <button type="button" onClick={() => setDetail(true)}>
            Voir le détail
          </button>
          {detail ? (
            <Modal title="Détail" onClose={() => setDetail(false)}>
              <p>Contenu</p>
            </Modal>
          ) : null}
        </Volet>
      )
    }
    render(<Empile />)
    const volet = screen.getByRole('dialog', { name: 'Exemples' })
    const ouvrir = within(volet).getByRole('button', { name: 'Voir le détail' })
    await user.click(ouvrir)
    expect(screen.getByRole('dialog', { name: 'Détail', hidden: true })).toBeInTheDocument()
    expect(volet.closest('.volet-calque')).toHaveAttribute('inert')

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Détail', hidden: true })).toBeNull()
    expect(fermerVolet).not.toHaveBeenCalled()
    expect(volet.closest('.volet-calque')).not.toHaveAttribute('inert')
    expect(ouvrir).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(fermerVolet).toHaveBeenCalledOnce()
  })

  it('Volet fermé : monté, caché et inerte. Ouvert : il prend le focus', () => {
    const { rerender } = render(
      <Volet side="gauche" title="Navigation" open={false} onClose={() => undefined}>
        <a href="#console">Tableau de bord</a>
      </Volet>,
    )
    const calque = document.querySelector('.volet-calque')
    expect(calque).toHaveAttribute('inert')
    expect(calque).not.toHaveAttribute('data-ouvert')
    rerender(
      <Volet side="gauche" title="Navigation" open onClose={() => undefined}>
        <a href="#console">Tableau de bord</a>
      </Volet>,
    )
    expect(calque).not.toHaveAttribute('inert')
    expect(screen.getByRole('dialog', { name: 'Navigation' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Fermer' })).toHaveFocus()
  })
})

function Presence({ open }: { open: boolean }) {
  const { mounted, etat, onAnimationEnd } = usePresence(open)
  return mounted ? (
    <div data-testid="presence" data-etat={etat} onAnimationEnd={onAnimationEnd}>
      calque
    </div>
  ) : null
}

describe('usePresence', () => {
  it('sous jsdom (sans getAnimations) : démontage immédiat', () => {
    const { rerender } = render(<Presence open />)
    expect(screen.getByTestId('presence')).toHaveAttribute('data-etat', 'entree')
    rerender(<Presence open={false} />)
    expect(screen.queryByTestId('presence')).toBeNull()
  })

  it('avec animations : la sortie se joue, démontage à animationend ou à 210 ms', () => {
    vi.useFakeTimers()
    const proto = Element.prototype as unknown as { getAnimations?: () => Animation[] }
    proto.getAnimations = () => []
    try {
      const { rerender } = render(<Presence open />)
      const el = screen.getByTestId('presence')
      finAnimation(el)
      expect(el).toHaveAttribute('data-etat', 'ouvert')

      rerender(<Presence open={false} />)
      expect(screen.getByTestId('presence')).toHaveAttribute('data-etat', 'sortie')
      finAnimation(screen.getByTestId('presence'))
      expect(screen.queryByTestId('presence')).toBeNull()

      rerender(<Presence open />)
      rerender(<Presence open={false} />)
      act(() => vi.advanceTimersByTime(SECOURS_SORTIE_MS - 1))
      expect(screen.getByTestId('presence')).toBeInTheDocument()
      act(() => vi.advanceTimersByTime(1))
      expect(screen.queryByTestId('presence')).toBeNull()
    } finally {
      delete proto.getAnimations
    }
  })

  it('sous prefers-reduced-motion : démontage immédiat même avec animations', () => {
    const proto = Element.prototype as unknown as { getAnimations?: () => Animation[] }
    proto.getAnimations = () => []
    const reel = window.matchMedia
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({ ...reel(query), matches: query.includes('reduce') }))
    try {
      const { rerender } = render(<Presence open />)
      rerender(<Presence open={false} />)
      expect(screen.queryByTestId('presence')).toBeNull()
    } finally {
      delete proto.getAnimations
    }
  })

  it('Modal à open={false} se démonte et rend le focus dès le début de la sortie', async () => {
    const user = userEvent.setup()
    function Bascule() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Ouvrir
          </button>
          <Modal title="Réglage" open={open} onClose={() => setOpen(false)}>
            <p>Texte</p>
          </Modal>
        </>
      )
    }
    render(<Bascule />)
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Ouvrir' }))
    expect(screen.getByRole('dialog', { name: 'Réglage' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Fermer' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'Ouvrir' })).toHaveFocus()
  })
})

describe('ConfirmDialog', () => {
  it('armement : Entrée répétée annulée, rien à 100 ms, la confirmation part après 240 ms', () => {
    vi.useFakeTimers()
    const onConfirm = vi.fn()
    render(
      <ConfirmDialog title="Exécuter cette commande ?" confirmLabel="Exécuter" onConfirm={onConfirm} onCancel={() => undefined}>
        <p>Get-Date</p>
      </ConfirmDialog>,
    )
    const executer = screen.getByRole('button', { name: 'Exécuter' })
    expect(executer).toHaveFocus()

    act(() => vi.advanceTimersByTime(100))
    expect(fireEvent.keyDown(executer, { key: 'Enter' })).toBe(false)
    expect(fireEvent.keyDown(executer, { key: ' ' })).toBe(false)
    expect(fireEvent.keyDown(executer, { key: 'Tab' })).toBe(true)
    fireEvent.click(executer)
    expect(onConfirm).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(140))
    expect(executer).toHaveAttribute('data-arme')
    expect(fireEvent.keyDown(executer, { key: 'Enter', repeat: true })).toBe(false)
    expect(fireEvent.keyDown(executer, { key: 'Enter' })).toBe(true)
    fireEvent.click(executer)
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it('rouvert sans être démonté : l’armement repart de zéro', () => {
    vi.useFakeTimers()
    const onConfirm = vi.fn()
    const dialogue = (open: boolean) => (
      <ConfirmDialog title="Exécuter ?" confirmLabel="Exécuter" open={open} onConfirm={onConfirm} onCancel={() => undefined}>
        <p>Get-Date</p>
      </ConfirmDialog>
    )
    const { rerender } = render(dialogue(true))
    act(() => vi.advanceTimersByTime(300))
    rerender(dialogue(false))
    rerender(dialogue(true))
    const executer = screen.getByRole('button', { name: 'Exécuter' })
    expect(executer).not.toHaveAttribute('data-arme')
    fireEvent.click(executer)
    expect(onConfirm).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(240))
    fireEvent.click(executer)
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it('focus à l’ouverture : « Annuler » en danger, la confirmation en attention, le champ sur demande', () => {
    const { unmount } = render(<ConfirmDialog title="Supprimer ?" tone="danger" confirmLabel="Supprimer" onConfirm={() => undefined} onCancel={() => undefined} />)
    expect(screen.getByRole('button', { name: 'Annuler' })).toHaveFocus()
    unmount()

    const second = render(<ConfirmDialog title="Exécuter ?" confirmLabel="Exécuter" onConfirm={() => undefined} onCancel={() => undefined} />)
    expect(screen.getByRole('button', { name: 'Exécuter' })).toHaveFocus()
    second.unmount()

    render(
      <ConfirmDialog title="Débloquer ?" tone="danger" initialFocus="field" confirmLabel="Débloquer" onConfirm={() => undefined} onCancel={() => undefined}>
        <Field label="Raison">
          <Input />
        </Field>
      </ConfirmDialog>,
    )
    expect(screen.getByLabelText('Raison')).toHaveFocus()
  })

  it('confirmation inactive (case à cocher d’une écriture) : le focus va à « Annuler », un clic ne lance rien', () => {
    vi.useFakeTimers()
    const onConfirm = vi.fn()
    render(<ConfirmDialog title="Commande sensible" confirmLabel="Exécuter" confirmDisabled onConfirm={onConfirm} onCancel={() => undefined} />)
    act(() => vi.advanceTimersByTime(300))
    expect(screen.getByRole('button', { name: 'Annuler' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Exécuter' }))
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('l’action d’abord, « Annuler » ensuite, dans l’ordre du DOM', () => {
    render(<ConfirmDialog title="Exécuter ?" confirmLabel="Exécuter" onConfirm={() => undefined} onCancel={() => undefined} />)
    const noms = within(screen.getByRole('dialog')).getAllByRole('button').map((b) => b.textContent)
    expect(noms.slice(-2)).toEqual(['Exécuter', 'Annuler'])
  })
})

describe('onglets et segments', () => {
  const ONGLETS = [
    { id: 'exemples', label: 'Exemples' },
    { id: 'historique', label: 'Historique' },
    { id: 'aide', label: 'Aide' },
  ] as const

  function BancOnglets() {
    const [value, setValue] = useState('exemples')
    return (
      <>
        <Tabs id="panneau-terminal" label="Panneau du terminal" value={value} onChange={setValue} tabs={ONGLETS} />
        {ONGLETS.map((t) => (
          <TabPanel key={t.id} tabs="panneau-terminal" id={t.id} active={value === t.id}>
            <p>Contenu {t.label}</p>
          </TabPanel>
        ))}
      </>
    )
  }

  it('un seul arrêt de tabulation, les flèches changent d’onglet tout de suite, Début et Fin', async () => {
    const user = userEvent.setup()
    render(<BancOnglets />)
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1])

    await user.tab()
    expect(screen.getByRole('tab', { name: 'Exemples' })).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    const historique = screen.getByRole('tab', { name: 'Historique' })
    expect(historique).toHaveFocus()
    expect(historique).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: 'Historique' })).toHaveTextContent('Contenu Historique')
    expect(screen.getAllByRole('tab').map((t) => t.tabIndex)).toEqual([-1, 0, -1])

    await user.keyboard('{End}')
    expect(screen.getByRole('tab', { name: 'Aide' })).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Exemples' })).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(screen.getByRole('tab', { name: 'Aide' })).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{Home}')
    expect(screen.getByRole('tab', { name: 'Exemples' })).toHaveAttribute('aria-selected', 'true')

    // Tab quitte la liste vers le panneau actif : la liste ne compte qu'un arrêt.
    await user.tab()
    expect(screen.getByRole('tabpanel', { name: 'Exemples' })).toHaveFocus()
  })

  it('chaque onglet vise son panneau (aria-controls), les panneaux inactifs restent dans le DOM', () => {
    render(<BancOnglets />)
    for (const tab of screen.getAllByRole('tab')) {
      const id = tab.getAttribute('aria-controls')
      expect(id && document.getElementById(id)).toBeTruthy()
    }
    expect(screen.getAllByRole('tabpanel', { hidden: true })).toHaveLength(3)
  })

  it('Segmented : un groupe nommé de boutons à bascule', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <Segmented
        label="Filtrer par résultat"
        value="tout"
        onChange={onChange}
        options={[
          { value: 'tout', label: 'Tout', count: 12 },
          { value: 'refus', label: 'Refus', count: 2 },
        ]}
      />,
    )
    const groupe = screen.getByRole('group', { name: 'Filtrer par résultat' })
    expect(within(groupe).getByRole('button', { name: 'Tout 12' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(groupe).getByRole('button', { name: 'Refus 2' })).toHaveAttribute('aria-pressed', 'false')
    await user.click(within(groupe).getByRole('button', { name: 'Refus 2' }))
    expect(onChange).toHaveBeenCalledWith('refus')
  })
})

describe('champs', () => {
  it('Field relie libellé, aide et erreur à son champ', () => {
    render(
      <Field label="Adresse de la cible" help="Une adresse IPv4 ou un nom d’hôte." error="Adresse invalide." optional>
        <Input mono />
      </Field>,
    )
    const champ = screen.getByRole('textbox', { name: /Adresse de la cible/ })
    expect(champ).toHaveAttribute('aria-invalid', 'true')
    expect(champ).toHaveAccessibleDescription('Une adresse IPv4 ou un nom d’hôte. Adresse invalide.')
    expect(screen.getByText('facultatif')).toBeInTheDocument()
  })

  it('sans erreur, aria-invalid est absent et seule l’aide décrit le champ', () => {
    render(
      <Field label="Dossier" help="Chemin complet.">
        <Input />
      </Field>,
    )
    const champ = screen.getByRole('textbox', { name: 'Dossier' })
    expect(champ).not.toHaveAttribute('aria-invalid')
    expect(champ).toHaveAccessibleDescription('Chemin complet.')
  })

  it('Switch reste une case à cocher, nommée et décrite', async () => {
    const user = userEvent.setup()
    function Bascule() {
      const [on, setOn] = useState(false)
      return <Switch label="Mode strict" description="Refuse tout ce qui n’est pas sur la liste blanche." checked={on} onChange={setOn} />
    }
    render(<Bascule />)
    const bascule = screen.getByRole('switch', { name: 'Mode strict' })
    expect(bascule).toHaveAttribute('type', 'checkbox')
    expect(bascule).toHaveAccessibleDescription('Refuse tout ce qui n’est pas sur la liste blanche.')
    await user.click(bascule)
    expect(bascule).toBeChecked()
  })
})

describe('signaux d’état', () => {
  it('niveau et issue sont deux éléments distincts, chacun avec son mot', () => {
    render(
      <p>
        <Level level="destructive" />
        <Issue kind="refusee">Refusée</Issue>
      </p>,
    )
    const niveau = screen.getByText('Destructrice').closest('[data-niveau]')
    const issue = screen.getByText('Refusée').closest('[data-issue]')
    expect(niveau).not.toBeNull()
    expect(issue).not.toBeNull()
    expect(niveau?.contains(issue ?? null)).toBe(false)
    expect(issue?.contains(niveau ?? null)).toBe(false)
    expect(niveau?.querySelector('[data-issue], .issue-carre')).toBeNull()
    expect(issue?.querySelector('[data-niveau]')).toBeNull()
  })

  it('un refus de la politique n’est pas un niveau, et la fin d’une commande a son mot', () => {
    expect(niveauDuRisque('denied')).toBeNull()
    expect(niveauDuRisque('sensitive')).toBe('sensitive')
    expect(issueDeLaFin({ exitCode: 0, cancelled: false, timedOut: false })).toEqual({ kind: 'reussie', mot: 'code 0' })
    expect(issueDeLaFin({ exitCode: 1, cancelled: false, timedOut: false })).toEqual({ kind: 'echec', mot: 'code 1' })
    expect(issueDeLaFin({ exitCode: null, cancelled: true, timedOut: false })).toEqual({ kind: 'neutre', mot: 'annulée' })
    expect(issueDeLaFin({ exitCode: null, cancelled: false, timedOut: true })).toEqual({ kind: 'echec', mot: 'délai dépassé' })
  })

  it('Repli garde chaque élément dans le DOM', () => {
    render(
      <Repli shown={2} label="étapes">
        {['Un', 'Deux', 'Trois', 'Quatre'].map((t) => (
          <li key={t}>{t}</li>
        ))}
      </Repli>,
    )
    expect(screen.getAllByRole('listitem', { hidden: true })).toHaveLength(4)
    expect(screen.getByRole('button', { name: 'Tout afficher (4 étapes)' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('Ps : la commande à confirmer garde son texte exact, un chemin se coupe après ses barres', () => {
    const commande = String.raw`Get-ChildItem -Path C:\Users\toi\Documents -Recurse | Select-Object FullName`
    const { container } = render(<Ps as="commande" code={commande} />)
    const bloc = container.querySelector('pre.bloc-code[data-commande]')
    expect(bloc?.textContent).toBe(commande)
    expect(bloc?.querySelectorAll('wbr')).toHaveLength(3)
    expect(bloc?.querySelector('.k-cmd')?.textContent).toBe('Get-ChildItem')
  })
})

/** Pousse des notifications au montage. */
function Pousse({ items }: { items: [tone: 'ok' | 'erreur' | 'info', title: string][] }) {
  const push = useToast()
  useEffect(() => {
    for (const [tone, title] of items) push(tone, title)
  }, [push, items])
  return null
}

describe('notifications', () => {
  it('portail dans #calques, erreur en role="alert" jusqu’à sa fermeture, succès retiré après 5 s', () => {
    vi.useFakeTimers()
    render(
      <ToastProvider>
        <Pousse
          items={[
            ['ok', 'Réglage enregistré'],
            ['erreur', 'Ollama ne répond pas'],
          ]}
        />
        <Toasts />
      </ToastProvider>,
    )
    const alerte = screen.getByRole('alert')
    expect(alerte.closest('#calques')).not.toBeNull()
    expect(within(alerte).getByText('Ollama ne répond pas')).toBeInTheDocument()
    expect(within(screen.getByRole('status')).getByText('Réglage enregistré')).toBeInTheDocument()

    act(() => vi.advanceTimersByTime(5000))
    expect(screen.queryByText('Réglage enregistré')).toBeNull()
    act(() => vi.advanceTimersByTime(60_000))
    expect(screen.getByText('Ollama ne répond pas')).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Fermer la notification' }))
    expect(screen.queryByText('Ollama ne répond pas')).toBeNull()
  })

  it('la minuterie est en pause au survol de la pile', () => {
    vi.useFakeTimers()
    render(
      <ToastProvider>
        <Pousse items={[['info', 'Rapport exporté']]} />
        <Toasts />
      </ToastProvider>,
    )
    const pile = screen.getByText('Rapport exporté').closest('[data-notifications]')
    if (!pile) throw new Error('pile introuvable')
    act(() => vi.advanceTimersByTime(3000))
    fireEvent.pointerEnter(pile)
    act(() => vi.advanceTimersByTime(10_000))
    expect(screen.getByText('Rapport exporté')).toBeInTheDocument()
    fireEvent.pointerLeave(pile)
    act(() => vi.advanceTimersByTime(1999))
    expect(screen.getByText('Rapport exporté')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByText('Rapport exporté')).toBeNull()
  })

  it('notifications héritées : mêmes durées qu’avant la refonte (4,5 s, 8 s pour une erreur), hors de la page inerte', () => {
    vi.useFakeTimers()
    render(
      <ToastProvider>
        <Pousse
          items={[
            ['ok', 'Enregistré'],
            ['erreur', 'Échec'],
          ]}
        />
        <ToastsHeritees />
      </ToastProvider>,
    )
    expect(screen.getByText('Enregistré').closest('#calques')).not.toBeNull()
    act(() => vi.advanceTimersByTime(4500))
    expect(screen.queryByText('Enregistré')).toBeNull()
    expect(screen.getByText('Échec')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(3500))
    expect(screen.queryByText('Échec')).toBeNull()
  })
})
