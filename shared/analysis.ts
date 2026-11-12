/** Résultat de l'analyse d'une commande par le parseur de PowerShell (sans exécution). */
import { z } from 'zod'

/** Élément d'une commande : paramètre, constante, expression… */
export interface Element {
  /** p paramètre · s chaîne constante · n nombre · x chaîne avec variables · b bloc de script
   *  v variable · h table de hachage · l liste · e autre expression */
  k: 'p' | 's' | 'n' | 'x' | 'b' | 'v' | 'h' | 'l' | 'e'
  n?: string
  v?: string
  t?: string
  /** Mot nu (sans guillemets). */
  bare?: boolean
  /** Variable éclatée (@params). */
  splat?: boolean
  a?: Element
  i?: Element[]
}

const element: z.ZodType<Element> = z.lazy(() =>
  z.object({
    k: z.enum(['p', 's', 'n', 'x', 'b', 'v', 'h', 'l', 'e']),
    n: z.string().nullish().transform((v) => v ?? undefined),
    v: z.string().nullish().transform((v) => v ?? undefined),
    t: z.string().nullish().transform((v) => v ?? undefined),
    bare: z.boolean().optional(),
    splat: z.boolean().optional(),
    a: element.optional(),
    i: z.array(element).optional(),
  }),
)

const list = <T extends z.ZodTypeAny>(item: T) => z.array(item).nullish().transform((v) => v ?? [])

const analyzedCommand = z.object({
  name: z.string().nullable(),
  resolved: z.string().nullable(),
  kind: z.string(),
  source: z.string().nullable(),
  module: z.string().nullable(),
  alias: z.boolean().default(false),
  op: z.string(),
  text: z.string(),
  /** Éléments bruts, dans l'ordre (utile pour les applications natives). */
  elements: list(element),
  /** Paramètres liés par le lieur statique de PowerShell : noms complets, positions résolues. */
  bound: list(z.object({ name: z.string(), el: element.nullable() })),
  bindErrors: list(z.string()),
})

export const analysisSchema = z.object({
  ok: z.boolean(),
  errors: list(z.string()),
  nodes: list(z.string()),
  commands: list(analyzedCommand),
  members: list(z.object({ member: z.string().nullable(), call: z.boolean(), static: z.boolean(), type: z.string().nullable() })),
  types: list(z.string()),
  redirections: list(z.object({ target: element, append: z.boolean(), stream: z.string() })),
  variables: list(z.object({ name: z.string(), drive: z.string().nullable(), assigned: z.boolean().default(false), splat: z.boolean().default(false) })),
  /** Affectations dont la cible n'est pas une simple variable : propriété ($x.P = …) ou élément ($x[0] = …). */
  assignTargets: list(z.string()),
})

export type Analysis = z.infer<typeof analysisSchema>
export type AnalyzedCommand = Analysis['commands'][number]
