export interface NewsSource { id: string; name: string; url: string; enabled: boolean; checkedAt: string | null; error: string; count: number }
export interface NewsItem {
  id: string; title: string; url: string; source: string; sourceId: string | null; also: string[]
  text: string; summary: string; published: string; points: number; comments: number; commentsUrl: string
  saved: boolean; read: boolean; why: string[]
}
export interface NewsPrefs { interests: string[]; muted: string[]; summaries: boolean }
export interface NewsSetup extends NewsPrefs { sources: NewsSource[]; checking: boolean }
export type NewsBox = 'top' | 'latest' | 'saved'

export const HN = 'https://news.ycombinator.com/'
/** Places to start from. Nothing is contacted until the user chooses it. */
export const STARTERS: { group: string; name: string; url: string }[] = [
  { group: 'World', name: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  { group: 'World', name: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml' },
  { group: 'World', name: 'The Daily Star', url: 'https://www.thedailystar.net/frontpage/rss.xml' },
  { group: 'Technology', name: 'Hacker News', url: HN },
  { group: 'Technology', name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index' },
  { group: 'Technology', name: 'TechCrunch', url: 'https://techcrunch.com/feed/' },
  { group: 'Technology', name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml' },
  { group: 'Technology', name: 'BBC Technology', url: 'https://feeds.bbci.co.uk/news/technology/rss.xml' },
  { group: 'AI', name: 'OpenAI News', url: 'https://openai.com/news/rss.xml' },
  { group: 'AI', name: 'Hugging Face Blog', url: 'https://huggingface.co/blog/feed.xml' },
  { group: 'AI', name: 'Simon Willison', url: 'https://simonwillison.net/atom/everything/' },
  { group: 'AI', name: 'MIT Technology Review', url: 'https://www.technologyreview.com/feed/' },
  { group: 'Software', name: 'GitHub Blog', url: 'https://github.blog/feed/' },
  { group: 'Software', name: 'Lobsters', url: 'https://lobste.rs/rss' },
  { group: 'Software', name: 'CSS-Tricks', url: 'https://css-tricks.com/feed/' },
  { group: 'Content creation', name: 'YouTube Blog', url: 'https://blog.youtube/rss/' },
  { group: 'International education', name: 'ICEF Monitor', url: 'https://monitor.icef.com/feed/' },
  { group: 'International education', name: 'The PIE News', url: 'https://thepienews.com/feed/' }
]

const TRACKING = /^(utm_.*|fbclid|gclid|mc_cid|mc_eid|ref|ref_src|cmpid|at_medium|at_campaign|ncid|guccounter)$/i
/** The same page reached through different links gets the same key. */
export function pageKey(link: string): string {
  const u = new URL(link)
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k)
  u.searchParams.sort()
  return `${u.host.replace(/^(www|m|amp)\./, '')}${u.pathname.replace(/\/+$/, '')}${u.search}`.toLowerCase()
}

const COMMON = new Set('the a an and or of to in on for with by from at is are was be as its it this that how why what new now you your says after over into will can has have not'.split(' '))
const words = (title: string) => new Set((title.toLowerCase().match(/[\p{L}\p{M}\p{N}]+(?:\.\p{N}+)*/gu) ?? []).filter((w) => !COMMON.has(w)))
const numbers = (w: Set<string>) => [...w].filter((x) => /\p{N}/u.test(x)).sort().join()
/** Whether two headlines tell the same story. Different numbers, such as versions, mean different stories. */
export function sameStory(a: string, b: string): boolean {
  const x = words(a), y = words(b)
  if (Math.min(x.size, y.size) < 4 || numbers(x) !== numbers(y)) return false
  const both = [...x].filter((w) => y.has(w)).length
  return both / (x.size + y.size - both) >= 0.6
}

/** Whole words only, so "AI" does not match "said". A plural still counts. */
export const mentions = (text: string, term: string) =>
  new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?:e?s)?(?![\\p{L}\\p{M}\\p{N}])`, 'iu').test(text)

type Rankable = Pick<NewsItem, 'title' | 'text' | 'published' | 'points' | 'also' | 'sourceId'>
/** Orders stories for this user and says why. liking: how the user treated each source before, from -1 to 1. */
export function rank<T extends Rankable>(items: T[], prefs: Pick<NewsPrefs, 'interests' | 'muted'>, liking: Record<string, number>, now: Date): (T & { why: string[] })[] {
  // An interest found in half the headlines says little, so rarer ones count for more.
  const weight = new Map(prefs.interests.map((t) => [t, items.length < 30 ? 1 : Math.max(0.35, 1 - 2.5 * (items.filter((i) => mentions(i.title, t)).length / items.length))]))
  const sum = (list: string[]) => list.reduce((n, t) => n + weight.get(t)!, 0)
  const scored = items.filter((i) => !prefs.muted.some((m) => mentions(`${i.title} ${i.text}`, m))).map((item) => {
    const age = Math.max(0, now.getTime() - Date.parse(item.published)) / 3_600_000
    const title = prefs.interests.filter((t) => mentions(item.title, t)), body = prefs.interests.filter((t) => !title.includes(t) && mentions(item.text, t))
    const score = Math.min(7, sum(title) * 4 + sum(body) * 1.5) + 5 * Math.exp(-age / 30) + Math.log10(1 + item.points) + item.also.length * 1.2 + 2 * (liking[item.sourceId ?? ''] ?? 0)
    return { item: { ...item, why: [...title, ...body] }, score }
  }).sort((a, b) => b.score - a.score)
  // One busy source should not fill the top of the list.
  const out: (T & { why: string[] })[] = [], used = new Map<string, number>()
  while (scored.length) {
    const worth = (x: (typeof scored)[number]) => x.score - 1.2 * (used.get(x.item.sourceId ?? '') ?? 0)
    let best = 0
    for (let i = 1; i < scored.length && scored[i]!.score > worth(scored[best]!); i++) if (worth(scored[i]!) > worth(scored[best]!)) best = i
    const [pick] = scored.splice(best, 1)
    used.set(pick!.item.sourceId ?? '', (used.get(pick!.item.sourceId ?? '') ?? 0) + 1)
    out.push(pick!.item)
  }
  return out
}

export function ago(iso: string, now = new Date()): string {
  const min = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60_000))
  return min < 60 ? `${Math.max(1, min)} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : min < 2880 ? 'Yesterday' : new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short' })
}
