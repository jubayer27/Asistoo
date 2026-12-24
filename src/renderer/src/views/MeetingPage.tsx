import { ArrowLeft, Pencil, Repeat, Sparkles, Trash2, Video } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { whenText, type Brief, type CalEvent, type MeetingDetail, type Rsvp } from '@shared/calendar'
import { dayLabel, timeLabel, toDay, toTime } from '@shared/dates'
import { PersonMail } from '../components/PersonForm'
import { Attached } from '../components/Attached'
import { RecordButton } from '../components/Recording'
import { QuickAdd } from '../components/QuickAdd'
import { TaskRow } from '../components/TaskRow'
import { api, useLive, useUi } from '../lib'
import { Linked } from './MailPage'

/** Like whenText, with the clock style used on the other screens. */
const when = (e: CalEvent) => {
  if (e.allDay || toDay(new Date(e.start)) !== toDay(new Date(e.end))) return whenText(e)
  const time = (iso: string) => timeLabel(toTime(new Date(iso)))
  return `${new Date(e.start).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' })}, ${time(e.start)} to ${time(e.end)}`
}
const ANSWER: Record<Rsvp, string> = { accepted: 'Coming', declined: 'Not coming', tentative: 'Maybe', needsAction: 'No answer yet' }

export function MeetingPage({ id }: { id: string }) {
  const ui = useUi()
  const m = useLive(() => api.getMeeting(id), [id])
  useEffect(() => { if (m === null) ui.go('calendar') }, [m])
  return m ? <Detail m={m} /> : null
}

function Detail({ m }: { m: MeetingDetail }) {
  const ui = useUi()
  const { event: e, people } = m
  const [sure, setSure] = useState(false)
  const [tell, setTell] = useState(true)
  const card = people.flatMap((p) => p.cards.filter((c) => c.kind === 'open'))[0] ?? people.flatMap((p) => p.cards)[0]
  const tasks = useLive(() => card ? api.tasksForCard(card.id) : Promise.resolve([]), [card?.id])
  const ask = e.google || e.guests.length > 0 || e.repeats
  const remove = (scope: 'one' | 'all') => ui.run(async () => {
    await api.deleteEvent(e.id, scope, tell && e.guests.length > 0)
    ui.go('calendar')
    ui.toast({ text: 'Event deleted', ...(!e.google && !e.guests.length && { undo: () => void ui.run(() => api.restoreEvent(e.id, scope)) }) })
  })
  return (
    <div className="page wide">
      <button className="back" onClick={() => ui.go('calendar')}><ArrowLeft size={15} />Calendar</button>
      <header className="head split"><div><h1>{e.title}</h1><p>{when(e)}{e.repeats && <Repeat size={13} aria-label="Repeats" className="inline-icon" />}</p></div>
        <div className="tools"><RecordButton title={e.title} />{e.videoUrl && <a className="btn small primary" href={e.videoUrl} target="_blank" rel="noreferrer"><Video size={15} />Join</a>}
          {e.editable && <button className="btn small" onClick={() => ui.editEvent({ event: e })}><Pencil size={14} />Edit</button>}
          <button className="icon" title="Delete event" aria-label="Delete event" onClick={() => (ask ? setSure(true) : remove('one'))}><Trash2 size={16} /></button></div></header>
      {sure && <div className="ask">{e.google ? 'This also deletes it from Google Calendar.' : 'Delete this event?'}{e.guests.length > 0 && <label className="tick"><input type="checkbox" className="box" checked={tell} onChange={(x) => setTell(x.target.checked)} />Tell the guests</label>}
        <button className="btn small danger" onClick={() => remove('one')}>{e.repeats ? 'Delete this date' : 'Delete'}</button>{e.repeats && <button className="btn small danger" onClick={() => remove('all')}>Delete every date</button>}<button className="btn small" onClick={() => setSure(false)}>Cancel</button></div>}
      {e.myStatus && (!e.editable || e.myStatus === 'needsAction') && <div className="tools left"><span className="soft">Your answer</span><div className="seg" role="group" aria-label="Your answer">{(['accepted', 'tentative', 'declined'] as const).map((a) => <button key={a} aria-pressed={e.myStatus === a} onClick={() => ui.run(() => api.respondEvent(e.id, a))}>{{ accepted: 'Yes', tentative: 'Maybe', declined: 'No' }[a]}</button>)}</div></div>}
      {(e.location || e.about) && <div className="about">{e.location && <p><Linked text={e.location} /></p>}{e.about && <p><Linked text={e.about} /></p>}</div>}
      <div className="two">
        <div>
          <Notes key={e.id} id={e.id} title={e.title} text={m.notes} people={people} cardId={card?.id ?? null} />
          <section><h2>Files</h2><Attached kind="event" id={e.id} /></section>
          <section><h2>Next steps</h2><QuickAdd extra={card ? { cardId: card.id } : undefined} placeholder='Add a step, like "Send offer letter friday"' />
            {tasks?.filter((t) => !t.completedAt).map((t) => <TaskRow key={t.id} task={t} showCard={false} />)}</section>
        </div>
        <div>
          {people.map((p) => <Person key={p.id} p={p} />)}
          {e.guests.length > 0 && <section><h2>Guests</h2><ul className="guests">{e.guests.map((g) => <li key={g.email}><span>{g.name}</span><small>{e.google ? ANSWER[g.status] : 'Invited'}</small></li>)}</ul>{!e.google && <small>Answers arrive in your email.</small>}</section>}
          {m.earlier.length > 0 && <section><h2>Earlier meetings</h2>{m.earlier.map((x) => <button key={x.id} className="linked tall" onClick={() => ui.openEvent(x.id)}><span>{x.title}{x.notes && <small>{x.notes.replace(/\s+/g, ' ').slice(0, 120)}</small>}</span><small>{dayLabel(toDay(new Date(x.start)), toDay(new Date()))}</small></button>)}</section>}
          {!people.length && !e.guests.length && <p className="none">Edit this event to add a person. Their details, emails and open steps then appear here.</p>}
        </div>
      </div>
    </div>
  )
}

function Person({ p }: { p: Brief }) {
  const ui = useUi()
  return (
    <section className="brief"><h2><button onClick={() => ui.openPerson(p.id)}>{p.name}</button></h2>
      {(p.organisation || p.about) && <p>{[p.organisation, p.about].filter(Boolean).join('. ')}</p>}
      {p.cards.map((c) => <div key={c.id}><button className="linked" onClick={() => ui.openCard(c.id)}><span>{c.pipelineName}</span><small>{c.stageName}</small></button>{c.kind === 'open' && c.missing.length > 0 && <small>Still missing: {c.missing.join(', ')}</small>}</div>)}
      {p.lastLog && <p className="soft">{dayLabel(toDay(new Date(p.lastLog.at)), toDay(new Date()))}: {p.lastLog.text.slice(0, 240)}</p>}
      <PersonMail email={p.email} />
    </section>
  )
}

function Notes({ id, title, text, people, cardId }: { id: string; title: string; text: string; people: Brief[]; cardId: string | null }) {
  const ui = useUi()
  const ai = useLive(() => api.aiStatus(), [])
  const [body, setBody] = useState(text)
  const [steps, setSteps] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const ref = useRef({ body, saved: text })
  ref.current.body = body
  const save = () => { const r = ref.current; if (r.body === r.saved) return; const now = r.body; r.saved = now; return ui.run(() => api.saveMeetingNotes(id, now)) }
  useEffect(() => { const t = setTimeout(save, 500); return () => clearTimeout(t) }, [body])
  useEffect(() => { window.addEventListener('pagehide', save); return () => { window.removeEventListener('pagehide', save); void save() } }, [])
  const targets = people.flatMap((p) => p.cards.filter((c) => c.kind === 'open').slice(0, 1).map((c) => ({ name: p.name, card: c.id })))
  return (
    <section><h2>Notes</h2>
      <textarea className="meeting-notes" aria-label="Meeting notes" placeholder="Questions to ask, then what was said and agreed" value={body} onChange={(e) => setBody(e.target.value)} />
      {body.trim() && <div className="tools left">
        {targets.map((t) => <button key={t.card} className="btn small" onClick={() => ui.run(async () => { await api.addLog(t.card, 'meeting', `${title}\n${body.trim()}`); ui.toast({ text: `Added to ${t.name}'s history` }) })}>Add to {t.name}'s history</button>)}
        {ai?.model && <button className="btn small" disabled={busy} onClick={async () => { setBusy(true); const s = await ui.run(() => api.suggestSteps(body)); setBusy(false); if (s) setSteps(s) }}><Sparkles size={14} />{busy ? 'Reading…' : 'Suggest next steps'}</button>}</div>}
      {steps && (steps.length ? <ul className="steps-found">{steps.map((s) => <li key={s}><span>{s}</span><button className="btn small" onClick={() => ui.run(async () => { await api.createTask({ title: s, ...(cardId && { cardId }) }); setSteps((x) => x!.filter((y) => y !== s)) })}>Add task</button></li>)}</ul> : <p className="none">No more steps to add.</p>)}
    </section>
  )
}
