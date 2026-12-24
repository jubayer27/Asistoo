import { ChevronLeft, ChevronRight, Download, Plus, Trash2 } from 'lucide-react'
import { useState, type KeyboardEvent } from 'react'
import { addDays, dayLabel, fromDay, toDay } from '@shared/dates'
import { CURRENCIES, earlier, span, type MoneyEntry, type MoneyInput, type MoneyQuery, type MoneyReport, type Share } from '@shared/money'
import { Modal } from '../components/form'
import { api, useLive, useUi } from '../lib'

type Unit = 'week' | 'month' | 'year' | 'other'
const UNITS: [Unit, string][] = [['week', 'Week'], ['month', 'Month'], ['year', 'Year'], ['other', 'Dates']]
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const show = (cents: number, currency: string) => new Intl.NumberFormat('en', { style: 'currency', currency, minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(cents / 100)
const cents = (s: string) => Math.round(Number(s.replace(/[,\s]/g, '')) * 100)

export function MoneyPage() {
  const ui = useUi(), today = toDay(new Date())
  const [unit, setUnit] = useState<Unit>('month'), [at, setAt] = useState(today), [dates, setDates] = useState({ from: addDays(today, -29), to: today }), [edit, setEdit] = useState<MoneyEntry | null>(null)
  const q: MoneyQuery = unit === 'other' ? dates : { unit, at }, page = useLive(() => api.money(q), [JSON.stringify(q)])
  if (!page) return null
  const r = page.report, now = unit !== 'other' ? span(unit, at, today) : null, title = now ? cap(now.label.replace(/^in /, '')) : 'Chosen days', change = r.before?.out ? Math.round(((r.out - r.before.out) / r.before.out) * 100) : null
  const remove = (e: MoneyEntry) => ui.run(async () => { await api.deleteMoney(e.id); setEdit(null); ui.toast({ text: 'Entry deleted', undo: () => void ui.run(() => api.restoreMoney(e.id)) }) })
  return <div className="page money">
    <header className="head split"><div><h1>Money</h1><p>Say “I spent 50 on lunch” or add it here. It stays on this computer.</p></div>
      <div className="tools"><select aria-label="Currency" value={page.currency} onChange={(e) => { const v = e.target.value; void ui.run(() => api.setCurrency(v)) }}>{CURRENCIES.map(([c, n]) => <option key={c} value={c}>{c}, {n}</option>)}</select>
        <button className="btn small" disabled={!r.count} onClick={() => ui.run(async () => { if (await api.moneyExport(q)) ui.toast({ text: 'Saved as a spreadsheet' }) })}><Download size={14} />Export</button></div></header>
    <Add currency={page.currency} today={today} />
    <div className="money-time"><div className="seg" role="group" aria-label="Time">{UNITS.map(([u, n]) => <button key={u} aria-pressed={unit === u} onClick={() => { setUnit(u); setAt(today) }}>{n}</button>)}</div>
      {now ? <><button className="icon" aria-label="Earlier" onClick={() => setAt(earlier(now, today).from)}><ChevronLeft size={17} /></button><b aria-live="polite">{title}</b><button className="icon" aria-label="Later" disabled={now.to >= today} onClick={() => setAt(addDays(now.to, 1))}><ChevronRight size={17} /></button></>
        : <><input type="date" aria-label="From" value={dates.from} onChange={(e) => e.target.value && setDates({ ...dates, from: e.target.value })} /><span className="soft">to</span><input type="date" aria-label="To" value={dates.to} onChange={(e) => e.target.value && setDates({ ...dates, to: e.target.value })} /></>}</div>
    {r.count ? <>
      <dl className="money-sum"><div><dt>Earned</dt><dd>{show(r.in, r.currency)}</dd></div>
        <div><dt>Spent</dt><dd>{show(r.out, r.currency)}</dd>{change !== null && <small>{change === 0 ? 'The same as' : `${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} than`} {r.before!.label.replace(/^in /, '')}</small>}</div>
        <div><dt>{r.left < 0 ? 'Short by' : 'Left'}</dt><dd>{show(Math.abs(r.left), r.currency)}</dd></div></dl>
      {r.others.length > 0 && <p className="soft">Not in these sums: {r.others.map((o) => [o.out && `${show(o.out, o.currency)} spent`, o.in && `${show(o.in, o.currency)} earned`].filter(Boolean).join(' and ')).join(', ')}.</p>}
      {r.steps.some((s) => s.in || s.out) && <Chart r={r} />}
      <div className="money-two">{r.spent.length > 0 && <Shares title="Where it went" list={r.spent} currency={r.currency} kind="out" />}{r.earned.length > 0 && <Shares title="Where it came from" list={r.earned} currency={r.currency} kind="in" />}</div>
      <section><h2>Entries<span className="count">{r.count}</span></h2>{page.entries.map((e) => <div key={e.id} className="row"><button className="row-main" onClick={() => setEdit(e)}><span className="row-title">{e.note || e.category}</span><small>{e.note ? `${e.category}, ` : ''}{dayLabel(e.day, today)}</small></button>
        <span className="money-of">{e.kind === 'in' ? '+' : '−'}{show(e.cents, e.currency)}</span><button className="icon" aria-label={`Delete ${e.note || e.category}`} onClick={() => remove(e)}><Trash2 size={14} /></button></div>)}</section>
    </> : <p className="none">Nothing is written down {now ? now.label : 'for these days'}.</p>}
    {edit && <Edit e={edit} categories={page.categories} close={() => setEdit(null)} remove={() => remove(edit)} />}
  </div>
}

function Add({ currency, today }: { currency: string; today: string }) {
  const ui = useUi(), [kind, setKind] = useState<'in' | 'out'>('out'), [amount, setAmount] = useState(''), [note, setNote] = useState(''), [day, setDay] = useState(today)
  return <form className="money-add" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { const n = cents(amount); if (!(n > 0)) throw new Error('Enter an amount'); await api.saveMoney({ kind, cents: n, note, day }); setAmount(''); setNote('') }) }}>
    <div className="seg" role="group" aria-label="Kind"><button type="button" aria-pressed={kind === 'out'} onClick={() => setKind('out')}>Expense</button><button type="button" aria-pressed={kind === 'in'} onClick={() => setKind('in')}>Income</button></div>
    <input inputMode="decimal" aria-label={`Amount in ${currency}`} placeholder={`0 ${currency}`} value={amount} onChange={(e) => setAmount(e.target.value)} />
    <input className="money-note" aria-label="What for" placeholder={kind === 'out' ? 'What for' : 'From whom or what'} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
    <input type="date" aria-label="Day" value={day} onChange={(e) => setDay(e.target.value || today)} /><button className="btn primary"><Plus size={15} />Add</button></form>
}

function Edit({ e, categories, close, remove }: { e: MoneyEntry; categories: { in: string[]; out: string[] }; close: () => void; remove: () => void }) {
  const ui = useUi(), [v, setV] = useState({ kind: e.kind, amount: String(e.cents / 100), currency: e.currency, category: e.category, note: e.note, day: e.day })
  return <Modal title={e.kind === 'in' ? 'Income' : 'Expense'} close={close}><form className="stack" onSubmit={(x) => { x.preventDefault(); void ui.run(async () => { const n = cents(v.amount); if (!(n > 0)) throw new Error('Enter an amount'); const { amount: _, ...rest } = v; await api.saveMoney({ id: e.id, ...rest, cents: n, ...(rest.category === e.category && { category: undefined }) }); close() }) }}>
    <div className="grid2"><label>Amount<input inputMode="decimal" value={v.amount} onChange={(x) => setV({ ...v, amount: x.target.value })} /></label><label>Currency<select value={v.currency} onChange={(x) => setV({ ...v, currency: x.target.value })}>{CURRENCIES.map(([c, n]) => <option key={c} value={c}>{c}, {n}</option>)}</select></label></div>
    <label>Note<input maxLength={200} value={v.note} onChange={(x) => setV({ ...v, note: x.target.value })} /></label>
    <div className="grid2"><label>Category<input list="money-cats" maxLength={40} value={v.category} onChange={(x) => setV({ ...v, category: x.target.value })} /><datalist id="money-cats">{categories[v.kind].map((c) => <option key={c} value={c} />)}</datalist></label><label>Day<input type="date" required value={v.day} onChange={(x) => setV({ ...v, day: x.target.value })} /></label></div>
    <label>Kind<select value={v.kind} onChange={(x) => setV({ ...v, kind: x.target.value as MoneyInput['kind'] })}><option value="out">Expense</option><option value="in">Income</option></select></label>
    <footer><button type="button" className="btn danger" onClick={remove}>Delete</button><button className="btn primary">Save</button></footer></form></Modal>
}

const Shares = ({ title, list, currency, kind }: { title: string; list: Share[]; currency: string; kind: 'in' | 'out' }) => <section><h2>{title}</h2>{list.map((s) => <div key={s.name} className="money-share"><span>{s.name}</span><span>{show(s.cents, currency)} <small>{Math.round(s.share * 100)}%</small></span><i><u className={kind} style={{ width: `${Math.max(1, (s.cents / list[0]!.cents) * 100)}%` }} /></i></div>)}</section>

/** A round number at or above the highest bar, for the axis. */
const top = (n: number) => { const p = 10 ** Math.floor(Math.log10(n)); return [1, 2, 4, 5, 10].map((x) => x * p).find((x) => x >= n)! }
function Chart({ r }: { r: MoneyReport }) {
  const [on, setOn] = useState<number | null>(null), n = r.steps.length, max = top(Math.max(...r.steps.flatMap((s) => [s.in, s.out])) / 100), axis = (v: number) => v.toLocaleString('en', { notation: max >= 10_000 ? 'compact' : 'standard' })
  const every = n > 16 ? Math.ceil(n / 6) : 1, s = on === null ? null : r.steps[on]!, earned = r.in > 0
  const key = (e: KeyboardEvent) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); setOn((x) => Math.min(n - 1, Math.max(0, (x ?? (d > 0 ? -1 : n)) + d))) } }
  return <figure className="money-chart"><figcaption>{n > 31 || r.steps[0]!.key.length === 7 ? 'By month' : 'By day'}{earned && <span><i className="in" />Earned</span>}{r.out > 0 && <span><i className="out" />Spent</span>}</figcaption>
    <div className="money-plot" tabIndex={0} role="group" aria-label="Earned and spent over time. Use the arrow keys to read each bar. The entries below have every amount." onKeyDown={key} onBlur={() => setOn(null)} onPointerLeave={() => setOn(null)}>
      {[1, 0.5, 0].map((f) => <div key={f} className="money-line" style={{ bottom: `${f * 100}%` }}><small>{axis(max * f)}</small></div>)}
      <div className="money-cols">{r.steps.map((x, i) => <div key={x.key} className={`money-col ${on === i ? 'on' : ''}`} onPointerEnter={() => setOn(i)}>{earned && <i className="in" style={{ height: `${x.in / max}%` }} />}<i className="out" style={{ height: `${x.out / max}%` }} />{i % every === 0 && <small>{x.label}</small>}</div>)}</div>
      {s && <div className="money-tip" role="status" style={{ left: `clamp(70px, ${((on! + 0.5) / n) * 100}%, calc(100% - 70px))` }}><small>{s.key.length === 7 ? fromDay(`${s.key}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : fromDay(s.key).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</small>{earned && <div><i className="in" /><b>{show(s.in, r.currency)}</b> earned</div>}<div><i className="out" /><b>{show(s.out, r.currency)}</b> spent</div></div>}
    </div></figure>
}
