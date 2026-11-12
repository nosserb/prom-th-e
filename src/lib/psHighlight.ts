/** Coloration syntaxique de PowerShell : un découpage simple, suffisant pour lire une commande d'un coup d'œil. */

export type TokenKind = 'cmd' | 'param' | 'str' | 'var' | 'num' | 'op' | 'com' | 'mot' | 'type' | 'txt'

export interface Token {
  kind: TokenKind
  text: string
}

const KEYWORDS = new Set(['if', 'else', 'elseif', 'foreach', 'for', 'while', 'do', 'until', 'switch', 'try', 'catch', 'finally', 'return', 'break', 'continue', 'function', 'param', 'in', 'throw', 'exit'])

const RULES: readonly (readonly [TokenKind, RegExp])[] = [
  ['com', /^#[^\n]*/],
  ['str', /^'(?:[^']|'')*'?/],
  ['str', /^"(?:[^"`]|`.|"")*"?/],
  ['var', /^\$(?:\{[^}]*\}?|[\w:?]+)/],
  ['type', /^\[[\w.[\], ]+\]/],
  ['param', /^-{1,2}[A-Za-z][\w-]*/],
  ['num', /^\d+(?:\.\d+)?(?:[kmgt]b)?\b/i],
  // La barre oblique n'est pas un opérateur ici : elle ouvre les options des outils Windows (/all).
  ['op', /^(?:\|\||&&|[|;=(){}<>,&!+*%@]|\.\.)/],
  ['txt', /^\s+/],
  ['txt', /^[^\s|;=(){}<>,&'"$#[\]]+/],
  ['txt', /^./],
]

const OPENS_COMMAND = /^(?:\||;|\{|\(|&|&&|\|\||=)$/

export function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  let rest = source
  /** Vrai quand le prochain mot est en position de commande (début, après | ; { ( &). */
  let commandPosition = true
  while (rest.length > 0) {
    let matched = false
    for (const [kind, pattern] of RULES) {
      const m = pattern.exec(rest)
      if (!m || m[0].length === 0) continue
      const text = m[0]
      let finalKind: TokenKind = kind
      if (kind === 'txt' && text.trim() !== '') {
        if (KEYWORDS.has(text.toLowerCase())) finalKind = 'mot'
        else if (commandPosition || /^[A-Za-z]+-[A-Za-z]+$/.test(text)) finalKind = 'cmd'
      }
      if (text.includes('\n')) commandPosition = true
      else if (text.trim() !== '') commandPosition = (kind === 'op' && OPENS_COMMAND.test(text)) || finalKind === 'mot'
      tokens.push({ kind: finalKind, text })
      rest = rest.slice(text.length)
      matched = true
      break
    }
    if (!matched) {
      tokens.push({ kind: 'txt', text: rest.charAt(0) })
      rest = rest.slice(1)
    }
  }
  return tokens
}
