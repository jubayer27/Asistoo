import { ArrowLeft, CalendarOff, Mic, Plus, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { addDays, dayLabel, fromDay, timeLabel, toDay } from '@shared/dates'
import { DAY_NAMES, SLOT_KINDS, type Slot, type SlotInput, type SlotKind } from '@shared/schedule'
import { Modal } from '../components/form'
import { api, useLive, useUi } from '../lib'
import { startOfWeek } from './CalendarPage'

type Edit = { id: string | null; from: SlotInput }
const EMPTY: SlotInput = { title: '', kind: 'class', days: [], from: '09:00', to: '10:00', place: '', start: null, until: null }

/** The week that comes back: classes, shifts, office hours. */
export function SchedulePage() {
  const ui = useUi(), today = toDay(new Date()), data = useLive(() => api.getSchedule(), []), read = useLive(async () => ({ at: await api.getBriefing() }), []), [say, setSay] = useState(''), [busy, setBusy] = useState(false), [edit, setEdit] = useState<Edit | null>(null), [off, setOff] = useState(false)
  if (!data) return null
  const days = Array.from({ length: 7 }, (_, i) => fromDay(addDays(startOfWeek(today), i)).getDay()), first = data.slots.map((s) => s.from).sort()[0]
  const tell = async () => {
    setBusy(true); const said = say.trim(), known = /^(?:i |my |on |add|cancel|move|delete|remove|clear|no |what|when|how|change|undo|every |next )/i.test(said), m = await ui.run(() => api.askAssistant(known ? said : `add to my schedule: ${said}`))
    setBusy(false); if (m) setSay('')
    if (m?.acts.some((a) => a.state === 'waiting')) ui.go('assistant'); else if (m) ui.toast({ text: m.text })
  }
  const remove = (s: Slot) => ui.run(async () => { await api.deleteSlot(s.id); setEdit(null); ui.toast({ text: `${s.title} removed from ${DAY_NAMES[s.day]}`, undo: () => void ui.run(() => api.restoreSlot(s.id)) }) })
  return <div className="page wide week-page">
    <button className="link back" onClick={() => ui.go('calendar')}><ArrowLeft size={14} />Calendar</button>
    <header className="head split"><h1>Weekly schedule</h1><div className="tools"><button className="btn small" onClick={() => ui.run(() => api.openTalk())}><Mic size={14} />Say it</button>{!!data.slots.length && <button className="btn small" onClick={() => setOff(true)}><CalendarOff size={14} />Days off</button>}<button className="btn small primary" onClick={() => setEdit({ id: null, from: EMPTY })}><Plus size={14} />Add</button></div></header>
    <form className="quick" onSubmit={(e) => { e.preventDefault(); if (say.trim() && !busy) void tell() }}><Plus size={17} aria-hidden /><input aria-label="Say or write your week" placeholder={busy ? 'One moment…' : 'Physics every Monday and Wednesday from 9 to 10:30 in room B12'} maxLength={2000} disabled={busy} value={say} onChange={(e) => setSay(e.target.value)} /></form>
    {!data.slots.length ? <div className="empty"><h2>Your week is empty</h2><p>Add your classes, shifts or office hours once. They appear in your calendar every week, you are reminded before each one, and your morning briefing tells you what is on.</p><p>Write it in the line above, or choose “Say it” and tell your whole week in one go.</p></div>
      : <div className="week-cols">{days.map((d) => { const l = data.slots.filter((s) => s.day === d); return <section key={d} aria-label={DAY_NAMES[d]} className={`${fromDay(today).getDay() === d ? 'is-today' : ''} ${l.length ? '' : 'free'}`}>
        <h2>{DAY_NAMES[d]}<button className="icon" aria-label={`Add on ${DAY_NAMES[d]}`} title={`Add on ${DAY_NAMES[d]}`} onClick={() => setEdit({ id: null, from: { ...EMPTY, days: [d] } })}><Plus size={14} /></button></h2>
        {l.map((s) => <button key={s.id} className="week-slot" onClick={() => setEdit({ id: s.id, from: { title: s.title, kind: s.kind, days: [s.day], from: s.from, to: s.to, place: s.place, start: null, until: s.until } })}>
          <small><i>{timeLabel(s.from)} to</i> <i>{timeLabel(s.to)}</i></small><b>{s.title}</b>{about(s) && <span>{about(s)}</span>}{s.until && <span>Until {dayLabel(s.until, today)}</span>}</button>)}</section> })}</div>}
    {!!data.off.length && <section><h2>Days off</h2><div className="files">{data.off.map((d) => <span key={d} className="file">{fromDay(d).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' })}<button aria-label={`Bring back ${d}`} title="Bring this day back" onClick={() => ui.run(() => api.scheduleOn(d))}><X size={13} /></button></span>)}</div></section>}
    {!!data.slots.length && read && <section><h2>Morning briefing</h2><div className="hours"><div><label className="tick"><input type="checkbox" className="box" checked={!!read.at} onChange={(e) => { const on = e.target.checked; void ui.run(() => api.setBriefing(on ? before(first ?? '09:00') : null)) }} />Read me my day every morning</label>
      {read.at ? <input type="time" aria-label="Time of the morning briefing" value={read.at} onChange={(e) => { const v = e.target.value; if (v) void ui.run(() => api.setBriefing(v)) }} /> : <span className="soft">Off</span>}</div></div><small className="soft">How many classes you have, which ones, when and where, and then the rest of your day.</small></section>}
    {edit && <SlotForm edit={edit} close={() => setEdit(null)} remove={() => { const s = data.slots.find((x) => x.id === edit.id); if (s) void remove(s) }} />}
    {off && <OffForm close={() => setOff(false)} />}
  </div>
}
/** The kind, where the name does not say it, and the room. */
const about = (s: Slot) => [['class', 'other'].includes(s.kind) || s.title.toLowerCase().includes(SLOT_KINDS[s.kind].toLowerCase()) ? '' : SLOT_KINDS[s.kind], s.place].filter(Boolean).join(', ')
/** A good hour before the first thing of the week. */
const before = (t: string) => { const n = Math.min(510, Math.max(360, Math.floor((Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) - 75) / 30) * 30)); return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}` }

function SlotForm({ edit, close, remove }: { edit: Edit; close: () => void; remove: () => void }) {
  const ui = useUi(), [f, setF] = useState(edit.from), set = (p: Partial<SlotInput>) => setF({ ...f, ...p }), days = Array.from({ length: 7 }, (_, i) => fromDay(addDays(startOfWeek(toDay(new Date())), i)).getDay())
  return <Modal title={edit.id ? 'Edit entry' : 'Add to your week'} close={close}><form className="stack event-form" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { await api.saveSlot(edit.id, f); close() }) }}>
    <label>Name<input autoFocus={!edit.id} required maxLength={120} placeholder="Physics" value={f.title} onChange={(e) => set({ title: e.target.value })} /></label>
    <div className="who"><span>Days</span><div className="chips flat" role="group" aria-label="Days">{days.map((d) => <button key={d} type="button" aria-label={DAY_NAMES[d]} aria-pressed={f.days.includes(d)} onClick={() => set({ days: f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d] })}>{DAY_NAMES[d]!.slice(0, 3)}</button>)}</div></div>
    <div className="when"><label>From<input type="time" required value={f.from} onChange={(e) => set({ from: e.target.value })} /></label><label>To<input type="time" required value={f.to} onChange={(e) => set({ to: e.target.value })} /></label>
      <label>Kind<select value={f.kind} onChange={(e) => set({ kind: e.target.value as SlotKind })}>{Object.entries(SLOT_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label></div>
    {f.from && f.to && f.to < f.from && <p className="soft">This goes on until the next day.</p>}
    <label>Room or place<input maxLength={200} placeholder="Room B12" value={f.place} onChange={(e) => set({ place: e.target.value })} /></label>
    <div className="when"><label>Last day (optional)<input type="date" min={toDay(new Date())} value={f.until ?? ''} onChange={(e) => set({ until: e.target.value || null })} /></label></div>
    <footer>{edit.id && <button type="button" className="btn left" onClick={remove}><Trash2 size={14} />Remove</button>}<button type="button" className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={!f.title.trim() || !f.days.length || !f.from || !f.to}>Save</button></footer>
  </form></Modal>
}

function OffForm({ close }: { close: () => void }) {
  const ui = useUi(), today = toDay(new Date()), [from, setFrom] = useState(today), [to, setTo] = useState(today)
  return <Modal title="Days off" close={close}><form className="stack event-form" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { await api.scheduleOff(from, to); close() }) }}>
    <p className="soft">For a holiday or leave. Your schedule is taken out on these days and goes on afterwards.</p>
    <div className="when"><label>First day<input type="date" required min={today} value={from} onChange={(e) => { const v = e.target.value; setFrom(v); if (v > to) setTo(v) }} /></label><label>Last day<input type="date" required min={from} value={to} onChange={(e) => setTo(e.target.value)} /></label></div>
    <footer><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={!from || to < from}>Take them off</button></footer></form></Modal>
}
