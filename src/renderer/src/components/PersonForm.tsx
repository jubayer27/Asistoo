import { CalendarPlus, Mail, MessageCircle, Phone } from 'lucide-react'
import { SOURCES, type Card, type PersonInput } from '@shared/crm'
import { dayLabel, timeLabel, toDay, toTime } from '@shared/dates'
import { api, useLive, useUi } from '../lib'
import { SaveField } from './form'

type P = Card['person']
export function ContactButtons({ person, used }: { person: P; used?: (how: 'whatsapp' | 'email' | 'call') => void }) {
  const ui = useUi()
  const open = (how: 'whatsapp' | 'email' | 'call') => ui.run(async () => { await api.contact(person.id, how); used?.(how) })
  return <>{person.phone && <><button className="btn small" onClick={() => open('whatsapp')}><MessageCircle size={15} />WhatsApp</button><button className="btn small" onClick={() => open('call')}><Phone size={14} />Call</button></>}
    {person.email && <button className="btn small" onClick={() => { if (ui.hasMail) ui.writeEmail(person.email, person.name); else void open('email') }}><Mail size={15} />Email</button>}
    <button className="btn small" onClick={() => ui.schedule({ name: person.name, email: person.email, personId: person.id })}><CalendarPlus size={15} />Meet</button></>
}

/** Conversations with this person, newest first. */
export function PersonMail({ email }: { email: string }) {
  const ui = useUi()
  const mail = useLive(() => email && ui.hasMail ? api.listMail({ box: 'all', email }) : Promise.resolve([]), [email, ui.hasMail])
  if (!mail?.length) return null
  return <section><h2>Email</h2>{mail.slice(0, 8).map((t) => <button key={t.id} className="linked" onClick={() => ui.openEmail(t.id)}><span>{t.subject}</span><small className={t.state === 'reply' ? 'now' : ''}>{t.state === 'reply' ? 'Needs reply' : t.state === 'waiting' ? 'Waiting' : dayLabel(toDay(new Date(t.date)), toDay(new Date()))}</small></button>)}</section>
}

/** Meetings with this person: the next ones, then the latest ones. */
export function PersonMeetings({ id }: { id: string }) {
  const ui = useUi()
  const all = useLive(() => api.eventsForPerson(id), [id]), now = new Date().toISOString(), today = toDay(new Date())
  if (!all?.length) return null
  const next = all.filter((e) => e.end > now), past = all.filter((e) => e.end <= now).reverse()
  return <section><h2>Meetings</h2>{[...next.slice(0, 3), ...past.slice(0, 5)].map((e) => <button key={e.id} className="linked" onClick={() => ui.openEvent(e.id)}><span>{e.title}</span><small>{dayLabel(e.allDay ? e.start : toDay(new Date(e.start)), today)}{!e.allDay && e.end > now && ` ${timeLabel(toTime(new Date(e.start)))}`}</small></button>)}</section>
}

export function PersonForm({ person }: { person: P }) {
  const ui = useUi()
  const save = (k: keyof PersonInput) => (v: string) => ui.run(() => api.savePerson(person.id, {
    name: person.name, organisation: person.organisation, email: person.email, phone: person.phone, source: person.source, about: person.about, [k]: k === 'about' ? v : v.trim()
  }))
  return (
    <div className="fields">
      <SaveField label="Name" value={person.name} save={save('name')} maxLength={200} />
      <SaveField label="Organisation" value={person.organisation} save={save('organisation')} maxLength={300} />
      <SaveField label="Phone" value={person.phone} save={save('phone')} maxLength={60} />
      <SaveField label="Email" value={person.email} save={save('email')} maxLength={300} />
      <SaveField label="Came from" value={person.source} save={save('source')} maxLength={80} list="sources-all" />
      <SaveField label="About" value={person.about} save={save('about')} multiline />
      <datalist id="sources-all">{SOURCES.map((s) => <option key={s}>{s}</option>)}</datalist>
    </div>
  )
}
