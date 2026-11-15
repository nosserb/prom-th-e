/**
 * Primitives de F3 et F4 (B-plan 1.4 et 1.5) : calques en portail, présence, confirmation armée, confirmation d'une commande,
 * onglets, champs, signaux d'état, messages, notifications. Les sélecteurs passent par les rôles et les noms, sauf là où la
 * forme est le contrat (portail, data-etat).
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect, useState, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Ps } from '@/components/Code.tsx'
import { Meander } from '@/components/brand.tsx'
import { Button } from '@/components/Button.tsx'
import { AIDE_CASE, aConfirmer, CommandConfirm, PHRASE_DU_NIVEAU, type PreviewAConfirmer } from '@/components/CommandConfirm.tsx'
import { Checkbox, Field, Input, Range, Switch } from '@/components/Field.tsx'
import { Empty, Skeleton } from '@/components/Message.tsx'
import { ConfirmDialog, Modal, SECOURS_SORTIE_MS, texteDuCompte, Toasts, Volet, usePresence } from '@/components/Overlay.tsx'
import { Issue, Level } from '@/components/Status.tsx'
import { Segmented, TabPanel, Tabs } from '@/components/Tabs.tsx'
import { Repli } from '@/components/Text.tsx'
import { Modal as ModalHeritee, Toasts as ToastsHeritees } from '@/components/ui.tsx'
import { issueDeLaFin, issueDeLaProposition, issueDuJournal, ISSUE_DE_LA_PROPOSITION, MOT_DE_L_ISSUE, niveauDuRisque, TON_DE_L_ISSUE } from '@/lib/tons.ts'
import { ToastProvider, useToast } from '@/services/stores.tsx'

afterEach(() => {
  vi.useRealTimers()
})

/** Une feuille de `src/styles`. Vitest vide les imports CSS : `fs` vient du module intégré (même voie que garde.test.tsx). */
const fs = (globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): { readFileSync(path: URL, encoding: 'utf8'): string } } }).process.getBuiltinModule('node:fs')
const ici = import.meta.url
const lire = (feuille: string): string => fs.readFileSync(new URL(`../../src/styles/${feuille}`, ici), 'utf8')

/** Le texte que Ps dessine : tout son texte, moins la commande donnée au lecteur d'écran (.ps-lu). */
function dessin(el: Element | null | undefined): string {
  const copie = el?.cloneNode(true) as Element | undefined
  copie?.querySelector('.ps-lu')?.remove()
  return copie?.textContent ?? ''
}
/** Les nœuds de texte d'un élément, dans l'ordre. */
function textes(el: Element): Text[] {
  const marche = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const tous: Text[] = []
  while (marche.nextNode()) tous.push(marche.currentNode as Text)
  return tous
}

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

      // Le corps d'abord (UX C2) : la croix vient avant lui dans le DOM, mais ne prend jamais le focus à l'ouverture.
      const fermer = within(dialog).getByRole('button', { name: 'Fermer' })
      const un = within(dialog).getByRole('button', { name: 'Un' })
      const deux = within(dialog).getByRole('button', { name: 'Deux' })
      expect(un).toHaveFocus()
      await user.tab()
      expect(deux).toHaveFocus()
      await user.tab()
      expect(fermer).toHaveFocus()
      await user.tab()
      expect(un).toHaveFocus()
      await user.tab({ shift: true })
      expect(fermer).toHaveFocus()
      await user.tab({ shift: true })
      expect(deux).toHaveFocus()

      await user.keyboard('{Escape}')
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(container).not.toHaveAttribute('inert')
      expect(ouvrir).toHaveFocus()
    })
  }

  it('focus d’un dialogue à champ (UX C2) : [data-autofocus], le premier champ, le corps, le pied, la croix en dernier', () => {
    const ouvrir = (corps: ReactNode, pied?: ReactNode, legacy = false) => {
      const Fenetre = legacy ? ModalHeritee : Modal
      return render(
        <Fenetre title="Déclarer une cible" onClose={() => undefined} footer={pied}>
          {corps}
        </Fenetre>,
      )
    }
    const ajouter = <button type="button">Ajouter</button>
    const champ = (
      <Field label="Adresse">
        <Input />
      </Field>
    )

    // Un lien avant le champ : le champ passe quand même devant, dans la primitive comme dans la modale héritée.
    for (const legacy of [false, true]) {
      const vue = ouvrir(
        <>
          <a href="#aide">Aide</a>
          {champ}
        </>,
        ajouter,
        legacy,
      )
      expect(screen.getByRole('textbox', { name: 'Adresse' })).toHaveFocus()
      vue.unmount()
    }

    let vue = ouvrir(
      <>
        {champ}
        <button type="button" data-autofocus="">
          Choisir
        </button>
      </>,
    )
    expect(screen.getByRole('button', { name: 'Choisir' })).toHaveFocus()
    vue.unmount()

    vue = ouvrir(
      <>
        <p>Une cible à la fois.</p>
        <a href="#aide">Aide</a>
      </>,
      ajouter,
    )
    expect(screen.getByRole('link', { name: 'Aide' })).toHaveFocus()
    vue.unmount()

    vue = ouvrir(<p>Une cible à la fois.</p>, ajouter)
    expect(screen.getByRole('button', { name: 'Ajouter' })).toHaveFocus()
    vue.unmount()

    // Les suppressions héritées (« Retirer cette cible ? », « Supprimer cet audit ? ») : rien dans le corps, « Annuler » en
    // tête du pied. Le focus y va, plus à la croix.
    vue = ouvrir(
      <p>Ses résultats seront effacés du disque.</p>,
      <>
        <button type="button">Annuler</button>
        <button type="button">Supprimer définitivement</button>
      </>,
      true,
    )
    expect(screen.getByRole('button', { name: 'Annuler' })).toHaveFocus()
    vue.unmount()

    ouvrir(<p>Une cible à la fois.</p>)
    expect(screen.getByRole('button', { name: 'Fermer' })).toHaveFocus()
  })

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

  it('Volet fermé : monté, caché et inerte. Ouvert : le focus va au corps, pas à la croix', () => {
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
    expect(screen.getByRole('link', { name: 'Tableau de bord' })).toHaveFocus()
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

  it('rouvert pendant sa sortie : « ouvert » tout de suite, l’entrée ne se rejoue pas (MVT 6)', () => {
    const proto = Element.prototype as unknown as { getAnimations?: () => Animation[] }
    proto.getAnimations = () => []
    try {
      const { rerender } = render(<Presence open />)
      finAnimation(screen.getByTestId('presence'))
      rerender(<Presence open={false} />)
      expect(screen.getByTestId('presence')).toHaveAttribute('data-etat', 'sortie')
      rerender(<Presence open />)
      expect(screen.getByTestId('presence')).toHaveAttribute('data-etat', 'ouvert')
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

/** Fausse horloge : une image toutes les 16 ms. Les 240 ms de l'armement partent de la première (MVT 1). */
function premiereImage(): void {
  act(() => {
    vi.advanceTimersToNextFrame()
  })
}

const rien = (): void => undefined
const CASE_SENSIBLE = 'J’ai lu la commande et je confirme qu’elle peut modifier ma machine ou contacter le réseau.'

describe('ConfirmDialog', () => {
  it('armement : Entrée répétée annulée, rien à 100 ms, la confirmation part après 240 ms', () => {
    vi.useFakeTimers()
    const onConfirm = vi.fn()
    render(
      <ConfirmDialog title="Exécuter cette commande ?" confirmLabel="Exécuter" initialFocus="confirm" onConfirm={onConfirm} onCancel={rien}>
        <p>Get-Date</p>
      </ConfirmDialog>,
    )
    const executer = screen.getByRole('button', { name: 'Exécuter' })
    expect(executer).toHaveFocus()
    premiereImage()

    act(() => vi.advanceTimersByTime(100))
    expect(fireEvent.keyDown(executer, { key: 'Enter' })).toBe(false)
    expect(fireEvent.keyDown(executer, { key: ' ' })).toBe(false)
    expect(fireEvent.keyDown(executer, { key: 'Tab' })).toBe(true)
    fireEvent.click(executer)
    expect(onConfirm).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(139))
    expect(executer).not.toHaveAttribute('data-arme')
    act(() => vi.advanceTimersByTime(1))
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
    premiereImage()
    act(() => vi.advanceTimersByTime(300))
    expect(screen.getByRole('button', { name: 'Exécuter' })).toHaveAttribute('data-arme')
    rerender(dialogue(false))
    rerender(dialogue(true))
    const executer = screen.getByRole('button', { name: 'Exécuter' })
    expect(executer).not.toHaveAttribute('data-arme')
    fireEvent.click(executer)
    expect(onConfirm).not.toHaveBeenCalled()
    premiereImage()
    act(() => vi.advanceTimersByTime(239))
    fireEvent.click(executer)
    expect(onConfirm).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    fireEvent.click(executer)
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it('armement : rien ne s’arme avant la première image, l’image attendue est annulée à la fermeture (MVT 1)', () => {
    // L'horloge des images est tenue à la main : aucune image ne vient tant que le test ne la peint pas.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const images = new Map<number, FrameRequestCallback>()
    let derniere = 0
    const demande = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      derniere += 1
      images.set(derniere, cb)
      return derniere
    })
    const annule = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      images.delete(id)
    })
    const peindre = (): void =>
      act(() => {
        const attendues = [...images.values()]
        images.clear()
        for (const cb of attendues) cb(0)
      })
    const onConfirm = vi.fn()
    const dialogue = (open: boolean) => (
      <ConfirmDialog title="Exécuter cette commande ?" confirmLabel="Exécuter" initialFocus="confirm" open={open} onConfirm={onConfirm} onCancel={rien}>
        <p>Get-Date</p>
      </ConfirmDialog>
    )
    const { rerender } = render(dialogue(true))
    const executer = screen.getByRole('button', { name: 'Exécuter' })
    expect(demande).toHaveBeenCalled()

    // Une seconde sans image peinte (rendu bloqué, onglet en arrière-plan) : le bouton reste désarmé.
    act(() => vi.advanceTimersByTime(1000))
    expect(executer).not.toHaveAttribute('data-arme')
    expect(fireEvent.keyDown(executer, { key: 'Enter' })).toBe(false)
    fireEvent.click(executer)
    expect(onConfirm).not.toHaveBeenCalled()

    peindre()
    act(() => vi.advanceTimersByTime(239))
    expect(executer).not.toHaveAttribute('data-arme')
    act(() => vi.advanceTimersByTime(1))
    expect(executer).toHaveAttribute('data-arme')

    // Rouvert puis fermé avant sa première image : l'image est annulée, aucune minuterie ne reste.
    rerender(dialogue(false))
    rerender(dialogue(true))
    const attendue = derniere
    expect(images.has(attendue)).toBe(true)
    rerender(dialogue(false))
    expect(annule).toHaveBeenCalledWith(attendue)
    expect(images.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('focus à l’ouverture (UX C1, ARB U7) : « Annuler » quel que soit le ton, « Exécuter » sur demande, la case quand il y en a une', () => {
    // Par défaut, en attention comme en danger : « Annuler ». C'est le cas d'une lecture proposée par le modèle.
    for (const tone of ['attention', 'danger'] as const) {
      const vue = render(
        <ConfirmDialog title="Exécuter cette commande ?" tone={tone} confirmLabel="Exécuter" onConfirm={rien} onCancel={rien}>
          <Ps as="commande" code="Get-Date" />
        </ConfirmDialog>,
      )
      expect(screen.getByRole('button', { name: 'Annuler' })).toHaveFocus()
      vue.unmount()
    }

    // Une lecture tapée par toi : « Exécuter », le seul cas, et seulement s'il est demandé.
    let vue = render(
      <ConfirmDialog title="Exécuter cette commande ?" confirmLabel="Exécuter" initialFocus="confirm" onConfirm={rien} onCancel={rien}>
        <Ps as="commande" code="Get-Date" />
      </ConfirmDialog>,
    )
    expect(screen.getByRole('button', { name: 'Exécuter' })).toHaveFocus()
    vue.unmount()

    // Une commande sensible : la case, même si « Exécuter » est demandé, puisqu'il reste éteint tant qu'elle est vide.
    const sensible = (props: { initialFocus?: 'confirm' }) => (
      <ConfirmDialog title="Exécuter cette commande ?" confirmLabel="Exécuter" confirmDisabled onConfirm={rien} onCancel={rien} {...props}>
        <Ps as="commande" code="Set-NetFirewallProfile -Profile Public -Enabled True" />
        <Checkbox label={CASE_SENSIBLE} checked={false} onChange={rien} />
      </ConfirmDialog>
    )
    for (const props of [{}, { initialFocus: 'confirm' as const }]) {
      vue = render(sensible(props))
      expect(screen.getByRole('checkbox', { name: CASE_SENSIBLE })).toHaveFocus()
      vue.unmount()
    }

    // Un déblocage : le champ, sur demande.
    render(
      <ConfirmDialog title="Débloquer ?" tone="danger" initialFocus="field" confirmLabel="Débloquer" onConfirm={rien} onCancel={rien}>
        <Field label="Raison">
          <Input />
        </Field>
      </ConfirmDialog>,
    )
    expect(screen.getByLabelText('Raison')).toHaveFocus()
  })

  it('ce qui est lu à l’ouverture (UX C3) : la commande puis son niveau, mot et phrase. Pour une suppression, l’objet', () => {
    const vue = render(
      <ConfirmDialog title="Exécuter cette commande ?" confirmLabel="Exécuter" onConfirm={rien} onCancel={rien}>
        <Ps as="commande" code="Get-Date" />
        <p>
          <Level level="read" />
          <span>Lecture seule : la commande ne modifie rien.</span>
        </p>
      </ConfirmDialog>,
    )
    const execution = screen.getByRole('alertdialog', { name: 'Exécuter cette commande ?' })
    expect(execution).toHaveAccessibleDescription(/^Get-Date\s*Lecture\s*Lecture seule : la commande ne modifie rien\.$/)
    // Rien avant la commande : pas de sous-titre, et les boutons ne font pas partie de la description.
    expect(execution.querySelector('.calque-sous-titre')).toBeNull()
    vue.unmount()

    render(
      <ConfirmDialog title="Supprimer ce rapport ?" tone="danger" confirmLabel="Supprimer" onConfirm={rien} onCancel={rien}>
        <p>Le rapport du 12 novembre quitte la liste des rapports. Ses constats restent dans le journal.</p>
      </ConfirmDialog>,
    )
    expect(screen.getByRole('alertdialog', { name: 'Supprimer ce rapport ?' })).toHaveAccessibleDescription(
      'Le rapport du 12 novembre quitte la liste des rapports. Ses constats restent dans le journal.',
    )
  })

  it('types : une confirmation n’a pas de sous-titre, un bouton occupé porte une icône', () => {
    // Ces trois lignes ne compilent pas : `npm run typecheck` échoue si l'une d'elles devient permise.
    // @ts-expect-error : le sous-titre passerait avant la commande (UX C3).
    const sousTitre = <ConfirmDialog title="Exécuter ?" subtitle="Relis la commande." confirmLabel="Exécuter" onConfirm={rien} onCancel={rien}><p>Get-Date</p></ConfirmDialog>
    // @ts-expect-error : sans icône, un bouton n'est jamais occupé (CD, décision 11).
    const bouton = <Button busy>Analyser</Button>
    // @ts-expect-error : `busy` exige `confirmIcon`.
    const occupee = <ConfirmDialog title="Supprimer ?" confirmLabel="Supprimer" busy onConfirm={rien} onCancel={rien}><p>Le rapport du 12 novembre</p></ConfirmDialog>
    render(sousTitre)
    expect(document.querySelector('.calque-sous-titre')).toBeNull()
    expect([bouton, occupee]).toHaveLength(2)
  })

  it('confirmation inactive sans case : le focus va à « Annuler », un clic ne lance rien', () => {
    vi.useFakeTimers()
    const onConfirm = vi.fn()
    render(
      <ConfirmDialog title="Commande sensible" confirmLabel="Exécuter" confirmDisabled onConfirm={onConfirm} onCancel={rien}>
        <p>Get-Date</p>
      </ConfirmDialog>,
    )
    premiereImage()
    act(() => vi.advanceTimersByTime(300))
    expect(screen.getByRole('button', { name: 'Annuler' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Exécuter' }))
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('alertdialog sans croix (UX C8). Pendant busy (UX C6) : Échap, le voile et « Annuler » ne ferment plus', async () => {
    const user = userEvent.setup()
    const onCancel = vi.fn()
    const dialogue = (busy: boolean) => (
      <ConfirmDialog title="Supprimer ce rapport ?" tone="danger" confirmLabel="Supprimer" confirmIcon={<span />} busy={busy} onConfirm={rien} onCancel={onCancel}>
        <p>Le rapport du 12 novembre</p>
      </ConfirmDialog>
    )
    const { rerender } = render(dialogue(true))
    const fenetre = screen.getByRole('alertdialog', { name: 'Supprimer ce rapport ?' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(within(fenetre).queryByRole('button', { name: 'Fermer' })).toBeNull()
    expect(within(fenetre).getByRole('button', { name: 'Supprimer' })).toHaveAttribute('aria-busy', 'true')
    const annuler = within(fenetre).getByRole('button', { name: 'Annuler' })
    expect(annuler).toBeDisabled()

    await user.keyboard('{Escape}')
    const voile = fenetre.parentElement
    if (!voile) throw new Error('voile introuvable')
    fireEvent.mouseDown(voile)
    fireEvent.click(annuler)
    expect(onCancel).not.toHaveBeenCalled()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()

    // L'action finie, tout ferme de nouveau.
    rerender(dialogue(false))
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeEnabled()
    await user.keyboard('{Escape}')
    expect(onCancel).toHaveBeenCalledOnce()
  })

  it('l’action d’abord, « Annuler » ensuite, dans l’ordre du DOM', () => {
    render(
      <ConfirmDialog title="Exécuter ?" confirmLabel="Exécuter" onConfirm={rien} onCancel={rien}>
        <p>Get-Date</p>
      </ConfirmDialog>,
    )
    const noms = within(screen.getByRole('alertdialog')).getAllByRole('button').map((b) => b.textContent)
    expect(noms.slice(-2)).toEqual(['Exécuter', 'Annuler'])
  })
})

const echappe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Une prévisualisation telle que le serveur la renvoie pour une commande qu'il laisse passer. */
function apercu(command: string, level: 'read' | 'sensitive', verdict: Partial<PreviewAConfirmer['verdict']> = {}): PreviewAConfirmer {
  const nom = command.split(' ')[0] ?? command
  return {
    ticket: 'jeton',
    expiresAt: null,
    command,
    cwd: String.raw`C:\Users\toi`,
    verdict: { level, reasons: [], network: [], writes: [], commands: [{ name: nom, resolved: null, kind: 'Cmdlet', source: null, level, note: '' }], ...verdict },
  }
}
const LECTURE = apercu('Get-Date', 'read')
const ECRITURE = String.raw`Get-NetFirewallProfile | Export-Csv C:\Users\toi\Documents\pare-feu.csv`
const SENSIBLE = apercu(ECRITURE, 'sensitive', { writes: [String.raw`C:\Users\toi\Documents\pare-feu.csv`] })

describe('CommandConfirm', () => {
  it('focus à l’ouverture (ARB U7) : « Exécuter » pour une lecture tapée par toi et elle seule, « Annuler » pour celle du modèle, la case pour une commande sensible', () => {
    const cas = [
      [LECTURE, 'toi', () => screen.getByRole('button', { name: 'Exécuter' })],
      [LECTURE, 'modele', () => screen.getByRole('button', { name: 'Annuler' })],
      [SENSIBLE, 'toi', () => screen.getByRole('checkbox', { name: CASE_SENSIBLE })],
      [SENSIBLE, 'modele', () => screen.getByRole('checkbox', { name: CASE_SENSIBLE })],
    ] as const
    for (const [preview, origine, attendu] of cas) {
      const vue = render(<CommandConfirm preview={preview} origine={origine} onConfirm={rien} onCancel={rien} />)
      expect(attendu()).toHaveFocus()
      vue.unmount()
    }
  })

  it('alertdialog sans croix ni sous-titre. Lu à l’ouverture : la question, la commande, la ligne du niveau, puis ce qu’elle écrit et ce qu’elle contacte (UX C3, B-decisions 20)', () => {
    let vue = render(<CommandConfirm preview={LECTURE} origine="toi" onConfirm={rien} onCancel={rien} />)
    let fenetre = screen.getByRole('alertdialog', { name: 'Exécuter cette commande ?' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(within(fenetre).queryByRole('button', { name: 'Fermer' })).toBeNull()
    expect(fenetre.querySelector('.calque-sous-titre')).toBeNull()
    // Le mot une fois, puis la phrase qui ne le répète pas : jamais « Lecture Lecture ».
    expect(fenetre).toHaveAccessibleDescription(new RegExp(`^Get-Date\\s*Lecture\\s*${echappe(PHRASE_DU_NIVEAU.read)}$`))
    expect(within(fenetre).queryByText(/Proposée par le modèle/)).toBeNull()
    vue.unmount()

    vue = render(<CommandConfirm preview={SENSIBLE} origine="modele" explication="Pour garder l’état des trois profils." onConfirm={rien} onCancel={rien} />)
    fenetre = screen.getByRole('alertdialog', { name: 'Exécuter cette commande ?' })
    // Puis les faits (« Écrit dans », « Contacte ») : ce que la commande touche s'entend avant la case (recette de P3, 1.6).
    expect(fenetre).toHaveAccessibleDescription(
      new RegExp(`^${echappe(ECRITURE)}\\s*Sensible\\s*${echappe(PHRASE_DU_NIVEAU.sensitive)}\\s*Écrit dans\\s*${echappe(String.raw`C:\Users\toi\Documents\pare-feu.csv`)}$`),
    )
    // La case n'est pas dans la description : son libellé et son aide sont lus une fois, quand elle prend le focus.
    const accord = screen.getByRole('checkbox', { name: CASE_SENSIBLE })
    expect(accord).toHaveAccessibleDescription(AIDE_CASE)
    // L'ordre (B-decisions 15 bis) : la commande, le niveau, la note du modèle, « Écrit dans », la case, l'explication, les boutons.
    const ordre = [
      fenetre.querySelector('pre[data-commande]'),
      within(fenetre).getByText('Sensible'),
      within(fenetre).getByText('Proposée par le modèle.'),
      within(fenetre).getByText('Écrit dans'),
      accord,
      within(fenetre).getByText('Pour garder l’état des trois profils.'),
      within(fenetre).getByRole('button', { name: 'Exécuter' }),
      within(fenetre).getByRole('button', { name: 'Annuler' }),
    ]
    for (let i = 1; i < ordre.length; i += 1) {
      const [a, b] = [ordre[i - 1], ordre[i]]
      if (!a || !b) throw new Error(`élément ${i} introuvable`)
      expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    expect(within(fenetre).getByText(String.raw`C:\Users\toi\Documents\pare-feu.csv`)).toBeInTheDocument()
    vue.unmount()
  })

  it('commande sensible : « Exécuter » éteint tant que la case est vide, l’accord part avec la case, elle repart vide à la réouverture', () => {
    vi.useFakeTimers()
    const onConfirm = vi.fn()
    const dialogue = (open: boolean) => <CommandConfirm preview={SENSIBLE} origine="toi" open={open} onConfirm={onConfirm} onCancel={rien} />
    const { rerender } = render(dialogue(true))
    premiereImage()
    act(() => vi.advanceTimersByTime(300))
    const executer = screen.getByRole('button', { name: 'Exécuter' })
    expect(executer).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: CASE_SENSIBLE }))
    expect(executer).toBeEnabled()
    fireEvent.click(executer)
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith(true)

    rerender(dialogue(false))
    rerender(dialogue(true))
    expect(screen.getByRole('checkbox', { name: CASE_SENSIBLE })).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Exécuter' })).toBeDisabled()
  })

  it('pendant l’exécution (busy) : la fenêtre reste, « Annuler » est inactif, l’indicateur est sur « Exécuter »', async () => {
    const user = userEvent.setup()
    const onCancel = vi.fn()
    render(<CommandConfirm preview={LECTURE} origine="toi" busy onConfirm={rien} onCancel={onCancel} />)
    await user.keyboard('{Escape}')
    expect(onCancel).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Exécuter' })).toHaveAttribute('aria-busy', 'true')
  })

  it('un refus n’a rien à confirmer : il ne passe pas par ici', () => {
    expect(aConfirmer(LECTURE)).toBe(true)
    expect(aConfirmer({ ...LECTURE, ticket: null, verdict: { ...LECTURE.verdict, level: 'denied' } })).toBe(false)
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

  it('un segment n’est jamais plus étroit que haut : 44 px au doigt, 32 à la souris (CD, arbitrage P2-P9 §4)', () => {
    const css = lire('composants/onglets.css').replace(/\/\*[\s\S]*?\*\//g, '')
    const segment = /(?:^|\})\s*\.segment \{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(segment).toMatch(/min-inline-size: var\(--ctl-m\);/)
    expect(segment).toMatch(/min-block-size: var\(--ctl-m\);/)
    // --ctl-m : 2 rem à la souris, 2,75 rem en étroit ou au doigt, par la seule règle de remappage.
    const echelles = lire('jetons/echelles.css').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(echelles).toMatch(/:root \{[^}]*--ctl-m: 2rem;/)
    expect(echelles).toMatch(/@media \(width < 37\.5rem\), \(pointer: coarse\) \{\s*:root \{[^}]*--ctl-m: 2\.75rem;/)
  })

  it('un panneau n’est un arrêt de tabulation que s’il n’a rien de focalisable (UX C15)', () => {
    const { container, rerender } = render(
      <TabPanel tabs="journal" id="texte" active>
        <p>Rien à focaliser.</p>
      </TabPanel>,
    )
    const panneau = container.querySelector('[role="tabpanel"]')
    expect(panneau).toHaveAttribute('tabindex', '0')
    rerender(
      <TabPanel tabs="journal" id="texte" active>
        <a href="#journal">Voir le journal</a>
      </TabPanel>,
    )
    expect(panneau).not.toHaveAttribute('tabindex')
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

  it('Range : la valeur est lue en mots (aria-valuetext) et affichée à côté, une seule fois pour le lecteur d’écran', () => {
    render(
      <Field label="Détail des réponses">
        <Range min={1} max={5} value={3} valueText="3 sur 5" onChange={rien} />
      </Field>,
    )
    expect(screen.getByRole('slider', { name: 'Détail des réponses' })).toHaveAttribute('aria-valuetext', '3 sur 5')
    expect(screen.getByText('3 sur 5')).toHaveAttribute('aria-hidden', 'true')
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
        <Issue kind="refusee" />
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
    expect(issueDeLaFin({ exitCode: 1, cancelled: false, timedOut: false })).toEqual({ kind: 'echec', mot: 'Échec, code 1' })
    expect(issueDeLaFin({ exitCode: null, cancelled: true, timedOut: false })).toEqual({ kind: 'neutre', mot: 'Annulée' })
    expect(issueDeLaFin({ exitCode: null, cancelled: false, timedOut: true })).toEqual({ kind: 'echec', mot: 'Délai dépassé' })
  })

  it('deux refus (UX C9) : la politique reste « Refusée » en rouge, ton refus d’une proposition est « Écartée par toi », neutre', () => {
    // Le serveur écrit `outcome: 'refused'` dans les deux cas : engine.ts (kind 'refusal') et brain.ts:163 (kind 'ai').
    const politique = issueDuJournal({ kind: 'refusal', outcome: 'refused' })
    const toi = issueDuJournal({ kind: 'ai', outcome: 'refused' })
    expect(politique).toEqual({ kind: 'refusee', mot: 'Refusée' })
    expect(toi).toEqual({ kind: 'neutre', mot: 'Écartée par toi' })
    if (!politique || !toi) throw new Error('une entrée refusée a toujours une issue')
    expect(TON_DE_L_ISSUE[politique.kind]).toBe('danger')
    expect(TON_DE_L_ISSUE[toi.kind]).toBe('eteint')
    // Le reste du journal de l'IA ne bouge pas.
    expect(issueDuJournal({ kind: 'ai', outcome: 'ok' })).toEqual({ kind: 'reussie', mot: 'Réussie' })
    expect(issueDuJournal({ kind: 'command', outcome: 'error' })).toEqual({ kind: 'echec', mot: 'Échec' })

    render(
      <p>
        <Issue {...politique} />
        <Issue {...toi} />
      </p>,
    )
    const rouge = screen.getByText('Refusée').closest('[data-issue]')
    const neutre = screen.getByText('Écartée par toi').closest('[data-issue]')
    expect(rouge).toHaveAttribute('data-issue', 'refusee')
    expect(rouge?.querySelector('svg.issue-icone')).not.toBeNull()
    expect(rouge?.querySelector('.issue-carre')).toBeNull()
    expect(neutre).toHaveAttribute('data-issue', 'neutre')
    expect(neutre?.querySelector('.issue-icone')).toBeNull()
    expect(neutre?.querySelector('.issue-carre')).not.toBeNull()

    // La couleur de la marque : le rouge plein pour « refusee », l'éteint pour « neutre » (niveau-issue.css).
    const css = lire('composants/niveau-issue.css')
    const teinte = (issue: string): string | undefined =>
      [...css.matchAll(/([^{}]+)\{\s*--issue-c:\s*var\((--[\w-]+)\)/g)].find(([, selecteur]) => selecteur?.includes(`[data-issue='${issue}']`))?.[2]
    expect(teinte('refusee')).toBe('--ton-danger-plein')
    expect(teinte('neutre')).toBe('--ton-eteint-plein')

    // Une proposition du modèle : `refused` est la politique, `denied` est toi (brain.ts:162 et 275).
    expect(ISSUE_DE_LA_PROPOSITION).toEqual({
      pending: { kind: 'a-toi', mot: 'À confirmer' },
      refused: { kind: 'refusee', mot: 'Refusée' },
      denied: { kind: 'neutre', mot: 'Écartée par toi' },
      running: { kind: 'en-cours', mot: 'En cours' },
      failed: { kind: 'echec', mot: 'Échec' },
      expired: { kind: 'neutre', mot: 'Expirée' },
    })
  })

  it('les mots des issues (CD, partie 4) : une capitale, « info » n’est pas une issue, « done » sans résultat est « Réussie »', () => {
    expect(Object.values(MOT_DE_L_ISSUE)).toEqual(['En cours', 'À confirmer', 'Réussie', 'Échec', 'Refusée', 'Annulée'])
    expect(issueDuJournal({ kind: 'settings', outcome: 'info' })).toBeNull()
    expect(issueDuJournal({ kind: 'command', outcome: 'cancelled' })).toEqual({ kind: 'neutre', mot: 'Annulée' })
    expect(issueDeLaProposition({ status: 'done' })).toEqual({ kind: 'reussie', mot: 'Réussie' })
    expect(issueDeLaProposition({ status: 'done', result: { exitCode: 2, cancelled: false, timedOut: false, durationMs: 40, truncated: false, output: '' } })).toEqual({
      kind: 'echec',
      mot: 'Échec, code 2',
    })
    expect(issueDeLaProposition({ status: 'denied' })).toEqual({ kind: 'neutre', mot: 'Écartée par toi' })
    const { container } = render(<Issue kind="reussie" detail="1,2 s" />)
    expect(container).toHaveTextContent(/^Réussie, 1,2 s$/)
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

  it('Ps : la commande se lit d’un seul tenant, une fois, dans les trois formes (recette de P3, 3.9)', () => {
    // Chrome lit chaque bloc en ligne (commande, paramètre, segment de chemin) à part, avec un espace entre deux : « C:\ Users\ ».
    // Le dessin est caché à l'arbre morceau par morceau, et la commande y est donnée une fois, entière (vu par CDP dans Chrome).
    const commande = String.raw`Set-Content -Path C:\Users\toi\Documents\essai.txt -Value ok`
    for (const as of ['ligne', 'bloc', 'commande'] as const) {
      const vue = render(
        <>
          <Ps as={as} id="cmd" code={commande} />
          <div role="group" aria-label="Témoin" aria-describedby="cmd" />
        </>,
      )
      const racine = vue.container.querySelector('#cmd') as HTMLElement
      // Le dessin garde la commande telle quelle.
      expect(dessin(racine), as).toBe(commande)
      // Hors du dessin caché, un seul texte : la commande entière, hors de la vue (.sr).
      const lus = textes(racine).filter((t) => !t.parentElement?.closest('[aria-hidden="true"]'))
      expect(lus.map((t) => t.textContent), as).toEqual([commande])
      const lu = racine.querySelector('.ps-lu')
      expect(lu, as).toHaveClass('sr')
      expect(lus[0]?.parentElement, as).toBe(lu)
      // Aucune enveloppe autour du dessin : aucune partie cachée ne porte la commande entière, une recherche par le texte trouve .ps-lu seul.
      expect([...racine.querySelectorAll('[aria-hidden="true"]')].filter((el) => el.textContent?.includes(commande)), as).toEqual([])
      expect(within(racine).getByText(commande), as).toBe(lu)
      // Ce qui la désigne la lit une fois, sans espace ajouté.
      expect(screen.getByRole('group', { name: 'Témoin' }), as).toHaveAccessibleDescription(commande)
      vue.unmount()
    }
    // Copier à la main la commande sélectionnée la donne une fois : le texte lu n'est pas sélectionnable.
    expect(lire('composants/code.css')).toMatch(/\.ps-lu\s*\{[^}]*user-select:\s*none/)
  })

  it('Ps : la commande à confirmer garde son texte exact, un chemin se coupe après ses barres', () => {
    const commande = String.raw`Get-ChildItem -Path C:\Users\toi\Documents -Recurse | Select-Object FullName`
    const { container } = render(<Ps as="commande" code={commande} />)
    const bloc = container.querySelector('pre.bloc-code[data-commande]')
    expect(dessin(bloc)).toBe(commande)
    expect(bloc?.querySelectorAll('wbr')).toHaveLength(3)
    expect(bloc?.querySelector('.k-cmd')?.textContent).toBe('Get-ChildItem')
    // Chaque segment du chemin est entier dans son span (RESP R10) : la ligne se coupe après une barre, jamais dans un nom.
    expect([...(bloc?.querySelectorAll('.chemin') ?? [])].map((s) => s.textContent)).toEqual(['C:\\', 'Users\\', 'toi\\', 'Documents'])
    // Les espaces restent hors des segments : la ligne peut toujours se couper à l'espace d'avant le chemin.
    const suite = textes(bloc as Element)
    const premier = suite.findIndex((t) => t.parentElement?.classList.contains('chemin'))
    expect(suite[premier - 1]?.textContent).toBe(' ')
    expect(suite[premier - 1]?.parentElement?.closest('.chemin')).toBeNull()
  })

  it('Ps : une virgule ou un point-virgule ne commence jamais une ligne (C-P3 §8)', () => {
    const commande = String.raw`Get-NetFirewallProfile | Select-Object Name, Enabled | Export-Csv C:\Users\toi\pare-feu.csv; Format-Table -AutoSize; Get-Date`
    const { container } = render(<Ps as="commande" code={commande} />)
    const bloc = container.querySelector('pre.bloc-code[data-commande]')
    // Le texte du dessin ne bouge pas : rien n'est ajouté.
    expect(dessin(bloc)).toBe(commande)
    const ponctuation = [...(bloc?.querySelectorAll('.k-op') ?? [])].filter((s) => s.textContent === ',' || s.textContent === ';')
    expect(ponctuation).toHaveLength(3)
    // Après un mot simple (« Name ») : la virgule est en ligne, la coupure n'a pas lieu devant elle.
    expect(ponctuation[0]?.parentElement?.tagName).toBe('CODE')
    expect(ponctuation[0]?.previousSibling?.textContent).toBe('Name')
    // Après un nom tenu entier (segment de chemin, paramètre), elle est dans son bloc et part avec lui.
    expect(ponctuation[1]?.parentElement).toHaveClass('chemin')
    expect(ponctuation[1]?.parentElement?.textContent).toBe('pare-feu.csv;')
    expect(ponctuation[2]?.parentElement).toHaveClass('k-param')
    expect(ponctuation[2]?.parentElement?.textContent).toBe('-AutoSize;')
  })
})

describe('messages et frise', () => {
  it('Empty : son action est un vrai bouton, ou un lien', () => {
    const onClick = vi.fn()
    const vue = render(<Empty action={{ label: 'Lancer un premier audit', onClick }}>Aucun audit pour l’instant.</Empty>)
    fireEvent.click(screen.getByRole('button', { name: 'Lancer un premier audit' }))
    expect(onClick).toHaveBeenCalledOnce()
    vue.unmount()
    render(<Empty action={{ label: 'Déclarer une cible', href: '#cibles' }}>Aucune cible déclarée.</Empty>)
    expect(screen.getByRole('link', { name: 'Déclarer une cible' })).toHaveAttribute('href', '#cibles')
  })

  it('Skeleton : la largeur du littéral attendu, en signes, caché aux lecteurs d’écran', () => {
    const { container } = render(<Skeleton signs={14} />)
    const barre = container.querySelector<HTMLElement>('.squelette')
    expect(barre?.style.inlineSize).toBe('14ch')
    expect(barre).toHaveAttribute('aria-hidden', 'true')
  })

  it('Meander : des clés entières, centrées à une cellule près, la marge de gauche en cellules entières (Visual F5)', () => {
    // Sans mesure (jsdom) : l'ancienne frise, répétée depuis la gauche.
    const vue = render(<Meander />)
    expect(vue.container.querySelector('svg')).toHaveAttribute('viewBox', '0 0 479 6')
    vue.unmount()
    // 300 × 18 px : des cellules de 3 px, 100 cellules. 12 clés de 8 (95 avec la dernière sans sa colonne vide), 5 de reste.
    const boite = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 300, height: 18 } as DOMRect)
    try {
      const { container } = render(<Meander />)
      const svg = container.querySelector('svg')
      expect(svg).toHaveAttribute('viewBox', '0 0 100 6')
      expect(svg?.querySelector('path')).toHaveAttribute('transform', 'translate(2 0)')
    } finally {
      boite.mockRestore()
    }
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
  it('en haut de la fenêtre, la pile réserve sa hauteur au défilement : le focus ne finit pas dessous (recette du QA)', () => {
    vi.useFakeTimers()
    const racine = document.documentElement
    const vue = render(
      <ToastProvider>
        <Pousse items={[['erreur', 'Ollama ne répond pas']]} />
        <Toasts />
      </ToastProvider>,
    )
    const pile = document.querySelector('.notifications') as HTMLElement
    // Le navigateur simulé ne fait pas de mise en page : la place de la pile est posée à la main, comme en étroit (sous la barre).
    Object.defineProperty(pile, 'offsetHeight', { configurable: true, value: 58 })
    pile.style.top = '64px'
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    expect(racine).toHaveAttribute('data-notifications-haut')
    expect(racine.style.getPropertyValue('--notifications-bas')).toBe('122px')

    // En large, la pile est ancrée en bas : rien n'est réservé en haut.
    pile.style.top = `${window.innerHeight - 74}px`
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    expect(racine).not.toHaveAttribute('data-notifications-haut')
    expect(racine.style.getPropertyValue('--notifications-bas')).toBe('')

    // De nouveau en haut, puis la dernière ligne part : la réserve part avec elle.
    pile.style.top = '64px'
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    expect(racine).toHaveAttribute('data-notifications-haut')
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Fermer la notification' }))
    act(() => vi.advanceTimersByTime(SECOURS_SORTIE_MS + 50))
    expect(document.querySelector('.notifications .notification')).toBeNull()
    expect(racine).not.toHaveAttribute('data-notifications-haut')

    pile.style.top = '64px'
    vue.unmount()
    expect(racine).not.toHaveAttribute('data-notifications-haut')
    expect(racine.style.getPropertyValue('--notifications-bas')).toBe('')
  })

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

  it('une erreur n’est jamais évincée par la file, et la pile des succès précède celle des erreurs dans le DOM (MVT 2 et 3)', () => {
    vi.useFakeTimers()
    const vue = render(
      <ToastProvider>
        <Pousse
          items={[
            ['erreur', 'Ollama ne répond pas'],
            ['ok', 'Un'],
            ['ok', 'Deux'],
            ['ok', 'Trois'],
            ['ok', 'Quatre'],
          ]}
        />
        <Toasts />
      </ToastProvider>,
    )
    // Quatre au plus : la plus ancienne qui n'est pas une erreur part, l'erreur reste.
    expect(within(screen.getByRole('alert')).getByText('Ollama ne répond pas')).toBeInTheDocument()
    expect(screen.queryByText('Un')).toBeNull()
    for (const titre of ['Deux', 'Trois', 'Quatre']) expect(within(screen.getByRole('status')).getByText(titre)).toBeInTheDocument()
    // Les succès d'abord, les erreurs contre le bord : un succès qui part ne déplace pas une erreur.
    expect(screen.getByRole('status').compareDocumentPosition(screen.getByRole('alert')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    vue.unmount()

    // Cinq erreurs : aucune ne part, ni par la file ni par le temps.
    render(
      <ToastProvider>
        <Pousse
          items={[
            ['erreur', 'E1'],
            ['erreur', 'E2'],
            ['erreur', 'E3'],
            ['erreur', 'E4'],
            ['erreur', 'E5'],
          ]}
        />
        <Toasts />
      </ToastProvider>,
    )
    act(() => vi.advanceTimersByTime(60_000))
    expect(within(screen.getByRole('alert')).getAllByText(/^E\d$/)).toHaveLength(5)
  })

  it('N1 : une fenêtre modale ouverte replie la pile en une ligne de compte, tout revient à la fermeture', async () => {
    const user = userEvent.setup()
    // Hors du composant : Pousse pousse à chaque nouvelle liste, et le banc se redessine à l'ouverture.
    const items: [tone: 'ok' | 'erreur', title: string][] = [
      ['erreur', 'Ollama ne répond pas'],
      ['erreur', 'Ollama ne répond toujours pas'],
      ['ok', 'Réglage enregistré'],
    ]
    function Banc() {
      const [open, setOpen] = useState(false)
      return (
        <ToastProvider>
          <Pousse items={items} />
          <Toasts />
          <button type="button" onClick={() => setOpen(true)}>
            Ouvrir
          </button>
          <ConfirmDialog title="Exécuter cette commande ?" confirmLabel="Exécuter" open={open} onConfirm={rien} onCancel={() => setOpen(false)}>
            <Ps as="commande" code="Get-Date" />
          </ConfirmDialog>
        </ToastProvider>
      )
    }
    render(<Banc />)
    const pile = document.querySelector('.notifications')
    expect(pile).not.toHaveAttribute('data-replie')
    expect(document.querySelector('.notifications-compte')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Ouvrir' }))
    expect(pile).toHaveAttribute('data-replie')
    expect(document.querySelector('.notifications-compte')).toHaveTextContent('2 erreurs et 1 notification en attente')
    // Repliées, les notifications restent dans leurs régions vivantes : une erreur qui arrive est annoncée.
    expect(within(screen.getByRole('alert')).getByText('Ollama ne répond toujours pas')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(pile).not.toHaveAttribute('data-replie')
    expect(document.querySelector('.notifications-compte')).toBeNull()
    expect(within(screen.getByRole('alert')).getAllByText(/^Ollama/)).toHaveLength(2)
  })

  /** La fenêtre basse simulée : jsdom ne mesure rien, `matchMedia` répond vrai à la seule requête de hauteur des feuilles. */
  const fenetreBasse = (): void => {
    const vraie = window.matchMedia
    vi.spyOn(window, 'matchMedia').mockImplementation((q: string) => ({ ...vraie(q), matches: q === '(height < 30rem)' }))
  }
  /** Les lignes de compte du document, et où chacune est : dans la pile, ou en tête du panneau d'une fenêtre (son titre). */
  const lignesDeCompte = (): string[] =>
    [...document.querySelectorAll('.notifications-compte')].map((l) => {
      const panneau = l.parentElement?.classList.contains('calque') ? l.parentElement : null
      const ou = panneau ? `panneau « ${panneau.querySelector('h2')?.textContent ?? ''} »${panneau.firstElementChild === l ? ', en tête' : ''}` : l.parentElement?.hasAttribute('data-notifications') ? 'pile' : 'ailleurs'
      return `${ou} : ${l.textContent ?? ''}`
    })

  it('en fenêtre basse, la ligne de compte entre en tête du panneau de la fenêtre du haut, la pile n’en a plus, ses régions vivantes ne changent pas (CD, arbitrage P5-P1 §2 ter)', async () => {
    fenetreBasse()
    const user = userEvent.setup()
    const items: [tone: 'ok' | 'erreur', title: string][] = [
      ['erreur', 'Export impossible'],
      ['erreur', 'Export impossible'],
      ['erreur', 'Export impossible'],
    ]
    function Banc() {
      const [declarer, setDeclarer] = useState(false)
      const [confirmer, setConfirmer] = useState(false)
      return (
        <ToastProvider>
          <Pousse items={items} />
          <Toasts />
          <button type="button" onClick={() => setDeclarer(true)}>
            Ouvrir
          </button>
          <Modal title="Déclarer une cible" open={declarer} onClose={() => setDeclarer(false)}>
            <button type="button" onClick={() => setConfirmer(true)}>
              Confirmer par-dessus
            </button>
          </Modal>
          <ConfirmDialog title="Exécuter cette commande ?" confirmLabel="Exécuter" open={confirmer} onConfirm={rien} onCancel={() => setConfirmer(false)}>
            <Ps as="commande" code="Get-Date" />
          </ConfirmDialog>
        </ToastProvider>
      )
    }
    render(<Banc />)
    const pile = document.querySelector('.notifications') as HTMLElement
    expect(lignesDeCompte()).toEqual([])

    await user.click(screen.getByRole('button', { name: 'Ouvrir' }))
    expect(pile).toHaveAttribute('data-replie')
    // Une seule ligne, en tête du panneau : la pile repliée n'en a pas, elle ne réserve donc rien (notification.css).
    expect(lignesDeCompte()).toEqual(['panneau « Déclarer une cible », en tête : 3 erreurs en attente'])
    expect(pile.querySelector(':scope > .notifications-compte')).toBeNull()
    // Les deux régions vivantes sont toujours dans la pile, avec les erreurs.
    expect(pile.querySelector('[role="status"]')).not.toBeNull()
    expect(within(pile.querySelector('[role="alert"]') as HTMLElement).getAllByText('Export impossible')).toHaveLength(3)

    // Une fenêtre par-dessus prend la ligne. Fermée, elle la rend à celle de dessous.
    await user.click(screen.getByRole('button', { name: 'Confirmer par-dessus' }))
    expect(lignesDeCompte()).toEqual(['panneau « Exécuter cette commande ? », en tête : 3 erreurs en attente'])
    await user.keyboard('{Escape}')
    expect(lignesDeCompte()).toEqual(['panneau « Déclarer une cible », en tête : 3 erreurs en attente'])

    // Fermée, tout revient comme avant : la pile dépliée, les trois erreurs à la vue, aucune ligne de compte.
    await user.keyboard('{Escape}')
    expect(pile).not.toHaveAttribute('data-replie')
    expect(lignesDeCompte()).toEqual([])
    expect(within(screen.getByRole('alert')).getAllByText('Export impossible')).toHaveLength(3)
  })

  it('hors fenêtre basse, la fenêtre modale et le volet gardent la ligne de compte dans la pile ; en fenêtre basse, le volet aussi', async () => {
    const user = userEvent.setup()
    function BancDeLaFenetre() {
      const [open, setOpen] = useState(false)
      return (
        <ToastProvider>
          <Pousse items={TROIS_ERREURS} />
          <Toasts />
          <button type="button" onClick={() => setOpen(true)}>
            Ouvrir
          </button>
          <ConfirmDialog title="Exécuter cette commande ?" confirmLabel="Exécuter" open={open} onConfirm={rien} onCancel={() => setOpen(false)}>
            <Ps as="commande" code="Get-Date" />
          </ConfirmDialog>
        </ToastProvider>
      )
    }
    const fenetre = render(<BancDeLaFenetre />)
    await user.click(screen.getByRole('button', { name: 'Ouvrir' }))
    expect(lignesDeCompte()).toEqual(['pile : 3 erreurs en attente'])
    await user.keyboard('{Escape}')
    fenetre.unmount()

    const vue = render(<BancDuTiroir />)
    await user.click(screen.getByRole('button', { name: 'Ouvrir le menu' }))
    expect(lignesDeCompte()).toEqual(['pile : 3 erreurs en attente'])
    await user.keyboard('{Escape}')
    vue.unmount()

    fenetreBasse()
    render(<BancDuTiroir />)
    await user.click(screen.getByRole('button', { name: 'Ouvrir le menu' }))
    expect(lignesDeCompte()).toEqual(['pile : 3 erreurs en attente'])
  })

  it('la réserve suit la ligne de compte de la pile, et la ligne en tête du panneau a son filet et ne se serre pas (CD, arbitrage P5-P1 §2 ter)', () => {
    const notification = lire('composants/notification.css').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(notification).toMatch(/:root:has\(\.notifications\[data-replie\] > \.notifications-compte\) \{\s*--reserve-notifications: calc\(var\(--rangee\) \+ 2px \+ var\(--esp-2\) \* 2\);/)
    // Aucune autre règle ne pose la réserve.
    expect(notification.match(/--reserve-notifications:/g)).toHaveLength(1)
    expect(notification).toMatch(/\.notifications\[data-replie\]:not\(:has\(> \.notifications-compte\)\) \{\s*border: 0;\s*background: none;\s*box-shadow: none;/)
    const enTete = notification.slice(notification.indexOf('@media (height < 30rem)'))
    expect(enTete).toMatch(/^@media \(height < 30rem\) \{\s*\.calque > \.notifications-compte \{\s*flex: none;\s*box-sizing: content-box;\s*border-block-end: 1px solid var\(--trait\);/)
    const calque = lire('composants/calque.css').replace(/\/\*[\s\S]*?\*\//g, '')
    const basse = calque.slice(calque.indexOf('@media (height < 30rem)'))
    expect(basse).toMatch(/\.calque \{\s*max-block-size: calc\(100dvh - var\(--reserve-notifications, 0px\)\);\s*overflow-y: auto;/)
  })

  /** Trois erreurs et un volet, comme le tiroir de la console en étroit (recette de P1, §2). */
  const TROIS_ERREURS: [tone: 'erreur', title: string][] = [
    ['erreur', 'Export impossible'],
    ['erreur', 'Export impossible'],
    ['erreur', 'Export impossible'],
  ]
  function BancDuTiroir() {
    const [open, setOpen] = useState(false)
    return (
      <ToastProvider>
        <Pousse items={TROIS_ERREURS} />
        <Toasts />
        <button type="button" onClick={() => setOpen(true)}>
          Ouvrir le menu
        </button>
        <Volet side="gauche" title="Menu" hideTitle closeLabel="Fermer le menu" open={open} onClose={() => setOpen(false)}>
          <a href="#console-journal">Journal</a>
        </Volet>
      </ToastProvider>
    )
  }

  it('un volet ouvert (le tiroir de la console) replie la pile comme une fenêtre : rien ne couvre sa navigation (recette de P1, §2)', async () => {
    const user = userEvent.setup()
    render(<BancDuTiroir />)
    const pile = document.querySelector('.notifications')
    expect(within(screen.getByRole('alert')).getAllByText('Export impossible')).toHaveLength(3)
    expect(pile).not.toHaveAttribute('data-replie')

    await user.click(screen.getByRole('button', { name: 'Ouvrir le menu' }))
    expect(pile).toHaveAttribute('data-replie')
    expect(document.querySelector('.notifications-compte')).toHaveTextContent('3 erreurs en attente')
    expect(within(screen.getByRole('alert')).getAllByText('Export impossible')).toHaveLength(3)

    await user.keyboard('{Escape}')
    expect(pile).not.toHaveAttribute('data-replie')
    expect(document.querySelector('.notifications-compte')).toBeNull()
  })

  it('repliée sous un calque, la pile garde sa réserve (la page ne bouge pas dessous), relue au dépli', async () => {
    const user = userEvent.setup()
    const racine = document.documentElement
    render(<BancDuTiroir />)
    const pile = document.querySelector('.notifications') as HTMLElement
    // Pas de mise en page simulée : la place de la pile est posée à la main, en haut, sous la barre.
    const hauteur = { value: 140 }
    Object.defineProperty(pile, 'offsetHeight', { configurable: true, get: () => hauteur.value })
    pile.style.top = '64px'
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    expect(racine.style.getPropertyValue('--notifications-bas')).toBe('204px')

    // Le tiroir s'ouvre : la pile se replie en une ligne, en haut de la fenêtre. La réserve ne change pas.
    await user.click(screen.getByRole('button', { name: 'Ouvrir le menu' }))
    hauteur.value = 42
    pile.style.top = '8px'
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    expect(racine).toHaveAttribute('data-notifications-haut')
    expect(racine.style.getPropertyValue('--notifications-bas')).toBe('204px')

    // Au dépli, elle est relue, même si la pièce a gardé sa taille.
    hauteur.value = 100
    pile.style.top = '64px'
    await user.keyboard('{Escape}')
    expect(racine.style.getPropertyValue('--notifications-bas')).toBe('164px')
  })

  it('les volets laissent sa place à la ligne de compte, et le contenu de la console commence sous la pile, à toutes les largeurs (recette de P1, §2 et §3.1 ; CD, arbitrage P5-P1 §1)', () => {
    const volet = lire('composants/volet.css')
    for (const cote of ['gauche', 'droite'])
      expect(volet).toMatch(new RegExp(`\\.volet\\[data-cote='${cote}'\\] \\{\\s*inset-block: var\\(--reserve-notifications, 0px\\) 0;`))
    expect(volet).toMatch(/\.volet\[data-cote='bas'\] \{[^}]*max-block-size: calc\(100dvh - max\(var\(--esp-7\), var\(--reserve-notifications, 0px\)\)\);/)
    const ossature = lire('console/ossature.css')
    // L'habillage collant dépend de la forme (rien en large, la barre haute en étroit). La réserve de la pile, elle, vaut pour
    // les deux formes : aucune règle de la pile ne nomme une forme.
    expect(ossature).toMatch(/\.ossature \{\s*--ossature-habillage: 0px;\s*--ossature-barre: var\(--ossature-habillage\);/)
    expect(ossature).toMatch(/\.ossature\[data-forme='etroite'\] \{\s*--ossature-habillage: var\(--barre-h\);\s*\}/)
    expect(ossature).toMatch(
      /:root\[data-notifications-haut\] \.ossature \{\s*--ossature-pile: max\(0px, var\(--notifications-bas\) \+ var\(--esp-2\) - var\(--ossature-habillage\)\);\s*--ossature-barre: calc\(var\(--ossature-habillage\) \+ var\(--ossature-pile\)\);/,
    )
    expect(ossature).toMatch(/:root\[data-notifications-haut\] \.ossature > \.ossature-contenu \{\s*padding-block-start: var\(--ossature-pile\);/)
    expect(ossature).not.toMatch(/\[data-notifications-haut\][^{]*data-forme/)
    // Les pages « application » et ce qui colle sous la barre lisent --ossature-barre : la pile y est comptée.
    for (const [feuille, regle] of [
      ['console/terminal.css', 'block-size: calc(100dvh - var(--ossature-barre, 0px));'],
      ['console/cerveau.css', 'block-size: calc(100dvh - var(--ossature-barre, 0px));'],
      ['console/journal.css', 'inset-block-start: var(--ossature-barre);'],
      ['console/reglages.css', 'inset-block-start: var(--ossature-barre);'],
    ] as const)
      expect(lire(feuille), feuille).toContain(regle)
  })

  it('la pile est en haut à droite à toutes les largeurs : aucune requête de largeur ne la déplace (CD, arbitrage P5-P1 §1)', () => {
    const css = lire('composants/notification.css').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).not.toMatch(/@media[^{]*width/)
    const piece = /(?:^|\})\s*\.notifications \{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(piece).toMatch(/inset-inline-end: var\(--esp-4\);/)
    expect(piece).toMatch(/inset-block: var\(--notifications-haut, var\(--esp-4\)\) auto;/)
    expect(piece).toMatch(/flex-direction: column;/)
    expect(piece).not.toMatch(/inset-block-end/)
    // Le filet entre les deux piles est au-dessus de celle des autres notifications, qui suit les erreurs dans l'axe.
    expect(css).toMatch(/\.notifications-pile\[role='status'\]:not\(:empty\):has\(\+ \.notifications-pile:not\(:empty\)\) \{\s*border-block-start: 1px solid var\(--trait\);\s*\}/)
  })

  it('dans la fenêtre basse, le corps d’un dialogue perd sa marge basse : le pied ferme le panneau (CD, arbitrage P5-P1 §2 bis)', () => {
    const css = lire('composants/calque.css').replace(/\/\*[\s\S]*?\*\//g, '')
    const basse = css.slice(css.indexOf('@media (height < 30rem)'))
    expect(basse).toMatch(/^@media \(height < 30rem\) \{[\s\S]*?\.calque-corps \{\s*overflow: visible;\s*padding-block-end: 0;\s*\}/)
    // Le pied se serre seulement si son contenu le demande (« Déclarer une cible », voie B du Responsive).
    expect(basse).toMatch(/^@media \(height < 30rem\) \{[\s\S]*?\.calque-pied:has\(> \[data-pied-serre\]\) \{\s*padding-block: var\(--esp-2\) max\(var\(--esp-2\), env\(safe-area-inset-bottom\)\);\s*\}/)
    expect(css.slice(0, css.indexOf('@media (height < 30rem)'))).not.toContain('data-pied-serre')
    // Ailleurs, la marge basse reste : la règle de base garde ses trois valeurs.
    expect(css).toMatch(/\n\.calque-corps \{[^}]*padding: var\(--esp-2\) var\(--esp-5\) var\(--esp-5\);/)
  })

  it('fermer une notification au clavier : le focus passe à la suivante, puis revient d’où il venait (UX C12)', async () => {
    const user = userEvent.setup()
    render(
      <ToastProvider>
        <button type="button">Avant</button>
        <Pousse
          items={[
            ['erreur', 'E1'],
            ['erreur', 'E2'],
          ]}
        />
        <Toasts />
      </ToastProvider>,
    )
    const avant = screen.getByRole('button', { name: 'Avant' })
    await user.click(avant)
    // #calques précède la page dans le DOM : la pile est derrière « Avant » dans l'ordre de tabulation.
    await user.tab({ shift: true })
    await user.tab({ shift: true })
    const croix = () => within(screen.getByRole('alert')).getAllByRole('button', { name: 'Fermer la notification' })
    expect(croix()[0]).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(screen.queryByText('E1')).toBeNull()
    expect(croix()).toHaveLength(1)
    expect(croix()[0]).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(screen.queryByText('E2')).toBeNull()
    expect(avant).toHaveFocus()
  })

  it('N1 : le texte du compte', () => {
    expect(texteDuCompte(1, 0)).toBe('1 erreur en attente')
    expect(texteDuCompte(5, 0)).toBe('5 erreurs en attente')
    expect(texteDuCompte(2, 1)).toBe('2 erreurs et 1 notification en attente')
    expect(texteDuCompte(1, 1)).toBe('1 erreur et 1 notification en attente')
    expect(texteDuCompte(2, 2)).toBe('2 erreurs et 2 notifications en attente')
    expect(texteDuCompte(1, 3)).toBe('1 erreur et 3 notifications en attente')
    expect(texteDuCompte(0, 1)).toBe('1 notification en attente')
    expect(texteDuCompte(0, 2)).toBe('2 notifications en attente')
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
