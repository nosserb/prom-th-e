/** Validation des données reçues par le serveur (zod). Les types d'entrée en sont déduits. */
import { z } from 'zod'
import { fr } from 'zod/locales'

// Messages de validation en français.
z.config(fr())

export const MAX_COMMAND_LENGTH = 4000

const command = z
  .string()
  .min(1, 'La commande est vide.')
  .max(MAX_COMMAND_LENGTH, `La commande dépasse ${MAX_COMMAND_LENGTH} caractères.`)
  .refine((s) => !s.includes('\0'), 'La commande contient un caractère nul.')

export const previewInput = z.object({ command, cwd: z.string().min(1).max(400).optional() })
export const runInput = z.object({
  ticket: z.string().regex(/^[a-f0-9]{32}$/),
  /** La confirmation humaine est obligatoire : le serveur refuse toute autre valeur. */
  confirm: z.literal(true),
  /** Deuxième geste exigé pour une commande sensible. */
  acknowledge: z.boolean().optional(),
  /** « auto » : commande de lecture tapée dans le terminal quand le réglage le permet. */
  confirmation: z.enum(['human', 'auto']).default('human'),
})
export const cancelInput = z.object({ execId: z.string().regex(/^[a-f0-9]{16}$/) })
export const cwdInput = z.object({ from: z.string().min(1).max(400), to: z.string().min(1).max(400) })

const host = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(253)
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$|^[0-9a-f:]+$/, 'Nom d’hôte ou adresse IP invalide.')

export const scopeInput = z.object({
  host,
  note: z.string().trim().max(200).default(''),
  includeSubdomains: z.boolean().default(false),
  /** Attestation obligatoire : la cible t'appartient ou tu as une autorisation écrite. */
  attest: z.literal(true),
})

export const moduleId = z.enum(['surface', 'ports', 'headers', 'tls', 'web', 'exposure', 'config', 'files'])
export const auditInput = z.object({
  module: moduleId,
  input: z.record(z.string(), z.string().max(2000)).default({}),
  confirm: z.literal(true),
})

const customCommand = z.object({
  name: z.string().trim().regex(/^[A-Za-z][\w.-]{0,63}$/, 'Nom de commande invalide.'),
  level: z.enum(['read', 'sensitive']),
})

export const settingsPatch = z
  .object({
    model: z.string().max(200).nullable(),
    engine: z
      .object({
        timeoutSec: z.number().int().min(5).max(300),
        constrainedLanguage: z.boolean(),
        confirmRead: z.boolean(),
        roots: z.array(z.string().min(2).max(400)).min(1).max(12),
      })
      .partial(),
    allowlist: z
      .object({ custom: z.array(customCommand).max(60), unlocked: z.array(z.string().max(64)).max(60) })
      .partial(),
    policy: z.enum(['stricte', 'souple']),
    ollama: z
      .object({
        baseUrl: z.string().url().max(200).refine((u) => /^https?:\/\//i.test(u), 'URL http(s) attendue.'),
        replyTimeoutSec: z.number().int().min(10).max(900),
      })
      .partial(),
    // L'adresse de SearXNG reste sur cette machine : le serveur ne s'en sert pas pour joindre un autre hôte.
    search: z
      .object({
        enabled: z.boolean(),
        url: z.string().url().max(200).refine((u) => /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?\/?$/i.test(u), 'Adresse locale attendue, par exemple http://127.0.0.1:8888.'),
        learn: z.boolean(),
      })
      .partial(),
    fullCyber: z.boolean(),
    autoRun: z.boolean(),
  })
  .partial()

/** Caractères au plus dans un message, texte tapé et pièces jointes réunis. Le petit modèle local n'en lit pas davantage. */
export const MAX_MESSAGE_CHARS = 16000
const promptAttachment = z.object({
  name: z.string().trim().min(1).max(120),
  text: z.string().min(1).max(MAX_MESSAGE_CHARS),
})
export const sendInput = z
  .object({
    text: z.string().max(MAX_MESSAGE_CHARS).default(''),
    /** De longs textes collés, rangés hors du champ de saisie. Leur contenu est donné au modèle à la suite du texte tapé. */
    attachments: z.array(promptAttachment).max(6).optional(),
  })
  .refine((d) => d.text.trim().length > 0 || (d.attachments?.length ?? 0) > 0, { error: 'Message vide.' })
  .refine((d) => d.text.length + (d.attachments?.reduce((n, a) => n + a.text.length, 0) ?? 0) <= MAX_MESSAGE_CHARS, {
    error: `Le message dépasse ${MAX_MESSAGE_CHARS} caractères.`,
  })
export const decisionInput = z.object({
  proposalId: z.string().regex(/^[a-f0-9]{16}$/),
  decision: z.enum(['approve', 'deny']),
  acknowledge: z.boolean().optional(),
})
export const newConversationInput = z.object({ model: z.string().max(200).optional() })

export type PreviewInput = z.infer<typeof previewInput>
export type RunInput = z.infer<typeof runInput>
export type ScopeInput = z.infer<typeof scopeInput>
export type AuditInput = z.infer<typeof auditInput>
export type SettingsPatch = z.infer<typeof settingsPatch>
export type DecisionInput = z.infer<typeof decisionInput>

/** Ouvrir ou fermer l'accès depuis le téléphone (depuis le PC seulement). */
export const phoneToggleInput = z.object({ active: z.boolean() }).strict()
/** Le code d'appairage tapé ou scanné sur le téléphone. */
export const pairInput = z.object({ code: z.string().min(1).max(32) }).strict()
