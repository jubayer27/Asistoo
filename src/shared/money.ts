import { addDays, fromDay, toDay } from './dates'
import { digits, money as codeOf, sayNumber } from './everyday'

/** Money that came in or went out. Amounts are whole cents, so that no sum is ever off by a little. */
export interface MoneyEntry { id: string; day: string; kind: 'in' | 'out'; cents: number; currency: string; category: string; note: string }
export interface MoneyInput { day?: string; kind: 'in' | 'out'; cents: number; currency?: string; category?: string; note?: string }
export interface Share { name: string; cents: number; share: number }
export interface MoneyReport {
  from: string; to: string; label: string; currency: string; in: number; out: number; left: number; count: number
  spent: Share[]; earned: Share[]
  /** The same length of time before. Null when there is nothing to compare with. */
  before: { label: string; in: number; out: number } | null
  /** Spending over time, by day or by month. */
  steps: { key: string; label: string; in: number; out: number }[]
  biggest: MoneyEntry | null
  /** Other currencies are never mixed into the sums. */
  others: { currency: string; in: number; out: number }[]
}
export type MoneyQuery = { unit: 'week' | 'month' | 'year'; at: string } | { from: string; to: string }
export interface MoneyPage { report: MoneyReport; entries: MoneyEntry[]; currency: string; categories: { in: string[]; out: string[] } }

export const CURRENCIES: [string, string, string][] = [['MYR', 'Malaysian ringgit', 'ringgit'], ['BDT', 'Bangladeshi taka', 'taka'], ['USD', 'US dollar', 'dollars'], ['EUR', 'Euro', 'euros'], ['GBP', 'British pound', 'pounds'], ['INR', 'Indian rupee', 'rupees'], ['PKR', 'Pakistani rupee', 'Pakistani rupees'], ['SGD', 'Singapore dollar', 'Singapore dollars'], ['AUD', 'Australian dollar', 'Australian dollars'], ['CAD', 'Canadian dollar', 'Canadian dollars'], ['AED', 'UAE dirham', 'dirhams'], ['SAR', 'Saudi riyal', 'riyals'], ['CNY', 'Chinese yuan', 'yuan'], ['JPY', 'Japanese yen', 'yen'], ['IDR', 'Indonesian rupiah', 'rupiah'], ['THB', 'Thai baht', 'baht'], ['TRY', 'Turkish lira', 'lira'], ['CHF', 'Swiss franc', 'francs'], ['KRW', 'Korean won', 'won']]
const ZONES: [RegExp, string][] = [[/Kuala_Lumpur|Kuching/, 'MYR'], [/Dhaka/, 'BDT'], [/Kolkata|Calcutta/, 'INR'], [/Karachi/, 'PKR'], [/Singapore/, 'SGD'], [/London/, 'GBP'], [/Dubai/, 'AED'], [/Riyadh/, 'SAR'], [/Shanghai/, 'CNY'], [/Tokyo/, 'JPY'], [/Jakarta/, 'IDR'], [/Bangkok/, 'THB'], [/Istanbul/, 'TRY'], [/Zurich/, 'CHF'], [/Seoul/, 'KRW'], [/^Australia/, 'AUD'], [/Toronto|Vancouver/, 'CAD'], [/^Europe/, 'EUR']]
export const currencyOfZone = (zone: string) => ZONES.find(([r]) => r.test(zone))?.[1] ?? 'USD'
/** "50 ringgit", as it is said. */
export const sayMoney = (cents: number, currency: string) => { const n = cents / 100, name = CURRENCIES.find((c) => c[0] === currency)?.[2] ?? currency; return `${cents % 100 ? n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : sayNumber(n)} ${cents === 100 ? name.replace(/^(.*(?:dollar|euro|pound|rupee|dirham|riyal|franc))s$/, '$1') : name}` }

export const SPENT = ['Food', 'Groceries', 'Transport', 'Rent and home', 'Bills', 'Phone and internet', 'Shopping', 'Health', 'Education', 'Travel', 'Fun', 'Family', 'Gifts', 'Software', 'Advertising', 'Equipment', 'Business', 'Fees and tax', 'Savings', 'Other']
export const EARNED = ['Salary', 'Commission', 'Sales', 'Freelance', 'YouTube', 'Social media', 'Teaching', 'Gifts', 'Refund', 'Interest', 'Other']
const OUT: [string, RegExp][] = [
  ['Advertising', /\b(?:ads?|advert\w*|boost(?:ing|ed)?|promotion|marketing|campaign)\b|বিজ্ঞাপন/i],
  ['Software', /\b(?:software|subscriptions?|domain|hosting|canva|adobe|chatgpt|app store|saas|icloud|google (?:one|workspace)|licen[cs]e)\b/i],
  ['Groceries', /\b(?:grocer\w*|supermarket|vegetables?|fruits?|rice|market|bazaar|bazar|eggs?|milk)\b|বাজার|মুদি|সবজি/i],
  ['Food', /\b(?:food|lunch|dinner|breakfast|brunch|meals?|snacks?|coffee|tea|restaurant|cafe|pizza|burger|biryani|drinks?|eating|mcdonald\w*|kfc|foodpanda|grab ?food|iftar|bubble tea)\b|খাবার|খাওয়া|খাওয়া|লাঞ্চ|ডিনার|নাস্তা|চা(?=\s|$|তে)|কফি|দুপুর/i],
  ['Transport', /\b(?:taxi|grab|uber|pathao|bus|train|lrt|mrt|metro|petrol|fuel|gas(?:oline)?|parking|toll|transport|rickshaw|cng|ride|car (?:wash|repair|service))\b|ভাড়ায়|রিকশা|বাস|গাড়ি|গাড়ি|যাতায়াত/i],
  ['Phone and internet', /\b(?:phone (?:bill|credit)|mobile|internet|wi-?fi|top ?up|recharge|data plan|sim)\b|মোবাইল|ইন্টারনেট|রিচার্জ/i],
  ['Rent and home', /\b(?:rent|house|apartment|flat|furniture|cleaning|deposit|room)\b|বাসা ?ভাড়া|বাড়ি ?ভাড়া|ভাড়া/i],
  ['Bills', /\b(?:bills?|electric(?:ity)?|water bill|utilit\w+|insurance)\b|বিল|বিদ্যুৎ/i],
  ['Health', /\b(?:doctor|medicines?|pharmacy|hospital|dentist|gym|health|clinic|vitamins?)\b|ওষুধ|ঔষধ|ডাক্তার/i],
  ['Education', /\b(?:tuition|university|college|school|courses?|books?|exam|semester|class(?:es)?|stationery)\b|বই|পড়াশোনা|টিউশন/i],
  ['Travel', /\b(?:flights?|hotel|airbnb|travel|trip|visa|passport|ticket to|luggage)\b/i],
  ['Equipment', /\b(?:camera|microphone|mic|laptop|lights?|tripod|monitor|keyboard|printer|equipment|lens)\b/i],
  ['Fees and tax', /\b(?:tax(?:es)?|fees?|fine|bank charge|penalty|zakat)\b|ফি|ট্যাক্স/i],
  ['Gifts', /\b(?:gifts?|donat\w+|charity|presents?)\b|উপহার|দান/i],
  ['Family', /\b(?:family|parents|mother|mom|father|dad|brother|sister|wife|husband|kids?|children|home to)\b|পরিবার|মা(?:কে)|বাবা(?:কে)/i],
  ['Fun', /\b(?:movies?|cinema|netflix|spotify|games?|party|concert|fun|football|badminton|hobby)\b|সিনেমা/i],
  ['Shopping', /\b(?:shopping|clothes|shirt|shoes|dress|shopee|lazada|amazon|daraz|bag|watch)\b|কেনাকাটা|জামা|জুতা/i],
  ['Savings', /\b(?:savings?|saved)\b|সঞ্চয়/i], ['Business', /\b(?:business|office|client|staff|employee|printing|brochures?|agent)\b|অফিস/i]
]
const IN: [string, RegExp][] = [['Salary', /\b(?:salary|wages?|paycheck|payroll|stipend|allowance)\b|বেতন/i], ['Commission', /\bcommissions?\b|কমিশন/i], ['YouTube', /\b(?:youtube|adsense)\b|ইউটিউব/i], ['Social media', /\b(?:facebook|instagram|tiktok|sponsor\w*|brand deal)\b|ফেসবুক/i], ['Freelance', /\b(?:freelanc\w*|upwork|fiverr|project|client|design|website|consult\w*)\b/i], ['Teaching', /\b(?:teaching|tutor\w*|tuition|lessons?|class(?:es)?)\b|টিউশনি/i], ['Refund', /\b(?:refund\w*|cash ?back|returned)\b/i], ['Interest', /\b(?:interest|dividends?|profit share)\b/i], ['Gifts', /\b(?:gifts?|present|eidi)\b|উপহার/i], ['Sales', /\b(?:sales?|sold|selling|customers?|orders?)\b|বিক্রি/i]]
export const categoryOf = (note: string, kind: 'in' | 'out') => (kind === 'in' ? IN : OUT).find(([, r]) => r.test(note))?.[0] ?? 'Other'

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const MON = MONTHS.map((m) => (m.length > 3 ? `${m}|${m.slice(0, 3)}` : m)).join('|'), monthOf = (s: string) => MONTHS.findIndex((m) => m.startsWith(s.toLowerCase().slice(0, 3)))
/** The day something was bought: always today or before. Gives the sentence without it. */
export function pastDay(text: string, now: Date): { day: string | null; rest: string } {
  const today = toDay(now), cut = (m: RegExpMatchArray, day: string) => ({ day, rest: (text.slice(0, m.index) + ' ' + text.slice(m.index! + m[0].length)).replace(/\s+/g, ' ').trim() })
  let m: RegExpMatchArray | null
  if ((m = text.match(/\b(?:the )?day before yesterday\b|গত ?পরশু|পরশু/i))) return cut(m, addDays(today, -2))
  if ((m = text.match(/\byesterday(?: (?:morning|afternoon|evening|night))?\b|\blast night\b|গতকাল(?:কে)?|গত কাল/i))) return cut(m, addDays(today, -1))
  if ((m = text.match(/\b(?:today|tonight|just now|right now|this (?:morning|afternoon|evening))\b|আজ(?:কে)?(?=\s|$|,)|এইমাত্র/i))) return cut(m, today)
  if ((m = text.match(/\b(\d{1,2}|two|three|four|five|six) days ago\b/i))) return cut(m, addDays(today, -(Number(m[1]) || ['', '', 'two', 'three', 'four', 'five', 'six'].indexOf(m[1]!.toLowerCase()))))
  if ((m = text.match(new RegExp(`\\b(?:(?:on|last|this past) )+(${DAYS.join('|')})(?: (?:morning|afternoon|evening|night))?\\b`, 'i')))) { const back = (now.getDay() - DAYS.indexOf(m[1]!.toLowerCase()) + 7) % 7; return cut(m, addDays(today, -(back || (/last/i.test(m[0]) ? 7 : 0)))) }
  const date = (d: number, mo: number, y?: string) => { let x = new Date(Number(y ?? now.getFullYear()), mo, d); if (x.getMonth() !== mo) return null; if (!y && toDay(x) > today) x = new Date(now.getFullYear() - 1, mo, d); return toDay(x) <= today ? toDay(x) : null }
  if ((m = text.match(new RegExp(`\\b(?:on )?(?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${MON})\\b(?:,? (20\\d\\d))?`, 'i')))) { const x = date(Number(m[1]), monthOf(m[2]!), m[3]); if (x) return cut(m, x) }
  if ((m = text.match(new RegExp(`\\b(?:on )?(${MON}) (\\d{1,2})(?:st|nd|rd|th)?\\b(?:,? (20\\d\\d))?`, 'i')))) { const x = date(Number(m[2]), monthOf(m[1]!), m[3]); if (x) return cut(m, x) }
  return { day: null, rest: text }
}

const SIGN: Record<string, string> = { rm: 'MYR', $: 'USD', '€': 'EUR', '£': 'GBP', '৳': 'BDT', '₹': 'INR', tk: 'BDT' }
const NUM = '(\\d+(?:,\\d{2,3})*(?:\\.\\d+)?)\\s?(k|thousand|lakhs?|million|হাজার|লাখ|লক্ষ)?(?![\\d\\p{L}])'
/** The first amount in a piece of text, and what is left without it. Numbers of other things do not count. */
export function amount(text: string): { cents: number; currency: string | null; rest: string; at: number; end: string } | null {
  const r = new RegExp(`(?:(rm|tk\\.?|[$€£৳₹]|(?:usd|myr|bdt|eur|gbp|inr|sgd|aed)(?= ))\\s?)?${NUM}`, 'giu')
  for (const m of text.matchAll(r)) {
    const before = text.slice(0, m.index).slice(-1)
    if (before && /[\p{L}\d/:.]/u.test(before)) continue
    let after = text.slice(m.index + m[0].length), currency: string | null = m[1] ? SIGN[m[1].toLowerCase().replace('.', '')] ?? m[1].toUpperCase() : null
    if (!currency) {
      const w = after.match(/^\s*([\p{L}\p{M}]+(?: [\p{L}\p{M}]+)?)/u)
      for (const x of w ? [w[1]!, w[1]!.split(' ')[0]!] : []) { const c = /^tk$/i.test(x) ? 'BDT' : /^pounds?$/i.test(x) ? 'GBP' : /^(?:bucks?)$/i.test(x) ? 'USD' : /^টাকা/.test(x) ? 'BDT' : /^রিঙ্গিত/.test(x) ? 'MYR' : codeOf(x); if (c) { currency = c; after = after.slice(after.indexOf(x) + x.length); break } }
      const x = currency ? null : after.match(/^\s?(\$|€|£|৳|₹|rm\b|tk\b)/i)
      if (x) { currency = SIGN[x[1]!.toLowerCase()]!; after = after.slice(x[0].length) }
    }
    const n = Number((m[2] ?? '').replace(/,/g, '')), times = /^(?:k|th|হাজার)/i.test(m[3] ?? '') ? 1000 : /^(?:la|লা|লক্ষ)/i.test(m[3] ?? '') ? 100_000 : /^mi/i.test(m[3] ?? '') ? 1e6 : 1, cents = Math.round(n * times * 100)
    if (!(cents > 0) || cents > 1e14) continue
    return { cents, currency, rest: `${text.slice(0, m.index)} ${after}`.replace(/\s+/g, ' ').trim(), at: m.index, end: after.trim() }
  }
  return null
}
const V_OUT = /\b(?:spen[dt]|spending|paid|pay|bought|buy|purchased?|cost|expenses?|gave|sent)\b|খরচ|কিনেছি|কিনলাম|দিয়েছি|দিয়েছি|দিলাম/i, V_IN = /\b(?:earn(?:ed|ings?)?|received?|income|got paid|was paid|made|sold|salary|got|profit)\b|আয়|আয়|পেয়েছি|পেয়েছি|পেলাম|ইনকাম|বেতন/i
const BARE = /^(?:(?:please |can you |could you )*(?:add|log|record|note(?: down)?|write down|put|enter|track|save)\s+(?:an? |my |new |another |this |the |these )*(?:new )?(expenses?|spending|costs?|incomes?|earnings?|payments?|revenue)|(expenses?|spending|incomes?|earnings?|spent|earned|paid|received|bought))\b[:,]?\s*(?:of|for|from|is|was|are)?\s*/i
const tidy = (s: string) => s.replace(/^(?:[\s,.;:-]|\b(?:and|also|then|on|for|from|in|at|by|of|to|as|the|a|an|my|some|with|it|was|were|is|that|this|i|we|me|just|already|have|has|had|about|around|another|more|total|via|today)\b\s*)+/i, '').replace(/(?:[\s,.;:-]|\b(?:and|also|then|on|for|from|in|at|by|of|to|as|the|a|an|my|was|were|is|me|that|about|around|total|each time|altogether)\b)+$/i, '').replace(/\s+/g, ' ').trim()

/** "I spent 50 ringgit on lunch and 20 on taxi yesterday" becomes two entries. Null when it is not about the user's own money. */
export function spending(raw: string, now: Date): MoneyInput[] | null {
  let s = digits(raw.trim().replace(/[.!]+$/, '').replace(/’/g, "'")).replace(/^(?:(?:hey|ok(?:ay)?|so|well|and|also|please|maya|asistoo)[, ]+)+/i, '').replace(/^(?:আমি|আমার)\s+/, '').replace(/[,.]?\s*(?:and )?(?:please )?(?:write|note|add|log|put|record|save) (?:that|it|this)(?: down)?(?: (?:in|to|under) (?:my |the )?\w+)?(?:,? please)?$/i, '').replace(/,? please$/i, '')
  if (/\?\s*$/.test(raw) || /^(?:how|what|when|who|where|why|is|are|did|do|does|can i|should|if|when(?:ever)?|every|remind|set|open|search|google|convert|কত)\b/i.test(s)) return null
  const bare = s.match(BARE), own = /^(?:(?:i|we)(?:'ve| have)?|yesterday,? i|today,? i|on \w+,? i|last \w+,? i)\b/i.test(s), bn = /[\u0980-\u09FF]/.test(s)
  const day = pastDay(s, now)
  s = day.rest
  const first = amount(s)
  if (!first) return null
  // "A client just transferred 800 to me for the consultation": income, and who it came from.
  const from = s.match(/^(.{2,40}?) (?:(?:has|have|just|finally|already) )*(transferred|paid|wired|sent|gave|tipped) (.+)$/i)
  if (from && !/^(?:i|we|you|if|when|did|has|maya)\b/i.test(from[1]!) && /\bme\b|\bmy (?:bank )?account\b/i.test(from[3]!) && !/\b(?:will|would|didn'?t|not|never|task|remind)\b/i.test(s)) {
    const a = amount(from[3]!), more = a?.rest.replace(/\b(?:(?:in)?to )?(?:me|my (?:bank )?account)\b/gi, ' ').replace(/\s+/g, ' ').trim() ?? ''
    if (a && (a.currency || (/transferred|paid|wired|tipped/i.test(from[2]!) && /^(?:for|to|into|as|$)/i.test(a.end)))) return [{ kind: 'in', cents: a.cents, ...(a.currency && { currency: a.currency }), ...(day.day && { day: day.day }), note: [/^(?:he|she|they|someone|somebody)$/i.test(from[1]!) ? '' : from[1]!.replace(/^(?:a|an|the) /i, ''), more.replace(/^(?:as )?(?=for\b)?/i, '')].filter(Boolean).join(' ').replace(/^for (?:the |my )?/i, '').slice(0, 200) }]
  }
  // "Lunch was 15 ringgit": only with a currency, because much else is a number too.
  const was = !bare && !own && first.currency && /^.{2,60}?\b(?:was|were|cost(?: me)?|came to)\b/i.test(s) && !/\b(?:will|would|could|he|she|they|you)\b/i.test(s)
  const short = !bare && !own && !bn && !was && first.currency && /^(?:rm|tk|[$€£৳₹])?\s?[\d.,]+\s?k?\s?\S* (?:for|on) \S/i.test(s) && !/\b(?:hours?|minutes?|days?)\b/i.test(s)
  if (!bare && !was && !short && !(own && (V_OUT.test(s) || V_IN.test(s))) && !(bn && (V_OUT.test(s) || V_IN.test(s)))) return null
  if (/\b(?:will|going to|want to|need to|have to|should|must|would|plan to|might|didn'?t|did not|don'?t)\b|করতে হবে|লাগবে/i.test(s)) return null
  const word = (bare?.[1] ?? bare?.[2] ?? '').toLowerCase()
  let kind: 'in' | 'out' = word ? (/incom|earn|receiv|revenue/.test(word) ? 'in' : 'out') : 'out'
  if (bare) s = s.replace(BARE, '')
  const parts = s.split(/\s*(?:[;,](?!\d)|\band\b|\bplus\b|\bthen\b|(?<=\s)(?:এবং|আর|ও)(?=\s))\s*/i).filter((x) => x.trim()), out: MoneyInput[] = []
  let known = bare || was || short ? true : false
  for (const p of parts) {
    // Another request in the same sentence is not part of this.
    if (out.length && /^\s*(?:please |also )?(?:remind|open|add|set|call|message|send|search|google|start|play|show|tell|give|create|make|move|mark|plan|write|book|schedule|take|how|what|when)\b/i.test(p)) return null
    const a = amount(p), io = /\b(?:got paid|was paid)\b/i.test(p) ? 'in' : V_OUT.test(p) && !/^\s*i? ?(?:received|earned)/i.test(p) ? 'out' : V_IN.test(p) ? 'in' : null
    if (io && !(bare && out.length === 0 && !/\b(?:earned|received|spent|paid)\b/i.test(p))) { kind = io; known = true }
    if (!a) { const t = tidy(p.replace(V_OUT, '').replace(V_IN, '')), last = out.at(-1); if (t && last) last.note = last.note ? `${last.note} and ${t}` : t; else if (t && !out.length) return null; continue }
    // "I spent 2 hours", "I got 3 emails", "I made 5 videos": not money.
    if (!a.currency && (/^(?:hours?|minutes?|mins?|days?|weeks?|months?|years?|times?|people|%|percent|km|kg)\b/i.test(a.end) || (own && !bare && a.end && !/^(?:on|for|from|at|in|to|as|by|today|via|with|,|total|each|yesterday|খরচ|আয়)/i.test(a.end)) || (/\b(?:got|made|sent|gave)\b/i.test(p) && !/\bpaid\b/i.test(p)))) return null
    if (!known) return null
    const note = tidy(a.rest.replace(/\b(?:i|we)(?:'ve| have)? (?:just |already |also )?/gi, ' ').replace(/\b(?:got paid|was paid|spent|spend|spending|paid|bought|purchased|cost(?: me)?|earned|received|made|came to|gave|got)\b/gi, ' ').replace(/(?:খরচ|আয়|আয়|ইনকাম)(?: ?(?:করেছি|করলাম|হয়েছে|হয়েছে|হলো))?|দিয়েছি|দিয়েছি|দিলাম|কিনেছি|কিনলাম|পেয়েছি|পেয়েছি|পেলাম|করেছি/g, ' ').replace(/\s+/g, ' '))
    out.push({ kind, cents: a.cents, ...(a.currency && { currency: a.currency }), ...(day.day && { day: day.day }), note: note.slice(0, 200) })
  }
  if (!out.length) return null
  // The currency is often only said once.
  const cur = out.find((x) => x.currency)?.currency
  return out.slice(0, 20).map((x) => ({ ...x, ...(cur && !x.currency && { currency: cur }) }))
}

export interface Span { from: string; to: string; label: string; unit: 'day' | 'week' | 'month' | 'year' | 'other' }
const monday = (day: string) => addDays(day, -((fromDay(day).getDay() + 6) % 7))
const last = (y: number, m: number) => toDay(new Date(y, m + 1, 0))
export function span(unit: Exclude<Span['unit'], 'other'>, at: string, today: string): Span {
  const d = fromDay(at), y = d.getFullYear(), m = d.getMonth()
  if (unit === 'day') return { from: at, to: at, unit, label: at === today ? 'today' : at === addDays(today, -1) ? 'yesterday' : `on ${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}` }
  if (unit === 'week') { const from = monday(at), now = monday(today); return { from, to: addDays(from, 6), unit, label: from === now ? 'this week' : from === addDays(now, -7) ? 'last week' : `in the week of ${fromDay(from).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` } }
  if (unit === 'year') return { from: `${y}-01-01`, to: `${y}-12-31`, unit, label: `in ${y}` }
  return { from: toDay(new Date(y, m, 1)), to: last(y, m), unit, label: `in ${d.toLocaleDateString('en-GB', { month: 'long', ...(y !== fromDay(today).getFullYear() && { year: 'numeric' }) })}` }
}
/** The same length of time before, for a comparison. */
export function earlier(s: Span, today: string): Span {
  if (s.unit !== 'other') return span(s.unit, addDays(s.from, -1), today)
  const n = Math.round((fromDay(s.to).getTime() - fromDay(s.from).getTime()) / 86_400_000) + 1
  return { from: addDays(s.from, -n), to: addDays(s.from, -1), unit: 'other', label: `in the ${n} days before` }
}
/** "last month", "in November", "from 1 to 15 December", "the last 30 days". Null when no time was named. */
export function period(text: string, now: Date): Span | null {
  const t = digits(text.toLowerCase()), today = toDay(now)
  let m: RegExpMatchArray | null
  if ((m = t.match(new RegExp(`(?:from |between )?(\\d{1,2})(?:st|nd|rd|th)?(?: (${MON}))? (?:to|and|until|till) (\\d{1,2})(?:st|nd|rd|th)? (${MON})`)))) { const to = monthOf(m[4]!), y = now.getFullYear() - +(to > now.getMonth()), fm = m[2] ? monthOf(m[2]) : to, a = toDay(new Date(y - +(fm > to), fm, Number(m[1]))), b = toDay(new Date(y, to, Number(m[3]))); if (a <= b) return { from: a, to: b, unit: 'other', label: `from ${fromDay(a).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })} to ${fromDay(b).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` } }
  if ((m = t.match(/\b(?:last|past) (\d{1,3}) (day|week|month)s?\b/))) { const n = Number(m[1]), from = m[2] === 'month' ? addDays(toDay(new Date(now.getFullYear(), now.getMonth() - n, now.getDate())), 1) : addDays(today, 1 - n * (m[2] === 'week' ? 7 : 1)); return { from, to: today, unit: 'other', label: `in the last ${n} ${m[2]}${n === 1 ? '' : 's'}` } }
  if (/\blast month\b|গত মাস/.test(t)) return span('month', addDays(span('month', today, today).from, -1), today)
  if (/\blast week\b|গত সপ্তাহ/.test(t)) return span('week', addDays(today, -7), today)
  if (/\blast year\b|গত বছর/.test(t)) return span('year', `${now.getFullYear() - 1}-06-01`, today)
  if (/\byesterday\b|গতকাল/.test(t)) return span('day', addDays(today, -1), today)
  if (/\btoday\b|\bdaily\b|আজ/.test(t)) return span('day', today, today)
  if (/\b(?:this week|weekly|the week|of the week|week'?s)\b|এই সপ্তাহ|সাপ্তাহিক/.test(t)) return span('week', today, today)
  if (/\b(?:this year|yearly|annual|the year|so far this year)\b|এই বছর/.test(t)) return span('year', today, today)
  if ((m = t.match(new RegExp(`\\b(?:in|for|of|during|last)? ?(${MON})\\b(?: (20\\d\\d))?`))) && !(m[1] === 'may' && !/\b(?:in|for|of|during|last) may\b|may (?:report|20)/.test(t))) { const mo = monthOf(m[1]!), y = m[2] ? Number(m[2]) : now.getFullYear() - +(mo > now.getMonth()); return span('month', toDay(new Date(y, mo, 1)), today) }
  if ((m = t.match(/\b(?:in|for|of) (20\d\d)\b/))) return span('year', `${m[1]}-06-01`, today)
  if (/\b(?:ever|all time|in total|overall|since the beginning|so far)\b/.test(t)) return { from: '2000-01-01', to: today, unit: 'other', label: 'in total' }
  if (/\b(?:this month|monthly|the month|month'?s)\b|এই মাস|মাসিক/.test(t)) return span('month', today, today)
  return null
}
export interface MoneyAsk { what: 'report' | 'out' | 'in' | 'left' | 'list' | 'most'; about: string; period: string }
/** A question about the user's own money. */
export function moneyAsk(raw: string): MoneyAsk | null {
  const s = raw.trim().replace(/[?.!]+$/, '').replace(/’/g, "'").replace(/^(?:(?:hey|ok(?:ay)?|so|well|and|please|can you|could you|now)[, ]+)+/i, ''), out = (what: MoneyAsk['what'], about = ''): MoneyAsk => ({ what, about: about.trim(), period: s })
  const strip = (x = '') => x.replace(new RegExp(`\\b(?:(?:in|for|during|on|from|over|of) )?(?:the )?(?:today|yesterday|this (?:week|month|year)|last (?:week|month|year)|(?:last|past) \\d+ \\w+|so far|in total|(?:${MON})(?: 20\\d\\d)?)\\b`, 'gi'), '').replace(/\s+/g, ' ').trim().replace(/^(?:on|for|from|in|with)\s+/i, '')
  let m: RegExpMatchArray | null
  if (/^(?:(?:give|show|tell|make|create|prepare|read|get|send)(?: me| us)? )?(?:(?:my|a|an|the|our|full|short|complete|detailed) )*(?:(?:daily|weekly|monthly|yearly|annual|this (?:week|month|year)'?s?|last (?:week|month|year)'?s?|today'?s|yesterday'?s) )?(?:(?:money|financ(?:e|es|ial)|expenses?|spending|income|earnings?|cash(?: ?flow)?|budget|profit(?: and loss)?|accounts?) )+(?:and (?:income|expenses?|earnings?|spending) )?(?:reports?|summary|overview|statement|breakdown|calculations?)\b.{0,50}$/i.test(s)) return out('report')
  if (/^(?:(?:give|show|tell|make|create|prepare|read|get)(?: me| us)? )?(?:(?:my|a|an|the|our|full) )*(?:monthly|yearly|annual|month'?s) (?:report|summary)\b.{0,40}$/i.test(s)) return out('report')
  if (/^(?:how (?:is|are|was|were) my (?:money|finances?|spending|cash ?flow)|how am i doing (?:with (?:my )?money|financially)|what'?s my financial (?:situation|status))\b.{0,40}$/i.test(s)) return out('report')
  if ((m = s.match(/^(?:what|where) (?:did|do|have) (?:i|we) (?:spend|spent) (?:the )?most(?: (?:money|on))*(.{0,40})$/i) ?? s.match(/^(?:what (?:was|is) )?my (?:biggest|largest|highest) (?:expenses?|spending|cost)s?(.{0,40})$/i) ?? s.match(/^where (?:did|does|do) (?:all )?my money go(.{0,30})$/i))) return out('most')
  if ((m = s.match(/^(?:how much|what)(?: money)? (?:did|have|do) (?:i|we) (?:spend|spent|pay|paid)\b(.{0,80})$/i) ?? s.match(/^what (?:is|was|were|are) (?:my |our )?(?:total )?(?:expenses?|spending|costs?)\b(.{0,60})$/i) ?? s.match(/^(?:my )?total (?:expenses?|spending)\b(.{0,40})$/i))) return out('out', strip(m[1]))
  if ((m = s.match(/^(?:how much|what)(?: money)? (?:did|have|do) (?:i|we) (?:earn|earned|make|made|receive|received|get paid)\b(.{0,80})$/i) ?? s.match(/^what (?:is|was|were|are) (?:my |our )?(?:total )?(?:income|earnings?|revenue)\b(.{0,60})$/i) ?? s.match(/^(?:my )?total (?:income|earnings?)\b(.{0,40})$/i)) && !/\b(?:video|note|task|mistake)s?\b/i.test(m[1] ?? '')) return out('in', strip(m[1]))
  if (/^(?:how much money (?:do i have|is|have i got)(?: left)?|how much (?:do i have left|(?:money )?(?:did i (?:save|keep)|have i saved))|what(?:'s| is| was) my (?:balance|profit|savings?|net(?: income)?)|(?:my |calculate (?:my )?)?(?:balance|profit)|am i (?:saving|losing) money|did i (?:make|save) (?:a )?(?:profit|money))(?: (?:left|over|so far|today|this|last|in|for|of).{0,30})?$/i.test(s)) return out('left')
  if (/^(?:show|list|read|tell|give)(?: me)? (?:all )?(?:my |the )?(?:last |latest |recent )?(?:expenses?|spendings?|incomes?|earnings?|transactions?|payments?)\b.{0,40}$/i.test(s)) return out('list')
  if (/(?:কত|কতো) (?:টাকা )?(?:খরচ|ব্যয়)|খরচ কত|(?:খরচের|টাকার) (?:হিসাব|হিসেব|রিপোর্ট)/.test(s)) return out(/হিসাব|হিসেব|রিপোর্ট/.test(s) ? 'report' : 'out')
  if (/(?:কত|কতো) (?:টাকা )?(?:আয়|আয়|ইনকাম)|আয় কত/.test(s)) return out('in')
  return null
}

export interface MoneyFix { do: 'delete' | 'change'; /** "that", "last", or words of the entry. */ which: string; cents?: number; currency?: string; category?: string; kind?: 'in' | 'out' }
const THING = "(?:(that|it|this|that one)|(?:(?:the|my) )?(?:(last|latest|previous) )?(?:(.{2,40}?) )?(expenses?|incomes?|earnings?|payments?|transactions?|entry|cost))"
/** Words about an entry that is already there: a wrong amount, another category, or away with it. */
export function moneyFix(raw: string, categories: string[]): MoneyFix | null {
  const s = digits(raw.trim().replace(/[.!]+$/, '').replace(/’/g, "'")).replace(/^(?:(?:no|sorry|oh|wait|actually|ok(?:ay)?|please|can you|could you)[, ]+)+/i, ''), which = (m: RegExpMatchArray) => (m[1] ? 'that' : m[3] && !/^(?:a|an|the|my|new)$/i.test(m[3]) ? m[3].replace(/^(?:the|my) /i, '') : m[2] || m[3] === undefined ? 'last' : m[3])
  let m: RegExpMatchArray | null
  if ((m = s.match(new RegExp(`^(?:delete|remove|cancel|erase|take out) ${THING}$`, 'i')))) return { do: 'delete', which: which(m) }
  if ((m = s.match(new RegExp(`^(?:change|correct|fix|make|set|update) ${THING}(?: to| as|:)? (.+)$`, 'i')))) { const a = amount(m[5]!); if (a && !a.rest.replace(/\b(?:not|instead|of|from)\b.*$/i, '').trim()) return { do: 'change', which: which(m), cents: a.cents, ...(a.currency && { currency: a.currency }) } }
  if ((m = s.match(/^(?:it|that) (?:was|is|cost|should be)(?: actually| only)? (.+?)(?:,? (?:not|instead of) .+)?$/i))) { const a = amount(m[1]!); if (a && !a.rest) return { do: 'change', which: 'that', cents: a.cents, ...(a.currency && { currency: a.currency }) } }
  if ((m = s.match(/^(?:it|that) (?:was|is)(?: actually)? (?:an? |my )?(income|earning|expense)s?$/i))) return { do: 'change', which: 'that', kind: /^exp/i.test(m[1]!) ? 'out' : 'in' }
  if ((m = s.match(new RegExp(`^(?:put|move|file|mark|count|change|set) ${THING} (?:under|in|into|as|to|for) (?:the )?(.+?)(?: category)?$`, 'i')) ?? s.match(/^(it|that)()()() (?:was|is|belongs)(?: for| to| under| in)? (?:the )?(.+?)(?: category)?$/i))) { const c = categories.find((x) => x.toLowerCase() === m![5]!.toLowerCase()) ?? (m[5]!.split(' ').length < 3 ? categories.find((x) => x.toLowerCase().split(/ and | /).includes(m![5]!.toLowerCase())) : undefined); if (c) return { do: 'change', which: which(m), category: c } }
  return null
}
