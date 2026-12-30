import { ArrowRight, Mail, Moon, Sunrise, UserRound, Video } from 'lucide-react'
import type { CalEvent } from '@shared/calendar'
import type { TodayPage } from '@shared/types'
import { timeLabel, toDay, toTime } from '@shared/dates'
import { DayTimeline, Suggestions } from '../components/Agent'
import { QuickAdd } from '../components/QuickAdd'
import { TaskRow } from '../components/TaskRow'
import { postDay } from './ContentPage'
import { Headlines } from './DayPage'
import { api, useLive, useUi } from '../lib'

export function Today() {
  const ui = useUi()
  const data = useLive(() => api.today(), []), agent = useLive(() => api.agent(), []), open = useLive(() => api.listTasks('open'), [])
  if (!data || !agent) return null
  const late = data.attention.filter((a) => !a.email && a.level === 'late').length
  const today = data.attention.filter((a) => !a.email && a.level === 'now').length
  const meetings = data.agenda.filter((e) => e.myStatus !== 'declined'), left = meetings.filter((e) => e.allDay || new Date(e.end) > new Date())
  const summary = [meetings.length && `${meetings.length} on your calendar`, late && `${late} late`, today && `${today} due today`, data.doneToday.length && `${data.doneToday.length} done`].filter(Boolean).join(', ')
  const focus = data.focus.map((t) => t.id), rest = data.attention.filter((a) => !a.task || !focus.includes(a.task.id)), evening = new Date().getHours() >= 16
  return (
    <div className="page">
      <header className="head split"><div>
        <h1>{new Date().toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
        <p>{summary || 'Nothing is due today'}</p></div>
        {!data.isEmpty && (evening && !agent.blocks.length ? !data.reviewed && <button className="btn small" onClick={() => ui.go('evening')}><Moon size={14} />Review my day</button> : !data.planned && !agent.blocks.length && <button className="btn small" onClick={() => ui.go('morning')}><Sunrise size={14} />Plan my day</button>)}
      </header>
      <QuickAdd />
      {data.isEmpty ? (
        <section className="empty">
          <h2>Start with one thing you must not forget</h2>
          <p>Type it above. Dates and times are understood, so "Send offer letter friday 11am" works.</p>
          <div className="tools"><button className="btn primary" onClick={() => ui.go('new-pipeline')}>Set up a pipeline</button><button className="btn" onClick={() => ui.run(() => api.addSample())}>Show me with sample data</button></div>
          <small>You can remove the samples in Settings without touching your own items.</small>
        </section>
      ) : <>
        <Suggestions list={agent.suggestions} />
        <DayTimeline events={left} blocks={agent.blocks} tasks={open ?? []} canPlan />
        {data.focus.length > 0 && <section><h2>Focus</h2>{data.focus.map((t) => <TaskRow key={t.id} task={t} showDate={!t.completedAt} />)}</section>}
        {data.ready.length > 0 && <section><h2>Replies to check</h2><div className="note-tasks plain">{data.ready.slice(0, 6).map((r) => <button key={r.threadId} className="lib-row" title={`Prepared by ${r.by}`} onClick={() => ui.openEmail(r.threadId)}><span>{r.name}: {r.subject}</span><small>Prepared by a rule</small></button>)}</div></section>}
        <section>
          <h2>Needs attention</h2>
          {rest.length ? <ol className="attention">
            {rest.map(({ task, card, email, reason, level }, i) => <li key={task?.id ?? email?.id ?? `${card?.id}${i}`}><span className={`reason ${level}`}>{reason}</span>
              {task ? <TaskRow task={task} showDate={false} showHigh={reason !== 'High priority'} /> : email ? <div className="row"><span className="mark"><Mail size={16} /></span><button className="row-main" onClick={() => ui.openEmail(email.id)}><span className="row-title">{email.name}: {email.subject}</span><span className="row-meta">Email</span></button></div>
                : card && <div className="row"><span className="mark"><UserRound size={16} /></span><button className="row-main" onClick={() => ui.openCard(card.id)}><span className="row-title">{card.name}: {card.detail}</span><span className="row-meta">{card.pipelineName}</span></button></div>}</li>)}
          </ol> : <p className="none">{focus.length ? 'Nothing else needs you today.' : 'You are clear for today.'}</p>}
          {data.otherEmails > 0 && <button className="nudge" onClick={() => ui.openEmail(null)}>{data.otherEmails} other {data.otherEmails === 1 ? 'email needs' : 'emails need'} a reply<ArrowRight size={14} /></button>}
          {data.noNext.map((n) => <button key={n.pipelineId} className="nudge" onClick={() => ui.openBoard(n.pipelineId, true)}>{n.count} in {n.name} {n.count === 1 ? 'has' : 'have'} no next step<ArrowRight size={14} /></button>)}
        </section>
        <ToPublish posts={data.posts} />
        {(data.learning.due > 0 || data.learning.studying) && <section><h2>Learning</h2>{data.learning.studying && <button className="nudge" onClick={() => ui.openTopic(data.learning.studying!.topicId)}>Studying {data.learning.studying.topic}<ArrowRight size={14} /></button>}{data.learning.due > 0 && <button className="nudge" onClick={() => ui.practise()}>{data.learning.due} {data.learning.due === 1 ? 'question' : 'questions'} to practise<ArrowRight size={14} /></button>}</section>}
        {data.news.length > 0 && <section><h2>Worth reading</h2><Headlines t={data} /><button className="nudge" onClick={() => ui.go('news')}>More news<ArrowRight size={14} /></button></section>}
        {data.upcoming.length > 0 && <section><h2>Next 7 days</h2>{data.upcoming.map((t) => <TaskRow key={t.id} task={t} />)}</section>}
        {data.recentNotes.length > 0 && <section>
          <h2>Recent notes</h2>
          <div className="note-links">{data.recentNotes.map((n) => <button key={n.id} onClick={() => ui.openNote(n.id)}><b>{n.title || 'Untitled note'}</b><span>{n.body.replace(/\s+/g, ' ').slice(0, 90) || 'Empty'}</span></button>)}</div>
        </section>}
        {data.doneToday.length > 0 && <section><h2>Done today</h2>{data.doneToday.map((t) => <TaskRow key={t.id} task={t} showDate={t.dueDate !== toDay(new Date())} />)}</section>}
      </>}
    </div>
  )
}

/** Posts planned for today, and earlier ones that are not out yet. */
export function ToPublish({ posts }: { posts: TodayPage['posts'] }) {
  const ui = useUi()
  const today = toDay(new Date())
  return posts.length > 0 && <section><h2>To publish</h2><div className="note-tasks plain">{posts.slice(0, 6).map((p) => <button key={p.id} className="lib-row" onClick={() => ui.openContent(p.itemId)}><span>{p.title}</span><small>{p.platform}</small><small className={p.day! < today ? 'late' : ''}>{postDay(p)}</small></button>)}</div></section>
}

export function Meeting({ e }: { e: CalEvent }) {
  const ui = useUi()
  const now = Date.now(), on = !e.allDay && Date.parse(e.start) <= now
  return <div className="agenda"><span className={`reason ${on ? 'now' : ''}`}>{e.allDay ? 'All day' : on ? `Until ${timeLabel(toTime(new Date(e.end)))}` : timeLabel(toTime(new Date(e.start)))}</span>
    <div className="row"><button className="row-main" onClick={() => ui.openEvent(e.id)}><span className="row-title">{e.title}</span><span className="row-meta">{e.people.map((p) => p.name).join(', ') || (e.slot ? e.location : '')}</span></button>
      {e.videoUrl && Date.parse(e.start) - now < 15 * 60_000 && <a className="btn small primary" href={e.videoUrl} target="_blank" rel="noreferrer"><Video size={14} />Join</a>}</div></div>
}
