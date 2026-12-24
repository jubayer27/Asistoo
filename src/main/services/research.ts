import { createHash, randomUUID } from 'node:crypto'
import { parseDocument, DomUtils } from 'htmlparser2'
import { z } from 'zod'
import type { Ai } from './ai'
import { plain, readArticle, type Web } from './web'

/** Free search that needs no account. It sees the words that are searched for and the internet address. DuckDuckGo allows its plain page to be read; Wikipedia has an open interface. */
export const SEARCH = { pages: 'https://html.duckduckgo.com/html/', wiki: 'https://en.wikipedia.org/w/api.php' }
export interface Hit { title: string; url: string; text: string }
export interface Source { n: number; title: string; url: string; text: string }
export interface Finding { text: string; sources: Source[] }
interface Watch { id: string; url: string; title: string; words: string; seen: string[]; at: number }

const { getElementsByTagName: all, textContent } = DomUtils
/** Reads the results from the search page, without the advertisements. */
export function readHits(html: string): Hit[] {
  const out: Hit[] = []
  for (const box of all('div', parseDocument(html).children, true).filter((e) => /\bresult\b/.test(e.attribs.class ?? '') && !/result--ad/.test(e.attribs.class ?? ''))) {
    const links = all('a', box.children, true), a = links.find((x) => /\bresult__a\b/.test(x.attribs.class ?? '')), words = links.find((x) => /\bresult__snippet\b/.test(x.attribs.class ?? ''))
    if (!a?.attribs.href) continue
    try {
      const at = new URL(a.attribs.href, 'https://duckduckgo.com'), url = new URL(at.searchParams.get('uddg') ?? at.href)
      if (/^https?:$/.test(url.protocol) && !/(^|\.)duckduckgo\.com$/.test(url.hostname) && !out.some((x) => x.url === url.href)) out.push({ title: plain(textContent(a)).slice(0, 200), url: url.href, text: words ? plain(textContent(words)).slice(0, 400) : '' })
    } catch { /* not an address */ }
  }
  return out
}
const LITTLE = new Set('the a an and or of for to in on at is are was were do does did i my me need what which who when where how many much best with from about can should would please tell find compare between by that this it its you your'.split(' '))
const roots = (s: string) => [...new Set(s.toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => w.length > 2 && !LITTLE.has(w)).map((w) => w.replace(/(?:ies|es|s)$/, '').slice(0, 7)))]
/** The parts of a page that have to do with the question, in their order. */
/** Pages often use another word than the question. */
const SAME: [RegExp, string][] = [[/how many people|inhabitants/i, 'population'], [/how (?:much|expensive)|costs?\b|price|fees?\b/i, 'fee cost price tuition'], [/documents?|need to|requirements?/i, 'required requirement document'], [/how old|born/i, 'born age'], [/when|deadline|date/i, 'date deadline'], [/wage|salary|earn/i, 'wage salary']]
export function passages(text: string, question: string, max = 1700): string {
  const own = roots(question), want = [...new Set([...own, ...SAME.filter(([r]) => r.test(question)).flatMap(([, w]) => roots(w))])], lines = text.split('\n').map((l) => l.slice(0, 700)), low = lines.map((l) => l.toLowerCase())
  // A word that is on every line, such as the name of the country, says little about where the answer is.
  const worth = new Map(want.map((w) => [w, (own.includes(w) ? 1 : 0.8) * Math.log(1 + lines.length / (1 + low.filter((l) => l.includes(w)).length))]))
  const score = low.map((l) => want.reduce((n, w) => n + (l.includes(w) ? worth.get(w)! : 0), 0) * (/\d/.test(l) ? 1.15 : 1) / (l.length > 500 ? 1.15 : 1)), keep = new Set<number>()
  let size = 0
  const put = (i: number) => { if (lines[i] && !keep.has(i) && size + lines[i]!.length <= max) { keep.add(i); size += lines[i]!.length } }
  // The beginning of a page says what it is about.
  const first = lines.findIndex((l) => l.length > 80 && !l.includes(' | '))
  if (first >= 0) put(first)
  for (const i of [...lines.keys()].sort((a, b) => score[b]! - score[a]! || a - b)) { if (!score[i]) break; put(i); if (lines[i]!.length < 200) put(i + 1) }
  return keep.size ? [...keep].sort((a, b) => a - b).map((i) => lines[i]).join('\n') : text.slice(0, max)
}
const NUMBER = /\d[\d,.]*\d|\d/g, bare = (n: string) => n.replace(/[,.]/g, '').replace(/^0+(?=\d)/, '')
/** A small model sometimes adds a number of its own. Sentences with a number that no page has are taken out. */
export function proven(answer: string, from: string): string {
  const there = new Set((from.match(NUMBER) ?? []).map(bare))
  return answer.split(/(?<=[.!?।])\s+/).filter((s) => (s.replace(/\[\d+\]/g, '').match(NUMBER) ?? []).every((n) => there.has(bare(n)))).join(' ').trim()
}
const lines = (text: string) => [...new Set(text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 30))].slice(0, 400), mark = (l: string) => createHash('sha256').update(l.replace(/\d{1,2}:\d{2}(?::\d{2})?/g, '')).digest('base64').slice(0, 12)

/** Finds answers on the web. Every answer comes from pages that were read for it. Only used after the user has agreed. */
export class Research {
  private job: AbortController | null = null
  private last = 0
  constructor(private web: Web, private ai: Ai, private db: { get(key: string): string; set(key: string, v: string): void }, private at = SEARCH, private now: () => number = Date.now, private pause = 6000) {}
  allowed() { return !!this.db.get('web_answers') }
  allow(on: boolean) { this.db.set('web_answers', on ? 'yes' : '') }
  busy() { return !!this.job }
  cancel() { this.job?.abort(); this.job = null }

  /** The search page sometimes wants a person to confirm the search. That is respected: it is left alone for an hour. */
  resting() { return this.now() < Number(this.db.get('search_rest') || 0) }
  async search(question: string): Promise<Hit[]> {
    let hits: Hit[] = []
    if (!this.resting()) {
      // Not faster than a person would search.
      const wait = this.last + this.pause - Date.now()
      if (wait > 0) await new Promise((ok) => setTimeout(ok, wait))
      this.last = Date.now()
      const page = await this.web.get(`${this.at.pages}?q=${encodeURIComponent(question)}`).catch(() => null)
      if (page && (page.status !== 200 || /complete the following challenge|anomaly-modal/i.test(page.text))) this.db.set('search_rest', String(this.now() + 3_600_000))
      else if (page) hits = readHits(page.text)
    }
    if (hits.length) return hits
    // The search page does not always answer. Then Wikipedia is better than nothing.
    const r = await this.web.get(`${this.at.wiki}?action=query&list=search&format=json&srlimit=4&srsearch=${encodeURIComponent(question.split(/\s+/).filter((w) => !LITTLE.has(w.toLowerCase())).join(' ') || question)}`), shape = z.looseObject({ query: z.looseObject({ search: z.array(z.looseObject({ title: z.string(), snippet: z.string() })) }) })
    const list = shape.safeParse(JSON.parse(r.text || '{}')), base = new URL(this.at.wiki).origin
    return list.success ? list.data.query.search.map((x) => ({ title: x.title, url: `${base}/wiki/${encodeURIComponent(x.title.replaceAll(' ', '_'))}`, text: plain(x.snippet) })) : []
  }
  /** The text of a page for people, also from tables. */
  async read(url: string): Promise<string> {
    const p = await this.web.get(url)
    if (p.status >= 400) throw new Error('That page could not be read')
    if (!/html|text/i.test(p.type)) throw new Error('That is a file and not a page')
    return readArticle(p.text, true)
  }
  /** The best pages about a question, each with the parts that matter. */
  private async pages(question: string, max: number, signal?: AbortSignal): Promise<Source[]> {
    const found = await this.search(question), seen = new Map<string, number>(), pick = found.filter((h) => { const host = new URL(h.url).hostname.replace(/^www\./, ''), n = seen.get(host) ?? 0; seen.set(host, n + 1); return n < (host.endsWith('wikipedia.org') ? 3 : 1) && !/\.(?:pdf|docx?|xlsx?|zip)$/i.test(new URL(h.url).pathname) && !/(?:^|\.)(?:youtube|facebook|instagram|tiktok|pinterest)\.com$/.test(host) }).slice(0, max + 2)
    const read = await Promise.all(pick.map(async (h) => ({ h, text: await Promise.race([this.read(h.url).catch(() => ''), new Promise<string>((ok) => setTimeout(ok, 7000, ''))]) })))
    signal?.throwIfAborted()
    const good = read.map(({ h, text }) => ({ h, text: text.length > 200 ? passages(text, question) : h.text })).filter((x) => x.text.length > 40)
    return good.sort((a, b) => +(b.text.length > 400) - +(a.text.length > 400)).slice(0, max).map((x, i) => ({ n: i + 1, title: x.h.title, url: x.h.url, text: x.text }))
  }
  /** A short answer, with the pages it comes from. Null when the pages do not answer it. */
  async answer(question: string, o: { signal?: AbortSignal; long?: boolean } = {}): Promise<Finding | null> {
    const from = await this.pages(question, 4, o.signal)
    if (!from.length) return null
    const r = await this.ai.fromPages(question, from, !!o.long, true)
    o.signal?.throwIfAborted()
    const text = proven(r.answer, from.map((s) => `${s.title}\n${s.text}`).join('\n')), used = from.filter((s) => r.used.includes(s.n))
    return r.found && text ? { text: `${text}${r.differ ? ' The pages do not all agree, so check the source.' : ''}`, sources: used.length ? used : from.slice(0, 2) } : null
  }
  /** A longer piece of work: questions first, then pages for each of them, then a report. */
  async report(topic: string, allowed: (question: string) => boolean = () => true): Promise<{ text: string; short: string; sources: Source[] }> {
    if (this.job) throw new Error('I am still working on another research. Ask again when it is ready.')
    const job = this.job = new AbortController(), sources: Source[] = [], parts: { q: string; text: string }[] = []
    try {
      const questions = [topic, ...(await this.ai.questionsFor(topic)).filter(allowed)].slice(0, 4)
      for (const q of questions) {
        job.signal.throwIfAborted()
        const f = await this.answer(q, { signal: job.signal, long: true }).catch((e) => { if (job.signal.aborted) throw e; return null })
        if (!f) continue
        const marks = f.sources.map((s) => { let i = sources.findIndex((x) => x.url === s.url); if (i < 0) i = sources.push({ ...s, n: sources.length + 1 }) - 1; else sources[i]!.text += `\n${s.text}`; return `[${i + 1}]` })
        parts.push({ q: q === topic ? 'In short' : q, text: `${f.text} ${marks.join('')}` })
      }
      if (!parts.length) throw new Error('I could not find pages that answer this')
      const rows = /\b(?:compare|comparison|versus|vs|best|top|which|options|list)\b/i.test(topic) ? await this.ai.table(topic, sources.map((s) => `[${s.n}] ${s.title}\n${s.text.slice(0, 1300)}`).join('\n\n').slice(0, 9000)).catch(() => null) : null
      job.signal.throwIfAborted()
      const proof = sources.map((s) => `${s.title}\n${s.text}`).join('\n'), checked = rows?.rows.map((r) => r.map((c) => (c && !proven(`${c}.`, proof) ? 'not found' : c || 'not found'))).filter((r) => proof.toLowerCase().includes(r[0]!.toLowerCase().slice(0, 12)))
      const table = checked && checked.length > 1 ? `\n\nOverview\n${checked.map((r) => `- ${r[0]}: ${rows!.columns.slice(1).map((c, i) => `${c} ${r[i + 1] ?? 'not found'}`).join('; ')}`).join('\n')}` : ''
      return { short: parts[0]!.text.replace(/\s*\[\d+\]/g, '').split(/(?<=[.!?])\s+/).slice(0, 2).join(' '), sources, text: `${parts.map((x) => `${x.q}\n${x.text}`).join('\n\n')}${table}\n\nSources\n${sources.map((s) => `[${s.n}] ${s.title}\n${s.url}`).join('\n')}\n\nRead on ${new Date(this.now()).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}. Prices and rules change, so check the source before you rely on them.` }
    } finally { if (this.job === job) this.job = null }
  }

  // Pages that are watched
  watches(): Watch[] { return JSON.parse(this.db.get('watches') || '[]') as Watch[] }
  private keep(l: Watch[]) { this.db.set('watches', JSON.stringify(l)) }
  async watch(url: string, title: string, words = ''): Promise<string> {
    const l = this.watches()
    if (l.length >= 20) throw new Error('I already watch 20 pages. Stop one of them first.')
    if (l.some((w) => w.url === url)) throw new Error('I already watch that page.')
    const text = lines(await this.read(url))
    if (!text.length) throw new Error('That page has no text I can read')
    const id = randomUUID()
    this.keep([...l, { id, url, title: title.slice(0, 120) || new URL(url).hostname, words, seen: text.map(mark), at: this.now() }])
    return id
  }
  unwatch(id: string) { this.keep(this.watches().filter((w) => w.id !== id)) }
  /** Looks at each page once a day and tells what is new on it. */
  async check(tell: (w: { title: string; url: string }, fresh: string[]) => void) {
    if (!this.allowed()) return
    for (const w of this.watches()) {
      if (this.now() - w.at < 20 * 3_600_000) continue
      // Written down first, so that a page that fails is not asked again and again.
      this.keep(this.watches().map((x) => (x.id === w.id ? { ...x, at: this.now() } : x)))
      const text = lines(await this.read(w.url).catch(() => ''))
      if (!text.length) continue
      const want = roots(w.words), fresh = text.filter((l) => !w.seen.includes(mark(l))), news = want.length ? fresh.filter((l) => want.some((x) => l.toLowerCase().includes(x))) : fresh
      this.keep(this.watches().map((x) => (x.id === w.id ? { ...x, seen: text.map(mark) } : x)))
      if (news.length) tell({ title: w.title, url: w.url }, news.slice(0, 3).map((l) => l.slice(0, 200)))
    }
  }
}
