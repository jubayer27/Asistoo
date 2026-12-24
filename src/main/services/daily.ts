import { daysBetween, toDay } from '@shared/dates'
import { mentions, STARTERS, type NewsItem } from '@shared/news'
import type { Parts, Plan } from './assistant'

type Args = Record<string, unknown>
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s), dot = (s: string) => { const t = s.trim(); return /[.?!…]$/.test(t) ? t : `${t}.` }
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'], count = (n: number, one: string) => `${WORDS[n] ?? n} ${one}${n === 1 ? '' : 's'}`
/** General news for somebody who has not chosen anything yet. */
export const WORLD = STARTERS.filter((s) => s.group === 'World').map((s) => s.url)
/** The end of a list of headlines, by which the next words of the user are understood. */
export const NEWS_END = 'Say "more about the first one", "open the second one", or "more news".'

/** The news and the emails of the day, by voice. */
export class Daily {
  constructor(private p: Parts, private h: { tell(f: () => string | Promise<string>): Plan; web(question: string): Promise<Plan>; now(): Date }) {}
  static TOOLS = ['news', 'inbox', 'quit_all', 'panel']
  /** What was read last, and what comes after it. */
  private read: { items: NewsItem[]; left: NewsItem[] } = { items: [], left: [] }
  async plan(tool: string, raw: Args): Promise<Plan> {
    if (tool === 'news') return this.news(raw)
    if (tool === 'inbox') return { ...this.h.tell(() => this.inbox(raw.important === true)), outside: true }
    const c = this.p.computer
    if (tool === 'panel' && process.platform === 'linux') throw new Error('I cannot switch Bluetooth on this computer.')
    if (tool === 'panel') return { ask: 'Open the Bluetooth settings', said: 'Apps are not allowed to switch Bluetooth, so I opened its settings', run: async () => { await c.openUrl(process.platform === 'win32' ? 'ms-settings:bluetooth' : 'x-apple.systempreferences:com.apple.BluetoothSettings') } }
    const open = (await c.running?.()) ?? []
    if (!c.running) throw new Error('I cannot see which apps are open on this computer.')
    if (!open.length) return this.h.tell(() => 'No other app is open.')
    return { ask_first: true, ask: `Quit ${open.length === 1 ? open[0] : `these ${open.length} apps: ${open.slice(0, 8).join(', ')}${open.length > 8 ? ' and others' : ''}`}`, said: 'Asked them to quit. An app with unsaved work may still ask you', run: async () => {
      const stayed: string[] = []
      for (const a of open) await c.quit(a).catch(() => { stayed.push(a) })
      return stayed.length ? { note: `. Still open: ${stayed.join(', ')}` } : undefined
    } }
  }

  // News
  private async news(raw: Args): Promise<Plan> {
    const news = this.p.news, act = String(raw.do ?? 'read'), about = String(raw.about ?? '').trim()
    if (!news) throw new Error('News is not available here.')
    if (['open', 'more', 'save'].includes(act)) {
      const n = Number(raw.n), x = typeof raw.id === 'string' ? news.get(raw.id) : this.read.items.at(n)
      if (!x) throw new Error('I have not read that many.')
      if (act === 'open') return { args: { do: act, id: x.id }, ask: `Open "${cut(x.title, 90)}"`, said: `Opened "${cut(x.title, 90)}"`, run: async () => { news.read(x.id); await this.p.computer.openUrl(x.url) } }
      if (act === 'save') return { args: { do: act, id: x.id }, ask: `Save "${cut(x.title, 90)}"`, said: `Saved "${cut(x.title, 90)}" for later`, run: async () => { news.save(x.id, true) } }
      return { ...this.h.tell(async () => {
        if (!x.summary) await news.summarise(x.id).catch(() => {})
        news.read(x.id)
        const now = news.get(x.id)
        return `${now.summary || cut(now.text, 700) || 'I could not read this page.'}\n\nIt is from ${x.source}. ${NEWS_END}`
      }), outside: true }
    }
    if (act === 'next') return { ...this.h.tell(() => this.say(this.read.left, '')), outside: true }
    if (about) {
      await this.fresh()
      const words = about.toLowerCase().split(/\s+/).filter((w) => w.length > 2 || /^(?:ai|uk|us|eu|un)$/.test(w)), has = (x: NewsItem, w: string) => mentions(`${x.title} ${x.text}`, w)
      const hits = news.list({ box: 'latest' }).filter((x) => mentions(`${x.title} ${x.text}`, about) || (words.length > 1 && words.every((w) => has(x, w))))
      if (hits.length < 2) return this.h.web(`latest news about ${about}`)
      return { ...this.h.tell(() => this.say(hits, `The latest about ${about}. `)), outside: true }
    }
    if (!news.sources().some((s) => s.enabled)) {
      const names = STARTERS.filter((s) => WORLD.includes(s.url)).map((s) => s.name)
      return { ask_first: true, outside: true, before: 'You have not chosen any news yet.', ask: `Follow the news of ${names.slice(0, -1).join(', ')} and ${names.at(-1)}`, said: 'Following the news', run: async () => { news.addStarters(WORLD); await news.sync(); return { say: this.say(news.brief(20), '') } } }
    }
    await this.fresh()
    return { ...this.h.tell(() => { const l = news.brief(20); return this.say(l.length ? l : news.list({ box: 'latest' }), '') }), outside: true }
  }
  /** Looks for new stories, but does not keep the user waiting for a slow site. */
  private async fresh() { await Promise.race([this.p.news!.sync().catch(() => {}), new Promise((r) => setTimeout(r, 3500))]) }
  private say(l: NewsItem[], start: string): string {
    if (!l.length) { this.read = { items: [], left: [] }; return start ? 'I found nothing new about that.' : 'There is no more news right now.' }
    const now = l.slice(0, 5); this.read = { items: now, left: l.slice(5) }
    return `${start || 'Here is the news. '}${now.map((x, i) => `${['First', 'Second', 'Third', 'Fourth', 'Fifth'][i]}, from ${x.source}: ${dot(x.title)}`).join('\n')}\n\n${NEWS_END}`
  }

  // Email
  /** One sentence for the briefing. */
  mailLine(): string {
    const m = this.p.mailStore, n = m.list({ box: 'inbox' }).filter((t) => t.unread).length, w = m.list({ box: 'reply' }).length
    return n || w ? `Email: ${n ? `${count(n, 'unread email')}` : 'nothing unread'}${w ? `, and ${count(w, 'person').replace('persons', 'people')} ${w === 1 ? 'waits' : 'wait'} for your answer` : ''}.` : ''
  }
  private inbox(important: boolean): string {
    const m = this.p.mailStore
    if (!m.accounts().length && !m.list({ box: 'all' }).length) return 'No email account is connected yet. Open Settings to connect one.'
    const l = m.list({ box: 'inbox' }), fresh = l.filter((t) => t.unread), wait = m.list({ box: 'reply' }), today = toDay(this.h.now()), when = (d: string) => { const n = daysBetween(toDay(new Date(d)), today); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago` }
    const one = (t: (typeof l)[number]) => `${t.name} about ${dot(cut(t.subject, 80)).replace(/\.$/, '')}, ${when(t.date)}`
    const need = wait.length ? `${count(wait.length, 'person').replace('persons', 'people').replace(/^./, (c) => c.toUpperCase())} ${wait.length === 1 ? 'waits' : 'wait'} for your answer: ${wait.slice(0, 3).map(one).join('. ')}.${wait.length > 3 ? ` And ${wait.length - 3} more.` : ''} Say "read my emails" to answer them one by one.` : 'Nobody is waiting for your answer.'
    if (important) return need
    const other = fresh.filter((t) => !wait.some((w) => w.id === t.id))
    return `${fresh.length ? `You have ${count(fresh.length, 'unread email')}.` : 'You have no unread emails.'} ${need}${other.length ? ` Also unread: ${other.slice(0, 3).map(one).join('. ')}.` : ''}`
  }
}
