import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { at, type CalEvent, type EventInput } from '@shared/calendar'
import { addDays, daysBetween, toDay, toTime } from '@shared/dates'
import { splitAddresses } from '@shared/mail'
import type { Repeat } from '@shared/types'
import { api, useLive, useUi } from '../lib'
import { Modal } from './form'

export interface EventStart { event?: CalEvent; title?: string; start?: string; end?: string; personId?: string; email?: string; invite?: boolean }
const REPEATS: [Repeat, string][] = [['none', 'Does not repeat'], ['daily', 'Every day'], ['weekdays', 'Every weekday'], ['weekly', 'Every week'], ['monthly', 'Every month']]

export function EventForm({ from, close }: { from: EventStart; close: () => void }) {
  const ui = useUi()
  const old = from.event
  const setup = useLive(() => api.calendarSetup(), [])
  const people = useLive(() => api.listPeople(), [])
  const begin = old?.start ?? from.start ?? new Date().toISOString(), finish = old?.end ?? from.end ?? begin, allDayAtFirst = !!old?.allDay
  const [f, setF] = useState({
    title: old?.title ?? from.title ?? '', allDay: allDayAtFirst, location: old?.location ?? '', about: old?.about ?? '', busy: old?.busy ?? true, repeat: old?.repeat ?? 'none' as Repeat, until: old?.repeatUntil ?? '',
    day: allDayAtFirst ? begin : toDay(new Date(begin)), endDay: allDayAtFirst ? addDays(finish, -1) : toDay(new Date(finish)), start: allDayAtFirst ? '09:00' : toTime(new Date(begin)), end: allDayAtFirst ? '10:00' : toTime(new Date(finish))
  })
  const [scope, setScope] = useState<'one' | 'all'>('one')
  const [calendar, setCalendar] = useState('')
  const [chosen, setChosen] = useState<string[]>(old?.people.map((p) => p.id) ?? (from.personId ? [from.personId] : []))
  const [kept, setKept] = useState(old?.guests.map((g) => g.email) ?? [])
  const [typed, setTyped] = useState(from.personId ? '' : from.email ?? '')
  const [invite, setInvite] = useState(from.invite ?? !!old?.guests.length)
  const [meet, setMeet] = useState(false)
  const [clash, setClash] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<typeof f>) => setF((o) => ({ ...o, ...p }))
  const calendarId = old?.calendarId ?? (calendar || setup?.calendars.find((c) => c.isDefault)?.id || 'local'), google = !!setup?.calendars.find((c) => c.id === calendarId)?.accountId
  const start = f.allDay ? f.day : f.day && f.start ? at(f.day, f.start).toISOString() : '', end = f.allDay ? f.endDay && addDays(f.endDay, 1) : f.endDay && f.end ? at(f.endDay, f.end).toISOString() : ''
  const right = !!start && !!end && end > start
  useEffect(() => {
    let live = true
    if (!f.allDay && right) api.conflicts(start, end, old?.id ?? null).then((c) => { if (live) setClash(c) }, () => {}); else setClash([])
    return () => { live = false }
  }, [start, end, f.allDay])
  /** Moving the start keeps the length of the event. */
  const moveStart = (day: string, time: string) => {
    if (!day || !time || !right) return set({ day, start: time, ...(day && f.endDay < day && { endDay: day }) })
    const e = f.allDay ? null : new Date(at(day, time).getTime() + Date.parse(end) - Date.parse(start))
    set(e ? { day, start: time, endDay: toDay(e), end: toTime(e) } : { day, endDay: addDays(day, daysBetween(f.day, f.endDay)) })
  }
  const known = chosen.flatMap((id) => people?.find((p) => p.id === id) ?? [])
  const guests = [...new Set([...kept, ...(invite ? [...known.map((p) => p.email), ...splitAddresses(typed)] : [])].filter(Boolean).map((g) => g.toLowerCase()))]
  const canInvite = google || ui.hasMail, notify = invite && canInvite && guests.length > 0
  const submit = async () => {
    setBusy(true)
    const input: EventInput = { ...(old && { id: old.id, scope: old.repeats ? scope : 'one' }), calendarId, title: f.title, start, end, allDay: f.allDay, repeat: f.repeat, repeatUntil: f.repeat === 'none' ? null : f.until || null, location: f.location, about: f.about, busy: f.busy, guests, personIds: chosen, meet: meet && google, notify }
    const id = await ui.run(() => api.saveEvent(input))
    setBusy(false)
    if (id === undefined) return
    close()
    ui.toast({ text: notify ? `Saved. ${guests.length === 1 ? `${guests[0]} was` : `${guests.length} guests were`} told by email.` : old ? 'Event saved' : 'Event added' })
    if (old && id) ui.openEvent(id)
  }
  return (
    <Modal title={old ? 'Edit event' : 'New event'} close={close}>
      <form className="stack event-form" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        {old?.repeats && <div className="seg" role="group" aria-label="Change"><button type="button" aria-pressed={scope === 'one'} onClick={() => setScope('one')}>This date only</button><button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>Every date</button></div>}
        <label>Title<input autoFocus required maxLength={500} value={f.title} onChange={(e) => set({ title: e.target.value })} /></label>
        <div className="when">
          <label>{f.allDay ? 'First day' : 'Date'}<input type="date" required value={f.day} onChange={(e) => moveStart(e.target.value, f.start)} /></label>
          {!f.allDay && <><label>From<input type="time" required value={f.start} onChange={(e) => moveStart(f.day, e.target.value)} /></label>
            <label>To<input type="time" required value={f.end} onChange={(e) => set({ end: e.target.value, ...(f.endDay === f.day || e.target.value > f.start ? { endDay: e.target.value > f.start ? f.day : addDays(f.day, 1) } : {}) })} /></label></>}
          {(f.allDay || f.endDay !== f.day) && <label>{f.allDay ? 'Last day' : 'Ends on'}<input type="date" required min={f.day} value={f.endDay} onChange={(e) => set({ endDay: e.target.value })} /></label>}
          <label className="tick"><input type="checkbox" className="box" checked={f.allDay} onChange={(e) => set({ allDay: e.target.checked, ...(!e.target.checked && { endDay: f.day }) })} />All day</label>
        </div>
        {clash.length > 0 && <p className="now">You already have {clash.slice(0, 3).join(', ')} at this time.</p>}
        {(!old || (!old.google && (!old.repeats || scope === 'all'))) && <div className="when"><label>Repeat<select value={f.repeat} onChange={(e) => set({ repeat: e.target.value as Repeat })}>{REPEATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {f.repeat !== 'none' && <label>Until (optional)<input type="date" min={f.day} value={f.until} onChange={(e) => set({ until: e.target.value })} /></label>}</div>}
        <div className="who"><span>People</span>
          <div className="files">{known.map((p) => <span key={p.id} className="file">{p.name}<button type="button" aria-label={`Remove ${p.name}`} onClick={() => { setChosen((c) => c.filter((x) => x !== p.id)); setKept((k) => k.filter((x) => x.toLowerCase() !== p.email.toLowerCase())) }}><X size={13} /></button></span>)}
            {kept.filter((k) => !known.some((p) => p.email.toLowerCase() === k.toLowerCase())).map((k) => <span key={k} className="file">{k}<button type="button" aria-label={`Remove ${k}`} onClick={() => setKept((x) => x.filter((y) => y !== k))}><X size={13} /></button></span>)}
            {!!people?.length && <select aria-label="Add a person" value="" onChange={(e) => setChosen((c) => [...new Set([...c, e.target.value])])}><option value="">Add a person</option>{people.filter((p) => !chosen.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</div></div>
        {canInvite && <label className="tick"><input type="checkbox" className="box" checked={invite} onChange={(e) => setInvite(e.target.checked)} />{old?.guests.length ? 'Email the guests about this change' : 'Invite by email'}</label>}
        {canInvite && invite && <><label>Other email addresses<input value={typed} placeholder="Separate with commas" onChange={(e) => setTyped(e.target.value)} /></label>
          {known.filter((p) => !p.email).map((p) => <p key={p.id} className="soft">{p.name} has no email address, so send the details another way.</p>)}</>}
        <label>Place or meeting link<input maxLength={1000} value={f.location} onChange={(e) => set({ location: e.target.value })} /></label>
        {google && !old?.videoUrl && <label className="tick"><input type="checkbox" className="box" checked={meet} onChange={(e) => setMeet(e.target.checked)} />Add a Google Meet link</label>}
        <label>Description{notify || kept.length ? ', which guests can see' : ''}<textarea rows={2} maxLength={8000} value={f.about} onChange={(e) => set({ about: e.target.value })} /></label>
        <div className="when">{!old && setup && setup.calendars.filter((c) => c.writable).length > 1 && <label>Calendar<select value={calendarId} onChange={(e) => setCalendar(e.target.value)}>{setup.calendars.filter((c) => c.writable).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
          <label className="tick"><input type="checkbox" className="box" checked={!f.busy} onChange={(e) => set({ busy: !e.target.checked })} />I am still free at this time</label></div>
        <footer><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={busy || !people || !setup || !right || !f.title.trim()}>{busy ? 'Saving…' : notify ? `Save and email ${guests.length} ${guests.length === 1 ? 'guest' : 'guests'}` : 'Save'}</button></footer>
      </form>
    </Modal>
  )
}
