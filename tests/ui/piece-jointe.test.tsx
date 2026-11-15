/**
 * Composeur du Cerveau : un collage trop long devient une pièce jointe (comme ChatGPT), pas un mur de texte dans le champ.
 * On peut la retirer, l'ouvrir pour la relire, et elle part avec le message ; l'historique la montre dans la bulle « Toi ».
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatMessage, PromptAttachment } from '@shared/types.ts'
import App from '@/App.tsx'
import { type Call, fakeApi, ndjson } from './fakeApi.ts'

const MODELE = 'promethee:latest'
const AT = '2026-11-15T10:00:00.000Z'
const LONG = 'Ligne de log numéro X avec un détail. '.repeat(80) // ~3000 caractères, au-dessus du seuil

const userMsg = (body: { text?: string; attachments?: PromptAttachment[] }): ChatMessage => ({ id: 'u1', role: 'user', content: body.text ?? '', at: AT, ...(body.attachments ? { attachments: body.attachments } : {}) })
const routes = (onSend: (c: Call) => Response) => ({
  'GET /api/brain/conversations': { conversations: [] },
  'GET /api/tui/sessions': { sessions: [] },
  'POST /api/brain/conversations': { id: 'c1', title: '', model: MODELE, createdAt: AT, updatedAt: AT, messages: [] },
  'POST /api/brain/conversations/c1/send': onSend,
})
const echo = (c: Call): Response => ndjson([{ type: 'message', message: userMsg(c.body as { text?: string; attachments?: PromptAttachment[] }) }, { type: 'message', message: { id: 'a1', role: 'assistant', content: 'Bien reçu.', at: AT, model: MODELE } }, { type: 'done' }])

async function champ(): Promise<HTMLElement> {
  const c = await screen.findByRole('textbox', { name: 'Message pour Prométhée' })
  await waitFor(() => expect(c).toBeEnabled())
  return c
}

beforeEach(() => {
  window.location.hash = '#console-ia'
})
afterEach(() => vi.unstubAllGlobals())

describe('Composeur : pièce jointe sur collage long', () => {
  it('un collage trop long devient une pièce jointe, le champ reste vide', async () => {
    fakeApi(routes(echo))
    render(<App />)
    const user = userEvent.setup()
    const saisie = await champ()
    await user.click(saisie)
    await user.paste(LONG)

    expect((saisie as HTMLTextAreaElement).value).toBe('')
    const piece = await screen.findByRole('button', { name: /Voir Texte collé\.txt/ })
    expect(piece).toHaveTextContent('Texte collé.txt')
    expect(piece).toHaveTextContent('caractères')
    // Un second collage long : « Texte collé 2.txt »
    await user.paste(LONG)
    expect(await screen.findByRole('button', { name: /Voir Texte collé 2\.txt/ })).toBeInTheDocument()
  })

  it('un collage court reste du texte normal dans le champ', async () => {
    fakeApi(routes(echo))
    render(<App />)
    const user = userEvent.setup()
    const saisie = await champ()
    await user.click(saisie)
    await user.paste('juste une question courte')
    expect((saisie as HTMLTextAreaElement).value).toBe('juste une question courte')
    expect(screen.queryByRole('button', { name: /Voir Texte collé/ })).toBeNull()
  })

  it('on peut retirer la pièce jointe et l’ouvrir pour la relire', async () => {
    fakeApi(routes(echo))
    render(<App />)
    const user = userEvent.setup()
    await user.click(await champ())
    await user.paste(LONG)
    const piece = await screen.findByRole('button', { name: /Voir Texte collé\.txt/ })

    await user.click(piece)
    const dialogue = await screen.findByRole('dialog')
    expect(dialogue).toHaveTextContent('Ligne de log numéro X')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    await user.click(screen.getByRole('button', { name: 'Retirer Texte collé.txt' }))
    expect(screen.queryByRole('button', { name: /Voir Texte collé\.txt/ })).toBeNull()
  })

  it('la pièce jointe part avec le message et s’affiche dans la bulle « Toi »', async () => {
    const { calls } = fakeApi(routes(echo))
    render(<App />)
    const user = userEvent.setup()
    const saisie = await champ()
    await user.click(saisie)
    await user.paste(LONG)
    await user.type(saisie, 'analyse ce log')
    await user.click(screen.getByRole('button', { name: 'Envoyer' }))

    await waitFor(() => expect(calls.some((c) => c.path === '/api/brain/conversations/c1/send')).toBe(true))
    const body = calls.find((c) => c.path === '/api/brain/conversations/c1/send')?.body as { text: string; attachments: PromptAttachment[] }
    expect(body.text).toBe('analyse ce log')
    expect(body.attachments).toEqual([{ name: 'Texte collé.txt', text: LONG }])

    // Le champ est vidé, et la bulle « Toi » montre le texte et la pièce
    expect((saisie as HTMLTextAreaElement).value).toBe('')
    const tour = (await screen.findByText('analyse ce log')).closest('[data-qui="toi"]') as HTMLElement
    expect(within(tour).getByRole('button', { name: /Voir Texte collé\.txt/ })).toBeInTheDocument()
    expect(within(tour).queryByRole('button', { name: /^Retirer/ })).toBeNull()
  })

  it('une pièce jointe seule, sans texte, suffit pour envoyer', async () => {
    const { calls } = fakeApi(routes(echo))
    render(<App />)
    const user = userEvent.setup()
    await user.click(await champ())
    await user.paste(LONG)
    const envoyer = screen.getByRole('button', { name: 'Envoyer' })
    expect(envoyer).toBeEnabled()
    await user.click(envoyer)
    await waitFor(() => expect(calls.some((c) => c.path === '/api/brain/conversations/c1/send')).toBe(true))
    const body = calls.find((c) => c.path === '/api/brain/conversations/c1/send')?.body as { text: string; attachments: PromptAttachment[] }
    expect(body.text).toBe('')
    expect(body.attachments).toEqual([{ name: 'Texte collé.txt', text: LONG }])
  })
})
