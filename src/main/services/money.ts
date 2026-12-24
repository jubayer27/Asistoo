import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { toCsv } from '@shared/csv'
import { addDays, dayLabel, fromDay, toDay } from '@shared/dates'
import { categoryOf, CURRENCIES, currencyOfZone, earlier, EARNED, period, sayMoney, span, SPENT, type MoneyAsk, type MoneyEntry, type MoneyInput, type MoneyPage, type MoneyReport, type Share, type Span } from '@shared/money'
import type { Db } from '../db/open'

type Row = Record<string, any>
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** A name such as Grab or YouTube keeps its capital letter in a sentence. */
const plainWord = (s: string) => /^[A-Z][a-z]+(?: [a-z]|$)/.test(s) && !/^(?:Grab|Uber|Pathao|Netflix|Spotify|Canva|Adobe|Facebook|Instagram|Google|Shopee|Lazada|Amazon|Upwork|Fiverr)\b/.test(s)
const day = z.string().regex(/^\d{4}-\d\d-\d\d$/, 'Choose a date').refine((d) => toDay(fromDay(d)) === d, 'That date does not exist')
const input = z.object({ day: day.optional(), kind: z.enum(['in', 'out']), cents: z.number().int().min(1, 'Enter an amount').max(1e14, 'That amount is too large'), currency: z.enum(CURRENCIES.map((c) => c[0]) as [string, ...string[]]).optional(), category: z.string().trim().max(40).optional(), note: z.string().trim().max(200).optional() })

/** What was earned and spent. Only what the user enters: it never connects to a bank. */
export class Money {
  constructor(private db: Db, private prefs: { get(key: string): string; set(key: string, v: string): void }, private now: () => Date = () => new Date()) {}
  private rows(sql: string, ...a: unknown[]) { return this.db.prepare(sql).all(...a) as Row[] }
  private today() { return toDay(this.now()) }
  private entry(r: Row): MoneyEntry { return { id: r.id, day: r.day, kind: r.kind, cents: r.cents, currency: r.currency, category: r.category, note: r.note } }

  currency() { return this.prefs.get('currency') || currencyOfZone(Intl.DateTimeFormat().resolvedOptions().timeZone) }
  setCurrency(c: string) { this.prefs.set('currency', input.shape.currency.unwrap().parse(c)) }
  /** A category the user once chose for the same thing wins over the usual one. */
  private category(note: string, kind: 'in' | 'out') {
    const was = note && this.rows('SELECT category FROM money WHERE kind = ? AND lower(note) = lower(?) AND deleted_at IS NULL ORDER BY chosen DESC, created_at DESC LIMIT 1', kind, note)[0]
    return was ? (was.category as string) : categoryOf(note, kind)
  }
  add(raw: MoneyInput): MoneyEntry {
    const e = input.parse(raw), id = randomUUID(), note = e.note ? e.note.charAt(0).toUpperCase() + e.note.slice(1) : ''
    if (e.day && e.day > addDays(this.today(), 366)) throw new Error('That date is too far away')
    this.db.prepare('INSERT INTO money (id, day, kind, cents, currency, category, chosen, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, e.day ?? this.today(), e.kind, e.cents, e.currency ?? this.currency(), e.category || this.category(note, e.kind), +!!e.category, note, this.now().toISOString())
    return this.get(id)!
  }
  get(id: string): MoneyEntry | null { const r = this.rows('SELECT * FROM money WHERE id = ? AND deleted_at IS NULL', id)[0]; return r ? this.entry(r) : null }
  change(id: string, raw: Partial<MoneyInput>) {
    const e = input.partial().parse(raw), old = this.get(z.string().parse(id))
    if (!old) throw new Error('This entry no longer exists')
    const n = { ...old, ...Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined)) }
    this.db.prepare('UPDATE money SET day = ?, kind = ?, cents = ?, currency = ?, category = ?, chosen = max(chosen, ?), note = ? WHERE id = ?').run(n.day, n.kind, n.cents, n.currency, n.category || 'Other', +(e.category !== undefined), n.note, id)
  }
  remove(ids: string[]) { for (const id of ids) this.db.prepare('UPDATE money SET deleted_at = ? WHERE id = ?').run(this.now().toISOString(), id) }
  restore(ids: string[]) { for (const id of ids) this.db.prepare('UPDATE money SET deleted_at = NULL WHERE id = ?').run(id) }
  purge() { this.db.prepare('DELETE FROM money WHERE deleted_at < ?').run(new Date(this.now().getTime() - 30 * 86_400_000).toISOString()) }
  any() { return !!this.rows('SELECT 1 FROM money WHERE deleted_at IS NULL LIMIT 1')[0] }
  latest(): MoneyEntry | null { const r = this.rows('SELECT * FROM money WHERE deleted_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1')[0]; return r ? this.entry(r) : null }
  list(from: string, to: string): MoneyEntry[] { return this.rows('SELECT * FROM money WHERE day BETWEEN ? AND ? AND deleted_at IS NULL ORDER BY day DESC, created_at DESC, rowid DESC', from, to).map((r) => this.entry(r)) }
  private categories(kind: 'in' | 'out') { return [...new Set([...(kind === 'in' ? EARNED : SPENT), ...this.rows('SELECT DISTINCT category FROM money WHERE kind = ? AND deleted_at IS NULL ORDER BY category', kind).map((r) => r.category as string)])] }

  report(s: Span): MoneyReport {
    const today = this.today(), currency = this.currency(), all = this.list(s.from, s.to), own = all.filter((e) => e.currency === currency), sum = (l: MoneyEntry[], k: 'in' | 'out') => l.reduce((n, e) => n + (e.kind === k ? e.cents : 0), 0)
    const shares = (k: 'in' | 'out'): Share[] => { const m = new Map<string, number>(), total = sum(own, k); for (const e of own) if (e.kind === k) m.set(e.category, (m.get(e.category) ?? 0) + e.cents); return [...m].map(([name, cents]) => ({ name, cents, share: total ? cents / total : 0 })).sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name)) }
    // A period that is not over yet is compared with the same number of days before.
    const b = earlier(s, today), open = s.to > today && s.from <= today, days = Math.round((fromDay(today).getTime() - fromDay(s.from).getTime()) / 86_400_000), till = open && addDays(b.from, days) < b.to ? addDays(b.from, days) : b.to
    const old = s.from > '2000-01-01' ? this.list(b.from, till).filter((e) => e.currency === currency) : []
    const others = [...new Set(all.map((e) => e.currency))].filter((c) => c !== currency).sort().map((c) => { const l = all.filter((e) => e.currency === c); return { currency: c, in: sum(l, 'in'), out: sum(l, 'out') } })
    const first = s.from > '2000-01-01' ? s.from : own.at(-1)?.day ?? today, size = Math.round((fromDay(s.to).getTime() - fromDay(first).getTime()) / 86_400_000) + 1, steps: MoneyReport['steps'] = []
    if (size > 1) {
      const m = new Map<string, MoneyEntry[]>(), key = (d: string) => (size > 62 ? d.slice(0, 7) : d)
      for (const e of own) m.set(key(e.day), [...(m.get(key(e.day)) ?? []), e])
      if (size > 62) for (let d = new Date(fromDay(first).getFullYear(), fromDay(first).getMonth(), 1); toDay(d) <= s.to && steps.length < 60; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) { const k = toDay(d).slice(0, 7), l = m.get(k) ?? []; steps.push({ key: k, label: d.toLocaleDateString('en-GB', { month: 'short', ...(size > 366 && { year: '2-digit' }) }), in: sum(l, 'in'), out: sum(l, 'out') }) }
      else for (let i = 0; i < size; i++) { const d = addDays(first, i), l = m.get(d) ?? []; steps.push({ key: d, label: fromDay(d).toLocaleDateString('en-GB', size <= 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' }), in: sum(l, 'in'), out: sum(l, 'out') }) }
    }
    const i = sum(own, 'in'), o = sum(own, 'out')
    return { from: s.from, to: s.to, label: s.label, currency, in: i, out: o, left: i - o, count: all.length, spent: shares('out'), earned: shares('in'), before: old.length ? { label: till < b.to ? `by the same day ${b.label}` : b.label, in: sum(old, 'in'), out: sum(old, 'out') } : null, steps, biggest: own.filter((e) => e.kind === 'out').sort((a, c) => c.cents - a.cents)[0] ?? null, others }
  }
  page(s: Span): MoneyPage { return { report: this.report(s), entries: this.list(s.from, s.to), currency: this.currency(), categories: { in: this.categories('in'), out: this.categories('out') } } }
  /** The entry that was meant: the last one, or the newest with these words. */
  which(words: string): MoneyEntry {
    const all = this.rows('SELECT * FROM money WHERE deleted_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 2000').map((r) => this.entry(r)), w = words.toLowerCase(), e = w === 'last' || w === 'that' ? all[0] : all.find((x) => x.note.toLowerCase().includes(w)) ?? all.find((x) => x.category.toLowerCase().includes(w))
    if (!e) throw new Error(all.length ? `There is no entry about “${words}”.` : 'You have not told me about any money yet.')
    return e
  }
  name(e: { kind: string; cents: number; currency: string; note: string }) { const n = e.note && plainWord(e.note) ? e.note.charAt(0).toLowerCase() + e.note.slice(1) : e.note; return `${sayMoney(e.cents, e.currency)}${!n ? '' : e.kind === 'in' ? (/ from /.test(n) ? ` ${n}` : ` from ${n.replace(/^(?=(?:client|customer|partner|student|friend|brand|sponsor)\b)/, 'a ')}`) : ` for ${n}`}` }
  /** A question about money, answered in a few spoken sentences. */
  answer(q: MoneyAsk): string {
    if (!this.any()) return 'You have not told me about any money yet. Just say it, for example: "I spent 50 on lunch" or "I earned 500 from a client".'
    const now = this.now(), today = this.today(), s = period(q.period, now) ?? span('month', today, today), r = this.report(s), say = (n: number) => sayMoney(n, r.currency), at = cap(s.label), extra = r.others.length ? ` Not counted in this: ${r.others.map((o) => [o.out && `${sayMoney(o.out, o.currency)} spent`, o.in && `${sayMoney(o.in, o.currency)} earned`].filter(Boolean).join(' and ')).join(', ')}.` : ''
    if (!r.count) return `There is nothing written down ${s.label}.`
    if ((q.what === 'out' || q.what === 'in') && q.about) {
      const a = q.about.toLowerCase().replace(/^(?:my|the) /, ''), own = this.list(s.from, s.to).filter((e) => e.kind === q.what), group = categoryOf(a, q.what), exact = own.filter((e) => e.category.toLowerCase() === a), note = own.filter((e) => e.note.toLowerCase().includes(a)), l = exact.length ? exact : note.length ? note : group !== 'Other' ? own.filter((e) => e.category === group) : [], sums = new Map<string, number>()
      for (const e of l) sums.set(e.currency, (sums.get(e.currency) ?? 0) + e.cents)
      return l.length ? `${at} you ${q.what === 'in' ? 'earned' : 'spent'} ${[...sums].map(([c, n]) => sayMoney(n, c)).join(' and ')} ${q.what === 'in' ? 'from' : 'on'} ${q.about}${l.length > 1 ? `, in ${l.length} entries` : ''}.` : `There is nothing about ${q.about} written down ${s.label}.`
    }
    const top = (l: Share[], n: number) => l.slice(0, n).map((x) => `${say(x.cents)} ${x.name === 'Other' ? 'for other things' : `for ${x.name.toLowerCase().replace('youtube', 'YouTube')}`}`), and = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] ?? '')
    const compare = (a: number, b: number, more: string, less: string) => { const x = Math.round((Math.abs(a - b) / b) * 100); return !b || !r.before ? '' : x < 3 ? ` That is about the same as ${r.before.label}.` : ` That is ${x}% ${a > b ? more : less} than ${r.before.label}.` }
    if (q.what === 'out') return `${r.out ? `${at} you spent ${say(r.out)}${r.spent.length > 1 ? `: ${and(top(r.spent, 3))}${r.spent.length > 3 ? ', and the rest for other things' : ''}` : ''}.${compare(r.out, r.before?.out ?? 0, 'more', 'less')}` : `${at} you spent nothing that I know of.`}${extra}`
    if (q.what === 'in') return `${r.in ? `${at} you earned ${say(r.in)}${r.earned.length > 1 ? `: ${and(r.earned.slice(0, 3).map((x) => `${say(x.cents)} from ${x.name === 'YouTube' ? x.name : x.name.toLowerCase()}`))}` : ''}.${compare(r.in, r.before?.in ?? 0, 'more', 'less')}` : `${at} there is no income written down.`}${extra}`
    if (q.what === 'most') return r.spent.length ? `${at} most went to ${r.spent[0]!.name.toLowerCase()}: ${say(r.spent[0]!.cents)}, which is ${Math.round(r.spent[0]!.share * 100)}% of what you spent.${r.biggest ? ` The biggest single expense was ${this.name(r.biggest)}.` : ''}${extra}` : `${at} you spent nothing that I know of.${extra}`
    const left = r.left < 0 ? `You spent ${say(-r.left)} more than you earned` : r.in ? `You have ${say(r.left)} left` : ''
    if (q.what === 'left') return `${at} you earned ${say(r.in)} and spent ${say(r.out)}. ${left || 'There is no income written down'}. This counts only what you told me.${extra}`
    if (q.what === 'list') { const l = this.list(s.from, s.to).filter((e) => !/\b(?:expenses?|spendings?|payments?)\b/i.test(q.period) || e.kind === 'out').filter((e) => !/\b(?:incomes?|earnings?)\b/i.test(q.period) || e.kind === 'in'); return l.length ? `${at}: ${l.slice(0, 8).map((e) => `${this.name(e)}${e.day === today ? '' : ` (${dayLabel(e.day, today).toLowerCase() === 'yesterday' ? 'yesterday' : dayLabel(e.day, today)})`}`).join(', ')}${l.length > 8 ? `, and ${l.length - 8} more on the Money page` : ''}.` : `There is nothing of that written down ${s.label}.` }
    return [`${at} you earned ${say(r.in)} and spent ${say(r.out)}.${left ? ` ${left}.` : ''}`, r.spent.length ? `The most went to ${and(r.spent.slice(0, 3).map((x) => `${x.name.toLowerCase()}, ${say(x.cents)}`))}.` : '', r.before?.out ? `You spent${compare(r.out, r.before.out, 'more', 'less').replace(/^ That is/, '')}` : '', r.biggest && r.count > 3 ? `The biggest expense was ${this.name(r.biggest)}.` : ''].filter(Boolean).join(' ') + extra
  }
  csv(s: Span) { return toCsv([['Date', 'Type', 'Amount', 'Currency', 'Category', 'Note'], ...this.list(s.from, s.to).reverse().map((e) => [e.day, e.kind === 'in' ? 'Income' : 'Expense', (e.cents / 100).toFixed(2), e.currency, e.category, e.note])]) }
  exportAll() { return { money: this.rows('SELECT day, kind, cents, currency, category, note FROM money WHERE deleted_at IS NULL ORDER BY day') } }
}
