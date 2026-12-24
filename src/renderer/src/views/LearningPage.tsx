import { ArrowLeft, ExternalLink, NotebookText, Play, Plus, Sparkles, Square, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { dayLabel, toDay } from '@shared/dates'
import type { Grade, Recall, Studying, Topic, TopicDetail, TopicStatus } from '@shared/learning'
import { standing, type PlannedStep, type Work, type WorkKind } from '@shared/study'
import { Attached } from '../components/Attached'
import { Modal, SaveField } from '../components/form'
import { api, useLive, useUi } from '../lib'

const time = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`)
const STATUS: Record<TopicStatus, string> = { active: 'Learning', paused: 'Paused', done: 'Finished' }

export function LearningPage({ practise }: { practise: boolean }) {
  const ui = useUi()
  const home = useLive(() => api.learning(), []), works = useLive(() => api.works(), [])
  const [asking, setAsking] = useState(practise), [name, setName] = useState('')
  if (!home) return null
  if (asking) return <Practice close={() => setAsking(false)} />
  return (
    <div className="page">
      <header className="head"><h1>Learning</h1><p>{home.topics.length ? `${time(home.topics.reduce((n, t) => n + t.weekMinutes, 0))} in the last 7 days` : 'Keep your courses, assignments, files, notes and practice questions together.'}</p></header>
      {home.studying && <Clock s={home.studying} />}
      {home.due > 0 && <div className="due-box"><span><b>{home.due} {home.due === 1 ? 'question' : 'questions'}</b> to practise today</span><button className="btn primary small" onClick={() => setAsking(true)}>Practise</button></div>}
      <form className="quick" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { const id = await api.saveTopic({ name }); setName(''); ui.openTopic(id) }) }}><Plus size={16} aria-hidden /><input aria-label="Add a topic" placeholder="Add a course or topic, like &quot;Databases&quot;" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />{name.trim() && <button className="btn small primary">Add topic</button>}</form>
      <Coming works={works ?? []} />
      <div className="topics">{home.topics.map((t) => <button key={t.id} className={`topic ${t.status}`} onClick={() => ui.openTopic(t.id)}><b>{t.name}</b>
        {t.goal && <span>{t.goal}</span>}<Bar value={t.finished} of={t.resources} label={t.resources ? `${t.finished} of ${t.resources} finished` : 'Nothing to study yet'} />
        <small>{[t.status !== 'active' && STATUS[t.status], weekly(t), t.due > 0 && `${t.due} to practise`].filter(Boolean).join(', ')}</small></button>)}</div>
    </div>
  )
}
/** What has to be handed in or sat next, over all courses. */
function Coming({ works }: { works: Work[] }) {
  const ui = useUi(), today = toDay(new Date()), l = works.filter((w) => !w.doneAt)
  if (!l.length) return null
  return <section className="coming"><h2>Coming up</h2>{l.slice(0, 8).map((w) => <div key={w.id} className="row"><input type="checkbox" className="check" aria-label={`Handed in ${w.title}`} checked={false} onChange={() => ui.run(async () => { await api.saveWork({ id: w.id, done: true }); ui.toast({ text: w.kind === 'exam' ? 'Exam done' : 'Handed in', undo: () => void ui.run(() => api.saveWork({ id: w.id, done: false })) }) })} />
    <button className="row-main" onClick={() => ui.openTopic(w.topicId)}><span className="row-title">{w.title}</span><span className="row-meta">{[w.topic, w.steps.length > 0 && `${w.steps.filter((s) => s.done).length} of ${w.steps.length} steps`].filter(Boolean).join(', ')}</span></button><Due w={w} today={today} /></div>)}
    {l.length > 8 && <p className="soft">And {l.length - 8} more in your courses.</p>}</section>
}
const Due = ({ w, today }: { w: Work; today: string }) => <small className={w.dueDate && !w.doneAt && w.dueDate < today ? 'late' : 'soft'}>{w.dueDate ? `${dayLabel(w.dueDate, today)}${w.dueTime ? ` ${w.dueTime}` : ''}` : 'No date'}</small>
const num = (v: string) => (v.trim() === '' ? null : Number(v))

/** Assignments and exams of one course. */
function Works({ topicId }: { topicId: string }) {
  const ui = useUi(), l = useLive(() => api.works(topicId), [topicId]), today = toDay(new Date())
  const [kind, setKind] = useState<WorkKind>('assignment'), [title, setTitle] = useState(''), [due, setDue] = useState(''), [open, setOpen] = useState<string | null>(null)
  return <section><h2>Assignments and exams</h2>
    <form className="stack ask-form" onSubmit={(e) => { e.preventDefault(); if (title.trim()) void ui.run(async () => { const id = await api.saveWork({ topicId, kind, title, dueDate: due || null }); setTitle(''); setDue(''); setOpen(id) }) }}>
      <input aria-label="New assignment or exam" placeholder="New assignment or exam" maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />
      {title.trim() && <div className="tools left"><select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as WorkKind)}><option value="assignment">Assignment</option><option value="exam">Exam</option></select><input type="date" aria-label="Due" value={due} onChange={(e) => setDue(e.target.value)} /><button className="btn small primary">Add</button></div>}</form>
    {l?.map((w) => <div key={w.id} className="work"><div className={`row ${w.doneAt ? 'is-done' : ''}`}><input type="checkbox" className="check" aria-label={`Handed in ${w.title}`} checked={!!w.doneAt} onChange={() => ui.run(() => api.saveWork({ id: w.id, done: !w.doneAt }))} />
      <button className="row-main" aria-expanded={open === w.id} onClick={() => setOpen(open === w.id ? null : w.id)}><span className="row-title">{w.title}</span><span className="row-meta">{[w.kind === 'exam' ? 'Exam' : 'Assignment', w.weight !== null && `${w.weight}% of the grade`, w.grade !== null && `mark ${w.grade}%`, w.steps.length > 0 && `${w.steps.filter((s) => s.done).length} of ${w.steps.length} steps`].filter(Boolean).join(', ')}</span></button><Due w={w} today={today} /></div>
      {open === w.id && <OneWork w={w} today={today} />}</div>)}</section>
}
function OneWork({ w, today }: { w: Work; today: string }) {
  const ui = useUi(), [plan, setPlan] = useState<PlannedStep[] | null>(null), [busy, setBusy] = useState(false), [step, setStep] = useState('')
  const save = (p: object) => ui.run(() => api.saveWork({ id: w.id, ...p }))
  return <div className="work-in stack"><SaveField label="Title" maxLength={300} value={w.title} save={(title) => { if (title.trim()) void save({ title }) }} />
    <div className="when"><label>Due<input type="date" value={w.dueDate ?? ''} onChange={(e) => save({ dueDate: e.target.value || null })} /></label><label>Time<input type="time" disabled={!w.dueDate} value={w.dueTime ?? ''} onChange={(e) => save({ dueTime: e.target.value || null })} /></label></div>
    <div className="when"><SaveField label="Counts for (%)" type="number" min={0} max={100} value={w.weight === null ? '' : String(w.weight)} save={(v) => save({ weight: num(v) })} /><SaveField label="Mark (%)" type="number" min={0} max={100} step="any" value={w.grade === null ? '' : String(w.grade)} save={(v) => save({ grade: num(v) })} /></div>
    <SaveField multiline rows={3} label={w.kind === 'exam' ? 'What can come up?' : 'What is asked?'} placeholder={w.kind === 'exam' ? 'Chapters and topics' : 'Paste the task here'} maxLength={50000} value={w.brief} save={(brief) => save({ brief })} />
    <Attached kind="work" id={w.id} />
    <div><b>Steps</b>{w.steps.map((s) => <div key={s.id} className={`row ${s.done ? 'is-done' : ''}`}><input type="checkbox" className="check" aria-label={`Done ${s.title}`} checked={s.done} onChange={() => ui.run(() => api.setTaskDone(s.id, !s.done))} /><button className="row-main" onClick={() => ui.openTask(s.id)}><span className="row-title">{s.title.replace(` (${w.title})`, '')}</span></button><small className="soft">{s.dueDate ? dayLabel(s.dueDate, today) : ''}</small></div>)}
      <form className="quick" onSubmit={(e) => { e.preventDefault(); if (step.trim()) void ui.run(async () => { await api.addWorkSteps(w.id, [{ title: step, dueDate: null }]); setStep('') }) }}><Plus size={16} aria-hidden /><input aria-label="Add a step" placeholder="Add a step" maxLength={300} value={step} onChange={(e) => setStep(e.target.value)} />{step.trim() && <button className="btn small primary">Add</button>}</form>
      {plan && <ul className="steps-found">{plan.map((s, i) => <li key={s.title}><span>{s.title}{s.dueDate && <small className="soft">, {dayLabel(s.dueDate, today)}</small>}</span><button className="icon" aria-label={`Leave out ${s.title}`} onClick={() => setPlan(plan.filter((_, k) => k !== i))}><Trash2 size={14} /></button></li>)}</ul>}</div>
    <div className="tools left">{plan?.length ? <><button className="btn small primary" onClick={() => ui.run(async () => { await api.addWorkSteps(w.id, plan); setPlan(null) })}>Add these steps</button><button className="btn small" onClick={() => setPlan(null)}>Cancel</button></>
      : !w.doneAt && <button className="btn small" disabled={busy} onClick={async () => { setBusy(true); const l = await ui.run(() => api.planWork(w.id)); setBusy(false); if (l) setPlan(l) }}><Sparkles size={14} />{busy ? 'Thinking about it…' : 'Suggest steps'}</button>}
      <button className="btn small quiet" onClick={() => ui.run(async () => { await api.deleteWork(w.id); ui.toast({ text: `${w.title} deleted`, undo: () => void ui.run(() => api.restoreWork(w.id)) }) })}><Trash2 size={14} />Delete</button></div></div>
}
/** Files of the course, and what can be made from them. */
function Material({ t, ai, found }: { t: TopicDetail; ai: boolean; found: (q: { front: string; back: string }[]) => void }) {
  const ui = useUi(), files = useLive(() => api.attachments('topic', t.id), [t.id]), [busy, setBusy] = useState(''), here = files?.filter((f) => !f.missing) ?? [], [pick, setPick] = useState(''), file = here.find((f) => f.id === pick)?.id ?? here[0]?.id
  return <section><h2>Files</h2><Attached kind="topic" id={t.id} />
    {ai && file && <div className="stack make">{here.length > 1 && <select aria-label="From which file" value={file} onChange={(e) => setPick(e.target.value)}>{here.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>}
      <button className="btn small" disabled={!!busy} onClick={async () => { setBusy('notes'); const id = await ui.run(() => api.notesFrom(t.id, file)); setBusy(''); if (id) ui.toast({ text: 'Study notes are ready' }) }}><NotebookText size={14} />{busy === 'notes' ? 'Reading, this can take minutes…' : 'Write study notes'}</button>
      <button className="btn small" disabled={!!busy} onClick={async () => { setBusy('cards'); const q = await ui.run(() => api.recallFrom(t.id, file)); setBusy(''); if (q) found(q) }}><Sparkles size={14} />{busy === 'cards' ? 'Reading, this can take minutes…' : 'Make practice questions'}</button></div>}</section>
}
/** Notes that carry the name of the course as a tag. */
function CourseNotes({ name }: { name: string }) {
  const ui = useUi(), tag = name.toLowerCase().slice(0, 40), l = useLive(() => api.listNotes(), [])?.filter((n) => n.tags.some((x) => x.toLowerCase() === tag)) ?? []
  return <section><h2>Notes with the tag {tag}</h2>{l.length > 0 && <div className="note-links">{l.slice(0, 12).map((n) => <button key={n.id} onClick={() => ui.openNote(n.id)}><b>{n.title || 'Untitled note'}</b><span>{n.body.replace(/\s+/g, ' ').slice(0, 90) || 'Empty'}</span></button>)}</div>}
    <button className="btn small" onClick={() => ui.run(async () => { const n = await api.createNote({ title: '', body: '', tags: [tag] }); ui.openNote(n.id) })}><Plus size={14} />New note</button></section>
}
function Marks({ t }: { t: TopicDetail }) {
  const ui = useUi(), l = useLive(() => api.works(t.id), [t.id]) ?? [], s = standing(l, t.target), n = (x: number) => `${Math.round(x * 10) / 10}%`
  return <section className="stack"><h2>Marks</h2><SaveField label="Target (%)" type="number" min={0} max={100} value={t.target === null ? '' : String(t.target)} save={(v) => ui.run(() => api.saveTopic({ id: t.id, target: num(v) }))} />
    {s.average === null ? <p className="soft">Add marks to your assignments to see where you stand.</p> : <><Bar value={s.average} of={100} label={`Average ${n(s.average)}${s.graded ? `, ${Math.round(s.graded)}% of the course marked` : ''}`} />
      {t.target !== null && <p className="soft">{s.need === null ? (s.graded ? 'Everything is marked.' : 'Enter how much each one counts to see what you still need.') : s.need > 100 ? `You would need ${n(s.need)} in the rest, so ${n(t.target)} is no longer possible.` : s.need === 0 ? 'You have reached your target.' : `You need ${n(s.need)} on average in the rest.`}</p>}</>}</section>
}
const weekly = (t: Topic) => (t.weeklyMinutes ? `${time(t.weekMinutes)} of ${time(t.weeklyMinutes)} this week` : t.weekMinutes ? `${time(t.weekMinutes)} this week` : '')
const Bar = ({ value, of, label }: { value: number; of: number; label: string }) => <span className="bar"><i><u style={{ width: `${of ? Math.min(100, (value / of) * 100) : 0}%` }} /></i><small>{label}</small></span>

function Clock({ s }: { s: Studying }) {
  const ui = useUi()
  const passed = () => Math.max(0, Math.floor((Date.now() - Date.parse(s.startedAt)) / 60_000))
  const [n, setN] = useState(passed), [end, setEnd] = useState(false)
  useEffect(() => { setN(passed()); const t = setInterval(() => setN(passed()), 5000); return () => clearInterval(t) }, [s.startedAt])
  return <div className="due-box on"><span>Studying <button className="link" onClick={() => ui.openTopic(s.topicId)}>{s.topic}</button> for {time(n)}</span><button className="btn small" onClick={() => setEnd(true)}><Square size={13} />Stop</button>
    {end && <LogTime topicId={s.topicId} start={Math.max(1, Math.min(n, 1440))} running close={() => setEnd(false)} />}</div>
}
function LogTime({ topicId, start, running, close }: { topicId: string; start: number; running?: boolean; close: () => void }) {
  const ui = useUi()
  const [minutes, setMinutes] = useState(String(start)), [note, setNote] = useState(''), [day, setDay] = useState(toDay(new Date()))
  return <Modal title="Save study time" close={close}><form className="stack" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { await api.logStudy(topicId, { minutes: Number(minutes), note, day }); close() }) }}>
    <div className="when"><label>Minutes<input type="number" min={1} max={1440} required value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label><label>Day<input type="date" required max={toDay(new Date())} value={day} onChange={(e) => setDay(e.target.value)} /></label></div>
    <label>What did you learn?<textarea autoFocus rows={3} maxLength={5000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
    <footer>{running && <button type="button" className="btn danger" onClick={() => ui.run(async () => { await api.cancelStudy(); close() })}>Do not save</button>}<button type="button" className="btn" onClick={close}>{running ? 'Keep studying' : 'Cancel'}</button><button className="btn primary">Save</button></footer></form></Modal>
}

/** Questions answered wrongly come back at the end of the same round. */
function Practice({ close, topicId }: { close: () => void; topicId?: string }) {
  const ui = useUi()
  const [queue, setQueue] = useState<Recall[] | null>(null), [shown, setShown] = useState(false), [done, setDone] = useState(0)
  useEffect(() => { void ui.run(() => api.recallQueue(topicId)).then((q) => setQueue(q ?? [])) }, [])
  const card = queue?.[0]
  const grade = (g: Grade) => ui.run(async () => { await api.gradeRecall(card!.id, g); setShown(false); setQueue((q) => [...q!.slice(1), ...(g === 'again' ? [q![0]!] : [])]); if (g !== 'again') setDone((n) => n + 1) })
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!card || (e.target as HTMLElement).closest('button, input, textarea, dialog')) return
      if (!shown && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); setShown(true) } else if (shown && '123'.includes(e.key)) void grade((['again', 'good', 'easy'] as const)[Number(e.key) - 1]!)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  if (!queue) return null
  return <div className="page practice"><button className="back" onClick={close}><ArrowLeft size={15} />{topicId ? 'Back' : 'Learning'}</button>
    {card ? <><p className="soft">{card.topic}, {queue.length} left</p><h1>{card.front}</h1>
      {shown ? <><p className="answer">{card.back}</p><div className="tools left"><button className="btn" onClick={() => grade('again')}>Forgot</button><button className="btn primary" onClick={() => grade('good')}>Remembered</button><button className="btn" onClick={() => grade('easy')}>Easy</button></div><p className="soft">You can also press 1, 2 or 3.</p></>
        : <button className="btn primary" onClick={() => setShown(true)}>Show answer</button>}</>
      : <><h1>{done ? `Done. ${done} ${done === 1 ? 'question' : 'questions'} practised.` : 'Nothing to practise today'}</h1><p className="soft">Each question returns later, just before you are likely to forget it.</p></>}</div>
}

export function TopicPage({ id }: { id: string }) {
  const ui = useUi()
  const t = useLive(() => api.getTopic(id), [id]), studying = useLive(async () => (await api.learning()).studying, [])
  useEffect(() => { if (t === null) ui.go('learning') }, [t])
  return t ? <Detail t={t} studying={studying ?? null} /> : null
}
function Detail({ t, studying }: { t: TopicDetail; studying: Studying | null }) {
  const ui = useUi()
  const ai = useLive(() => api.aiStatus(), [])
  const [log, setLog] = useState(false), [title, setTitle] = useState(''), [front, setFront] = useState(''), [back, setBack] = useState(''), [ideas, setIdeas] = useState<{ front: string; back: string }[] | null>(null), [busy, setBusy] = useState(false), [asking, setAsking] = useState(false)
  const save = (p: object) => ui.run(() => api.saveTopic({ id: t.id, ...p })), today = toDay(new Date())
  const addLink = () => ui.run(async () => {
    const url = title.match(/https?:\/\/\S+/)?.[0] ?? '', name = title.replace(url, '').trim()
    await api.addResource(t.id, { title: name || url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''), url })
    setTitle('')
  })
  if (asking) return <Practice topicId={t.id} close={() => setAsking(false)} />
  return (
    <div className="page wide">
      <button className="back" onClick={() => ui.go('learning')}><ArrowLeft size={15} />Learning</button>
      <header className="head split"><SaveField bare className="title-field" label="Topic name" maxLength={200} value={t.name} save={(v) => { if (v.trim()) void save({ name: v }) }} />
        <div className="tools"><select aria-label="Status" value={t.status} onChange={(e) => save({ status: e.target.value })}>{Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          {!studying && <button className="btn small primary" onClick={() => ui.run(() => api.startStudy(t.id))}><Play size={13} />Start studying</button>}<button className="btn small" onClick={() => setLog(true)}>Add time</button>
          <button className="icon" aria-label="Delete topic" title="Delete topic" onClick={() => ui.run(async () => { await api.deleteTopic(t.id); ui.go('learning'); ui.toast({ text: 'Topic deleted', undo: () => void ui.run(() => api.restoreTopic(t.id)) }) })}><Trash2 size={16} /></button></div></header>
      {studying && <Clock s={studying} />}
      <div className="two"><div>
        <Works topicId={t.id} />
        <section><h2>To study</h2>
          <form className="quick" onSubmit={(e) => { e.preventDefault(); if (title.trim()) void addLink() }}><Plus size={16} aria-hidden /><input aria-label="Add something to study" placeholder="A chapter, video or link" maxLength={2400} value={title} onChange={(e) => setTitle(e.target.value)} />{title.trim() && <button className="btn small primary">Add</button>}</form>
          {t.list.map((r) => <div key={r.id} className={`row ${r.done ? 'is-done' : ''}`}><input type="checkbox" className="check" aria-label={`Finished ${r.title}`} checked={r.done} onChange={() => ui.run(() => api.setResource(r.id, !r.done))} />
            <span className="row-main">{r.url ? <a className="row-title" href={r.url} target="_blank" rel="noreferrer">{r.title}</a> : <span className="row-title">{r.title}</span>}{r.url && <ExternalLink size={13} />}</span>
            <button className="icon" aria-label={`Remove ${r.title}`} onClick={() => ui.run(async () => { await api.deleteResource(r.id); ui.toast({ text: 'Removed', undo: () => void ui.run(async () => { const n = await api.addResource(t.id, { title: r.title, url: r.url }); if (r.done) await api.setResource(n, true) }) }) })}><Trash2 size={14} /></button></div>)}</section>
        <section><h2>Notes</h2><SaveField bare multiline className="meeting-notes" label="Topic notes" placeholder="Write what you learn in your own words" value={t.notes} save={(notes) => save({ notes })} /></section>
        <section><h2>Practice questions{t.recall.length > 0 && <button className="btn small" onClick={() => setAsking(true)}><Play size={13} />Practise all</button>}</h2><p className="soft">Each one comes back after a day, then after longer and longer gaps.</p>
          <form className="stack ask-form" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { await api.saveRecall({ topicId: t.id, front, back }); setFront(''); setBack('') }) }}><input aria-label="New question" placeholder="New question" maxLength={1000} value={front} onChange={(e) => setFront(e.target.value)} />{front.trim() && <><textarea aria-label="New answer" placeholder="Answer" rows={2} maxLength={5000} value={back} onChange={(e) => setBack(e.target.value)} /><button className="btn small primary" disabled={!back.trim()}>Add question</button></>}</form>
          {ai?.model && <div className="tools left"><button className="btn small" disabled={busy} onClick={async () => { setBusy(true); const q = await ui.run(() => api.suggestRecall(t.id)); setBusy(false); if (q) setIdeas(q) }}><Sparkles size={14} />{busy ? 'Reading your notes…' : 'Suggest from my notes'}</button></div>}
          {ideas && (ideas.length ? <ul className="steps-found">{ideas.map((q) => <li key={q.front}><span><b>{q.front}</b><br />{q.back}</span><button className="btn small" onClick={() => ui.run(async () => { await api.saveRecall({ topicId: t.id, ...q }); setIdeas((x) => x!.filter((y) => y !== q)) })}>Add</button></li>)}</ul> : <p className="none">No more suggestions.</p>)}
          {t.recall.map((c) => <div key={c.id} className="recall"><div><SaveField bare label="Question" maxLength={1000} value={c.front} save={(v) => { if (v.trim()) void ui.run(() => api.saveRecall({ id: c.id, topicId: t.id, front: v, back: c.back })) }} /><SaveField bare multiline rows={1} label="Answer" maxLength={5000} value={c.back} save={(v) => { if (v.trim()) void ui.run(() => api.saveRecall({ id: c.id, topicId: t.id, front: c.front, back: v })) }} /></div>
            <small>{c.due <= today ? 'Due today' : dayLabel(c.due, today)}</small><button className="icon" aria-label={`Delete ${c.front}`} onClick={() => ui.run(async () => { await api.deleteRecall(c.id); ui.toast({ text: 'Question deleted', undo: () => void ui.run(() => api.saveRecall({ topicId: t.id, front: c.front, back: c.back })) }) })}><Trash2 size={14} /></button></div>)}</section>
      </div><div>
        <section className="stack"><h2>Plan</h2><SaveField multiline label="Goal" placeholder="What should you be able to do?" maxLength={1000} value={t.goal} save={(goal) => save({ goal })} />
          <label>Time each week<select value={t.weeklyMinutes} onChange={(e) => save({ weeklyMinutes: Number(e.target.value) })}>{[...new Set([0, 30, 60, 120, 180, 300, 420, 600, t.weeklyMinutes])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m ? time(m) : 'No target'}</option>)}</select></label>
          {t.weeklyMinutes > 0 && <Bar value={t.weekMinutes} of={t.weeklyMinutes} label={`${time(t.weekMinutes)} in the last 7 days`} />}<Bar value={t.finished} of={t.resources} label={`${t.finished} of ${t.resources} finished`} /></section>
        <Marks t={t} />
        <Material t={t} ai={!!ai?.model} found={setIdeas} />
        <CourseNotes name={t.name} />
        <section><h2>Study time<span className="count">{t.totalMinutes ? time(t.totalMinutes) : ''}</span></h2>{t.sessions.map((s) => <div key={s.id} className="session"><div className="split"><b>{time(s.minutes)}</b><small>{dayLabel(s.day, today)}</small><button className="icon" aria-label="Delete this study time" onClick={() => ui.run(async () => { await api.deleteStudy(s.id); ui.toast({ text: 'Study time deleted', undo: () => void ui.run(() => api.logStudy(t.id, { minutes: s.minutes, note: s.note, day: s.day })) }) })}><Trash2 size={13} /></button></div>{s.note && <p>{s.note}</p>}</div>)}{!t.sessions.length && <p className="none">No time saved yet.</p>}</section>
      </div></div>
      {log && <LogTime topicId={t.id} start={30} close={() => setLog(false)} />}
    </div>
  )
}
