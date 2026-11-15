/**
 * Ce que le modèle relit avant de répondre : quelles pages lire après une recherche, et quels passages du savoir lui donner.
 *
 * Après une recherche, les passages viennent d'abord des pages lues à l'instant (numérotées comme leur source), puis du
 * savoir déjà retenu quand il colle à la requête (numéros à la suite des sources). Sans recherche, le rappel ne donne des
 * passages que s'ils contiennent l'essentiel des mots de la question.
 *
 * Budget : num_ctx vaut 8192 tokens, donc 6 passages au plus, 1 200 caractères chacun, 6 000 en tout.
 */
import type { KnowledgeExtract, WebSource } from '../../shared/types.ts'
import { type Hit, type Savoir, queryTerms } from './base.ts'

export const READ_PAGES = 3
export const MAX_EXTRACTS = 6
export const EXTRACT_CHARS = 1200
export const EXTRACTS_TOTAL = 6000
/** Temps laissé à la lecture des pages, toutes en même temps, avant de répondre avec ce qui est arrivé. */
export const READ_BUDGET_MS = 15_000

/** Sites qui ne montrent leur texte qu'avec JavaScript ou derrière un compte : pas la peine de les télécharger. */
const UNREADABLE_HOST = /(^|\.)(youtube\.com|youtu\.be|x\.com|twitter\.com|facebook\.com|instagram\.com|tiktok\.com|linkedin\.com)$/i
const NOT_TEXT = /\.(pdf|docx?|xlsx?|pptx?|odt|zip|rar|7z|exe|msi|mp3|mp4|avi|mkv|jpe?g|png|gif|webp)$/i

/** Les premières sources qui ont une chance d'être lisibles : pages web, hors vidéos, réseaux sociaux et fichiers. */
export function pagesToRead(sources: readonly WebSource[], count = READ_PAGES): WebSource[] {
  const picked: WebSource[] = []
  for (const s of sources) {
    let url: URL
    try {
      url = new URL(s.url)
    } catch {
      continue
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') continue
    if (UNREADABLE_HOST.test(url.hostname) || NOT_TEXT.test(url.pathname)) continue
    if (picked.some((p) => p.url === s.url)) continue
    picked.push(s)
    if (picked.length >= count) break
  }
  return picked
}

/** Coupe un passage à max caractères, à la fin d'une phrase ou d'un mot. */
export function cutPassage(text: string, max = EXTRACT_CHARS): string {
  const clean = text.trim()
  if (clean.length <= max) return clean
  const head = clean.slice(0, max)
  const sentence = Math.max(head.lastIndexOf('. '), head.lastIndexOf('.\n'), head.lastIndexOf('? '), head.lastIndexOf('! '))
  if (sentence > max * 0.6) return head.slice(0, sentence + 1)
  const space = head.lastIndexOf(' ')
  return `${head.slice(0, space > max * 0.6 ? space : max)} […]`
}

interface Candidate {
  hit: Hit
  n: number
  fresh: boolean
}

/** Prend les passages dans l'ordre de priorité, dans le budget, puis les range par numéro et par position dans la page. */
function fill(candidates: readonly Candidate[]): KnowledgeExtract[] {
  const kept: (KnowledgeExtract & { ord: number })[] = []
  let total = 0
  for (const c of candidates) {
    if (kept.length >= MAX_EXTRACTS) break
    if (kept.some((k) => k.pageId === c.hit.pageId && k.ord === c.hit.ord)) continue
    const room = Math.min(EXTRACT_CHARS, EXTRACTS_TOTAL - total)
    if (room < 300) break
    const text = cutPassage(c.hit.text, room)
    total += text.length
    kept.push({ n: c.n, pageId: c.hit.pageId, url: c.hit.url, title: c.hit.title, host: c.hit.host, learnedAt: c.hit.learnedAt, fresh: c.fresh, text, ord: c.hit.ord })
  }
  return kept.sort((a, b) => a.n - b.n || a.ord - b.ord).map(({ ord: _ord, ...extract }) => extract)
}

/** Une page de la recherche, retenue dans le savoir : son numéro de source et si elle vient d'être lue. */
export interface ReadSource {
  n: number
  pageId: string
  fresh: boolean
}

/**
 * Les passages donnés au modèle après une recherche. question : la demande et la requête, pour choisir dans les pages lues ;
 * query : la requête seule, plus nette, pour chercher dans le savoir plus ancien ; next : premier numéro libre après les sources.
 */
export function searchExtracts(savoir: Savoir, read: readonly ReadSource[], question: string, query: string, next: number): KnowledgeExtract[] {
  const best: Candidate[] = []
  const openings: Candidate[] = []
  const second: Candidate[] = []
  const minFound = Math.min(2, queryTerms(question).length)
  for (const page of read) {
    const hits = savoir.search(question, { only: [page.pageId], perPage: 2, limit: 2, minFound })
    // Le début de la page compte toujours : le moteur l'a classée sur son titre et son haut de page, où la réponse se
    // trouve souvent (la liste des versions de python.org, le chapeau d'un article), même sans les mots de la question.
    const [start] = savoir.opening(page.pageId, 1)
    const [first, next2] = hits
    if (first) best.push({ hit: first, n: page.n, fresh: page.fresh })
    if (start && start.ord !== first?.ord) (first ? openings : best).push({ hit: start, n: page.n, fresh: page.fresh })
    if (next2) second.push({ hit: next2, n: page.n, fresh: page.fresh })
  }
  const terms = queryTerms(query)
  const older: Candidate[] = []
  if (terms.length > 0) {
    const hits = savoir.search(query, { except: read.map((p) => p.pageId), minRatio: 0.5, minFound: Math.min(2, terms.length), perPage: 1, limit: 2 })
    for (const hit of hits) older.push({ hit, n: next++, fresh: false })
  }
  const extracts = fill([...best, ...older, ...openings, ...second])
  savoir.used(extracts.map((e) => e.pageId))
  return extracts
}

/**
 * Rappel sans recherche web : des passages seulement s'ils couvrent au moins 60 % des mots de la question, et deux mots
 * au moins quand elle en a deux. Numérotés de 1 à n, une page par numéro.
 */
export function recallExtracts(savoir: Savoir, question: string): KnowledgeExtract[] {
  const terms = queryTerms(question)
  if (terms.length === 0) return []
  const hits = savoir.search(question, { minRatio: 0.6, minFound: Math.min(2, terms.length), perPage: 2, limit: 4 })
  const numbers = new Map<string, number>()
  const candidates = hits.map((hit): Candidate => {
    if (!numbers.has(hit.pageId)) numbers.set(hit.pageId, numbers.size + 1)
    return { hit, n: numbers.get(hit.pageId) ?? 1, fresh: false }
  })
  const extracts = fill(candidates)
  savoir.used(extracts.map((e) => e.pageId))
  return extracts
}
