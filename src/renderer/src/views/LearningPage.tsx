import { ArrowLeft, ExternalLink, Play, Plus, Sparkles, Square, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { dayLabel, toDay } from '@shared/dates'
import type { Grade, Recall, Studying, Topic, TopicDetail, TopicStatus } from '@shared/learning'
import { Modal, SaveField } from '../components/form'
import { api, useLive, useUi } from '../lib'

const time = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`)
const STATUS: Record<TopicStatus, string> = { active: 'Learning', paused: 'Paused', done: 'Finished' }

export function LearningPage({ practise }: { practise: boolean }) {
  const ui = useUi()
  const home = useLive(() => api.learning(), [])
  const [asking, setAsking] = useState(practise), [name, setName] = useState('')
  if (!home) return null
  if (asking) return <Practice close={() => setAsking(false)} />
  return (
    <div className="page">
      <header className="head"><h1>Learning</h1><p>{home.topics.length ? `${time(home.topics.reduce((n, t) => n + t.weekMinutes, 0))} in the last 7 days` : 'Keep your courses, links, notes and practice questions together.'}</p></header>
      {home.studying && <Clock s={home.studying} />}
      {home.due > 0 && <div className="due-box"><span><b>{home.due} {home.due === 1 ? 'question' : 'questions'}</b> to practise today</span><button className="btn primary small" onClick={() => setAsking(true)}>Practise</button></div>}
      <form className="quick" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { const id = await api.saveTopic({ name }); setName(''); ui.openTopic(id) }) }}><Plus size={16} aria-hidden /><input aria-label="Add a topic" placeholder="Add a topic, like &quot;Databases&quot;" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />{name.trim() && <button className="btn small primary">Add topic</button>}</form>
      <div className="topics">{home.topics.map((t) => <button key={t.id} className={`topic ${t.status}`} onClick={() => ui.openTopic(t.id)}><b>{t.name}</b>
        {t.goal && <span>{t.goal}</span>}<Bar value={t.finished} of={t.resources} label={t.resources ? `${t.finished} of ${t.resources} finished` : 'Nothing to study yet'} />
        <small>{[t.status !== 'active' && STATUS[t.status], weekly(t), t.due > 0 && `${t.due} to practise`].filter(Boolean).join(', ')}</small></button>)}</div>
    </div>
  )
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
function Practice({ close }: { close: () => void }) {
  const ui = useUi()
  const [queue, setQueue] = useState<Recall[] | null>(null), [shown, setShown] = useState(false), [done, setDone] = useState(0)
  useEffect(() => { void ui.run(() => api.recallQueue()).then((q) => setQueue(q ?? [])) }, [])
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
  return <div className="page practice"><button className="back" onClick={close}><ArrowLeft size={15} />Learning</button>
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
  const [log, setLog] = useState(false), [title, setTitle] = useState(''), [front, setFront] = useState(''), [back, setBack] = useState(''), [ideas, setIdeas] = useState<{ front: string; back: string }[] | null>(null), [busy, setBusy] = useState(false)
  const save = (p: object) => ui.run(() => api.saveTopic({ id: t.id, ...p })), today = toDay(new Date())
  const addLink = () => ui.run(async () => {
    const url = title.match(/https?:\/\/\S+/)?.[0] ?? '', name = title.replace(url, '').trim()
    await api.addResource(t.id, { title: name || url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''), url })
    setTitle('')
  })
  return (
    <div className="page wide">
      <button className="back" onClick={() => ui.go('learning')}><ArrowLeft size={15} />Learning</button>
      <header className="head split"><SaveField bare className="title-field" label="Topic name" maxLength={200} value={t.name} save={(v) => { if (v.trim()) void save({ name: v }) }} />
        <div className="tools"><select aria-label="Status" value={t.status} onChange={(e) => save({ status: e.target.value })}>{Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          {!studying && <button className="btn small primary" onClick={() => ui.run(() => api.startStudy(t.id))}><Play size={13} />Start studying</button>}<button className="btn small" onClick={() => setLog(true)}>Add time</button>
          <button className="icon" aria-label="Delete topic" title="Delete topic" onClick={() => ui.run(async () => { await api.deleteTopic(t.id); ui.go('learning'); ui.toast({ text: 'Topic deleted', undo: () => void ui.run(() => api.restoreTopic(t.id)) }) })}><Trash2 size={16} /></button></div></header>
      {studying && <Clock s={studying} />}
      <div className="two"><div>
        <section><h2>To study</h2>
          <form className="quick" onSubmit={(e) => { e.preventDefault(); if (title.trim()) void addLink() }}><Plus size={16} aria-hidden /><input aria-label="Add something to study" placeholder="A chapter, video or link" maxLength={2400} value={title} onChange={(e) => setTitle(e.target.value)} />{title.trim() && <button className="btn small primary">Add</button>}</form>
          {t.list.map((r) => <div key={r.id} className={`row ${r.done ? 'is-done' : ''}`}><input type="checkbox" className="check" aria-label={`Finished ${r.title}`} checked={r.done} onChange={() => ui.run(() => api.setResource(r.id, !r.done))} />
            <span className="row-main">{r.url ? <a className="row-title" href={r.url} target="_blank" rel="noreferrer">{r.title}</a> : <span className="row-title">{r.title}</span>}{r.url && <ExternalLink size={13} />}</span>
            <button className="icon" aria-label={`Remove ${r.title}`} onClick={() => ui.run(async () => { await api.deleteResource(r.id); ui.toast({ text: 'Removed', undo: () => void ui.run(async () => { const n = await api.addResource(t.id, { title: r.title, url: r.url }); if (r.done) await api.setResource(n, true) }) }) })}><Trash2 size={14} /></button></div>)}</section>
        <section><h2>Notes</h2><SaveField bare multiline className="meeting-notes" label="Topic notes" placeholder="Write what you learn in your own words" value={t.notes} save={(notes) => save({ notes })} /></section>
        <section><h2>Practice questions</h2><p className="soft">Each one comes back after a day, then after longer and longer gaps.</p>
          <form className="stack ask-form" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { await api.saveRecall({ topicId: t.id, front, back }); setFront(''); setBack('') }) }}><input aria-label="New question" placeholder="New question" maxLength={1000} value={front} onChange={(e) => setFront(e.target.value)} />{front.trim() && <><textarea aria-label="New answer" placeholder="Answer" rows={2} maxLength={5000} value={back} onChange={(e) => setBack(e.target.value)} /><button className="btn small primary" disabled={!back.trim()}>Add question</button></>}</form>
          {ai?.model && <div className="tools left"><button className="btn small" disabled={busy} onClick={async () => { setBusy(true); const q = await ui.run(() => api.suggestRecall(t.id)); setBusy(false); if (q) setIdeas(q) }}><Sparkles size={14} />{busy ? 'Reading your notes…' : 'Suggest from my notes'}</button></div>}
          {ideas && (ideas.length ? <ul className="steps-found">{ideas.map((q) => <li key={q.front}><span><b>{q.front}</b><br />{q.back}</span><button className="btn small" onClick={() => ui.run(async () => { await api.saveRecall({ topicId: t.id, ...q }); setIdeas((x) => x!.filter((y) => y !== q)) })}>Add</button></li>)}</ul> : <p className="none">No more suggestions.</p>)}
          {t.recall.map((c) => <div key={c.id} className="recall"><div><SaveField bare label="Question" maxLength={1000} value={c.front} save={(v) => { if (v.trim()) void ui.run(() => api.saveRecall({ id: c.id, topicId: t.id, front: v, back: c.back })) }} /><SaveField bare multiline rows={1} label="Answer" maxLength={5000} value={c.back} save={(v) => { if (v.trim()) void ui.run(() => api.saveRecall({ id: c.id, topicId: t.id, front: c.front, back: v })) }} /></div>
            <small>{c.due <= today ? 'Due today' : dayLabel(c.due, today)}</small><button className="icon" aria-label={`Delete ${c.front}`} onClick={() => ui.run(async () => { await api.deleteRecall(c.id); ui.toast({ text: 'Question deleted', undo: () => void ui.run(() => api.saveRecall({ topicId: t.id, front: c.front, back: c.back })) }) })}><Trash2 size={14} /></button></div>)}</section>
      </div><div>
        <section className="stack"><h2>Plan</h2><SaveField multiline label="Goal" placeholder="What should you be able to do?" maxLength={1000} value={t.goal} save={(goal) => save({ goal })} />
          <label>Time each week<select value={t.weeklyMinutes} onChange={(e) => save({ weeklyMinutes: Number(e.target.value) })}>{[...new Set([0, 30, 60, 120, 180, 300, 420, 600, t.weeklyMinutes])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m ? time(m) : 'No target'}</option>)}</select></label>
          {t.weeklyMinutes > 0 && <Bar value={t.weekMinutes} of={t.weeklyMinutes} label={`${time(t.weekMinutes)} in the last 7 days`} />}<Bar value={t.finished} of={t.resources} label={`${t.finished} of ${t.resources} finished`} /></section>
        <section><h2>Study time<span className="count">{t.totalMinutes ? time(t.totalMinutes) : ''}</span></h2>{t.sessions.map((s) => <div key={s.id} className="session"><div className="split"><b>{time(s.minutes)}</b><small>{dayLabel(s.day, today)}</small><button className="icon" aria-label="Delete this study time" onClick={() => ui.run(async () => { await api.deleteStudy(s.id); ui.toast({ text: 'Study time deleted', undo: () => void ui.run(() => api.logStudy(t.id, { minutes: s.minutes, note: s.note, day: s.day })) }) })}><Trash2 size={13} /></button></div>{s.note && <p>{s.note}</p>}</div>)}{!t.sessions.length && <p className="none">No time saved yet.</p>}</section>
      </div></div>
      {log && <LogTime topicId={t.id} start={30} close={() => setLog(false)} />}
    </div>
  )
}
