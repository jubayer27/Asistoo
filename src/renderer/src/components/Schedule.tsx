import { useState } from 'react'
import { isZone, myZone, offerText, spread } from '@shared/calendar'
import { addDays, dayLabel, timeLabel, toDay, toTime } from '@shared/dates'
import { api, useLive, useUi } from '../lib'
import { Modal } from './form'

export interface ScheduleStart { title?: string; name?: string; email?: string; personId?: string; /** Puts the text into a reply that is already open. */ offer?: (text: string) => void }
const ZONES = Intl.supportedValuesOf('timeZone')

/** Finds free times, then offers them to someone or books one. */
export function Schedule({ from, close }: { from: ScheduleStart; close: () => void }) {
  const ui = useUi()
  const [minutes, setMinutes] = useState(30)
  const [zone, setZone] = useState('')
  const [start, setStart] = useState(() => toDay(new Date()))
  const [whole, setWhole] = useState<string[]>([])
  const [picked, setPicked] = useState<string[]>([])
  const days = useLive(() => api.freeTimes({ minutes, from: start, days: 14 }), [minutes, start])
  const today = toDay(new Date()), text = () => offerText(picked, minutes, zone)
  const other = isZone(zone) && zone !== myZone() ? zone : null
  /** What the time is for them, and whether most people would be asleep. */
  const theirs = (s: string) => {
    const d = new Date(s), hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: other!, hour: '2-digit', hourCycle: 'h23' }).format(d))
    return { text: new Intl.DateTimeFormat(undefined, { timeZone: other!, weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(d), night: hour < 7 || hour >= 22 }
  }
  /** Times in their day come first. Days without any still show what is free. */
  const awakeFirst = (slots: string[]) => { const awake = other ? slots.filter((s) => !theirs(s).night) : slots; return awake.length ? awake : slots }
  const toggle = (s: string) => setPicked((p) => (p.includes(s) ? p.filter((x) => x !== s) : [...p, s]))
  const book = () => { close(); ui.editEvent({ title: from.title ?? (from.name ? `Call with ${from.name}` : ''), start: picked[0], end: new Date(Date.parse(picked[0]!) + minutes * 60_000).toISOString(), personId: from.personId, email: from.email, invite: !!from.email }) }
  return (
    <Modal title={from.name ? `Find a time with ${from.name}` : 'Find a time'} close={close}>
      <div className="stack">
        <div className="when"><label>Length<select value={minutes} onChange={(e) => { setMinutes(Number(e.target.value)); setPicked([]) }}>{[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></label>
          <label>Their time zone, if different<input list="zones" placeholder={myZone()} value={zone} onChange={(e) => setZone(e.target.value.trim())} /></label><datalist id="zones">{ZONES.map((z) => <option key={z}>{z}</option>)}</datalist></div>
        {zone && !isZone(zone) && <p className="now">Choose a time zone from the list, such as Asia/Dhaka.</p>}
        {other && <p className="soft">The small text is the time for {from.name ?? 'them'}.</p>}
        <div className="slots">{days?.slice(0, 6).map(({ day, slots }) => { const all = whole.includes(day), show = all ? slots : [...new Set([...spread(awakeFirst(slots)), ...picked.filter((p) => slots.includes(p))])].sort(); return (
          <div key={day}><b>{dayLabel(day, today)}</b><div>{show.map((s) => { const t = other && theirs(s); return <button key={s} type="button" className={t && t.night ? 'night' : ''} aria-pressed={picked.includes(s)} onClick={() => toggle(s)}>{timeLabel(toTime(new Date(s)))}{t && <small>{t.text}{t.night ? ', night' : ''}</small>}</button> })}
            {!all && slots.length > show.length && <button type="button" className="link" onClick={() => setWhole((w) => [...w, day])}>{slots.length - show.length} more</button>}</div></div>) })}
          {days && !days.length && <p className="none">No free time in these two weeks. You can change your working hours in Settings.</p>}</div>
        <div className="when"><button type="button" className="btn small" disabled={start === today} onClick={() => setStart(today)}>First free days</button><button type="button" className="btn small" onClick={() => setStart(addDays(days?.[5]?.day ?? addDays(start, 13), 1))}>Later days</button></div>
        <p className="soft">{picked.length ? `${picked.length} ${picked.length === 1 ? 'time' : 'times'} chosen. ${picked.length === 1 ? 'Offer it, or book it now.' : 'Offer them, or choose only one to book it.'}` : 'These fit your working hours and leave a gap around other meetings. Choose one or more.'}</p>
        <footer>
          <button type="button" className="btn" disabled={!picked.length} onClick={() => ui.run(async () => { await navigator.clipboard.writeText(text()); ui.toast({ text: 'Copied. Paste it into WhatsApp or anywhere else.' }) })}>Copy as text</button>
          {(from.offer || (from.email && ui.hasMail)) && <button type="button" className="btn" disabled={!picked.length} onClick={() => { const t = text(); close(); if (from.offer) from.offer(t); else ui.writeEmail(from.email!, from.name ?? '', t) }}>Offer by email</button>}
          <button type="button" className="btn primary" disabled={picked.length !== 1} onClick={book}>Book this time</button>
        </footer>
      </div>
    </Modal>
  )
}
