/** Which papers a person still has to give. */
export interface Papers { cardId: string; personId: string; name: string; pipelineId: string; pipeline: string; stage: string; missing: { id: string; name: string }[]; have: string[] }

const flat = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** Words that mean the same paper. */
const SAME: string[][] = [
  ['passport', 'travel document'], ['transcript', 'mark sheet', 'marksheet', 'academic record', 'grade'], ['certificate', 'diploma', 'degree'],
  ['english', 'ielts', 'toefl', 'pte', 'duolingo', 'language test'], ['personal statement', 'motivation letter', 'statement of purpose', 'sop'], ['reference', 'recommendation', 'lor'],
  ['financial', 'bank statement', 'bank', 'sponsor', 'solvency'], ['cv', 'resume', 'curriculum'], ['photo', 'picture'], ['medical', 'health'], ['visa'], ['offer'], ['fee', 'payment', 'receipt', 'invoice'], ['application form', 'form'], ['birth']
]
const has = (text: string, word: string) => new RegExp(`(?:^| )${word}`).test(text)
const groups = (s: string) => { const t = flat(s); return SAME.flatMap((g, i) => (g.some((w) => has(t, w)) ? [i] : [])) }
/** Whether a spoken or written name means this item of the checklist. "Statement" alone fits two of them, so both are given. */
export function samePaper(said: string, item: string): boolean {
  const a = flat(said).replace(/\b(?:copy|result|document|paper|letter|upload(?:ed)?)s?\b/g, ' ').replace(/\s+/g, ' ').trim(), b = flat(item)
  if (!a) return false
  if (a.split(' ').every((w) => b.split(' ').some((x) => x === w || (w.length > 3 && (x.startsWith(w.replace(/s$/, '')) || w.startsWith(x.replace(/s$/, '')) && x.length > 3))))) return true
  const x = groups(said), y = groups(item)
  // "Bank statement" is about money, and a "personal statement" is not.
  return x.some((g) => y.includes(g))
}
/** What a file is, by its name first and by its words second. */
export function paperIn<T extends { name: string }>(file: string, text: string, items: T[]): T | null {
  const byName = items.filter((i) => samePaper(file.replace(/\.[a-z\d]{1,5}$/i, ''), i.name))
  if (byName.length === 1) return byName[0]!
  const t = flat(text).slice(0, 6000), hits = (byName.length ? byName : items).map((i) => ({ i, n: groups(i.name).flatMap((g) => SAME[g]!).filter((w) => has(t, w)).length })).sort((a, b) => b.n - a.n)
  return hits[0] && hits[0].n > 0 && hits[0].n > (hits[1]?.n ?? 0) ? hits[0].i : null
}
export const listed = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] ?? '')
export function askFor(name: string, l: string[]): string {
  return `Hi ${name.split(/\s+/)[0]},\n\nTo go on with your application we still need:\n${l.map((x) => `- ${x}`).join('\n')}\n\nCould you send ${l.length === 1 ? 'it' : 'them'} when you have a moment? If something is not ready yet, just tell me when you expect it. Thank you!`
}

export interface Seen { text: string; x: number; y: number }
export interface Box { x: number; y: number; w: number; h: number }
/** Puts the words of a chat window in order: who is written to, and who said what. Places are from 0 to 1 of `area`. */
export function chatIn(words: Seen[], area?: Box, window?: Box): { name: string; lines: string[] } {
  const at = area && window ? words.map((w) => ({ text: w.text.trim(), x: (area.x + w.x * area.w - window.x) / window.w, y: (area.y + w.y * area.h - window.y) / window.h })).filter((w) => w.x >= 0 && w.x <= 1 && w.y >= 0 && w.y <= 1) : words.map((w) => ({ ...w, text: w.text.trim() }))
  // The list of chats is on the left. A narrow window shows only the chat.
  const wide = !window || window.w > 620, from = wide ? 0.36 : 0, pane = at.filter((w) => w.x > from && w.text).sort((a, b) => a.y - b.y), rel = (x: number) => (x - from) / (1 - from)
  const head = pane.filter((w) => w.y < 0.13), name = head.sort((a, b) => a.x - b.x).find((w) => /\p{L}{2}/u.test(w.text) && !/^(?:online|typing|last seen|click here|whatsapp|search|edit|tap here)/i.test(w.text))?.text ?? ''
  const lines: { who: string; text: string }[] = []
  for (const w of pane.filter((x) => x.y >= 0.13 && x.y < 0.93)) {
    const text = w.text.replace(/\s*\d{1,2}:\d{2}(?:\s?[AP]M)?\s*(?:[✓√vV/]{1,3})?\s*$/i, '').trim()
    if (!text || /^(?:today|yesterday|(?:mon|tues|wednes|thurs|fri|satur|sun)day|edited|\d{1,2}[./]\d{1,2}[./]\d{2,4}|\d+ unread messages?|type a message|message)$/i.test(text) || /end-to-end encrypted/i.test(text)) continue
    const who = rel(w.x) > 0.52 ? 'Me' : 'Them', last = lines.at(-1)
    if (last?.who === who) last.text += ` ${text}`; else lines.push({ who, text })
  }
  return { name, lines: lines.slice(-14).map((l) => `${l.who}: ${l.text}`) }
}
