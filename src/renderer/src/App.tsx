import { RecordingBar } from './components/Recording'
import { PapersPage } from './views/PapersPage'
import { ProjectsPage } from './views/ProjectsPage'
import { CalendarDays, CheckSquare, Clapperboard, GraduationCap, LayoutGrid, Hammer, KanbanSquare, Mail, Mic, Newspaper, NotebookText, Plus, Search, Settings as Cog, Sparkles, Sun, Users, Wallet, Workflow } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { EventForm, type EventStart } from './components/EventForm'
import { Palette } from './components/Palette'
import { Schedule, type ScheduleStart } from './components/Schedule'
import { TaskPanel } from './components/TaskPanel'
import { api, mac, openRecord, UiContext, useLive, type Toast, type View } from './lib'
import { AssistantPage } from './views/AssistantPage'
import { AutomationsPage } from './views/AutomationsPage'
import { Board } from './views/Board'
import { CalendarPage } from './views/CalendarPage'
import { CardPage } from './views/CardPage'
import { ContentItemPage } from './views/ContentItemPage'
import { ContentPage, type ContentTab } from './views/ContentPage'
import { DayPage } from './views/DayPage'
import { LearningPage, TopicPage } from './views/LearningPage'
import { MoneyPage } from './views/MoneyPage'
import { NewsPage } from './views/NewsPage'
import { People } from './views/People'
import { NewPipeline, Setup } from './views/Setup'
import { MailPage } from './views/MailPage'
import { MeetingPage } from './views/MeetingPage'
import { Notes } from './views/Notes'
import { SchedulePage } from './views/SchedulePage'
import { Settings } from './views/Settings'
import { NewSpace, SpacePage } from './views/SpacePage'
import { Tasks } from './views/Tasks'
import { Today } from './views/Today'
import { Welcome } from './views/Welcome'

const NAV = [['today', 'Today', Sun], ['assistant', 'Assistant', Sparkles], ['tasks', 'Tasks', CheckSquare], ['notes', 'Notes', NotebookText], ['people', 'People', Users], ['mail', 'Email', Mail], ['calendar', 'Calendar', CalendarDays], ['content', 'Content', Clapperboard], ['news', 'News', Newspaper], ['learning', 'Learning', GraduationCap], ['projects', 'Projects', Hammer], ['money', 'Money', Wallet], ['automations', 'Automations', Workflow]] as const

export function App() {
  const [view, setView] = useState<View>('today')
  /** Changes with every menu click, so a page always opens at its start. */
  const [visit, setVisit] = useState(0)
  const [taskId, setTaskId] = useState<string | null>(null)
  const [noteId, setNoteId] = useState<string | null>(null)
  const [palette, setPalette] = useState(false)
  const [toast, setToast] = useState<Toast | null>(null)
  const [item, setItem] = useState<{ pipeline?: string; card?: string; person?: string; noNext?: boolean; email?: string; compose?: { to: string; name: string; text?: string }; event?: string; topic?: string; piece?: string; practise?: boolean; saved?: boolean; space?: string }>({})
  /** The content tab stays the same when coming back from a piece. */
  const tab = useRef<ContentTab>('board')
  const [form, setForm] = useState<EventStart | null>(null)
  const [finding, setFinding] = useState<ScheduleStart | null>(null)
  const counts = useLive(() => api.mailCounts(), [])
  const accounts = useLive(() => api.mailAccounts(), [])
  const pipelines = useLive(() => api.listPipelines(), [])
  const areas = useLive(() => api.listAreas(), [])
  const spaces = useLive(() => api.spaces(), [])
  const setup = useLive(() => api.setup(), [])
  const timer = useRef(0)

  const ui = useMemo(() => {
    const show = (t: Toast) => { clearTimeout(timer.current); setToast(t); timer.current = window.setTimeout(() => setToast(null), 7000) }
    return {
      areas: areas ?? [],
      go: (v: View) => { setItem((i) => ({ ...i, practise: false, saved: false })); setVisit((n) => n + 1); setView(v); setTaskId(null) },
      pipelines: pipelines ?? [],
      openCard: (card: string) => { setTaskId(null); setItem({ card }); setView('card') },
      hasMail: !!accounts?.length,
      openEmail: (id: string | null) => { setTaskId(null); setItem(id ? { email: id } : {}); setView('mail') },
      writeEmail: (to: string, name: string, text?: string) => { setTaskId(null); setItem({ compose: { to, name, text } }); setView('mail') },
      openEvent: (event: string) => { setTaskId(null); setItem({ event }); setView('event') },
      openTopic: (topic: string) => { setTaskId(null); setItem({ topic }); setView('topic') },
      openContent: (piece: string) => { setTaskId(null); setItem({ piece }); setView('piece') },
      practise: () => { setTaskId(null); setItem({ practise: true }); setVisit((n) => n + 1); setView('learning') },
      openSaved: () => { setTaskId(null); setItem({ saved: true }); setVisit((n) => n + 1); setView('news') },
      editEvent: setForm,
      schedule: setFinding,
      openSpace: (space: string) => { setTaskId(null); setItem({ space }); setVisit((n) => n + 1); setView('space') },
      openPerson: (person: string) => { setTaskId(null); setItem({ person }); setView('people') },
      openBoard: (pipeline: string, noNext = false) => { setTaskId(null); setItem({ pipeline, noNext }); setView('board') },
      openSetup: (pipeline: string) => { setTaskId(null); setItem({ pipeline }); setView('setup') },
      openPapers: (pipeline: string) => { setTaskId(null); setItem({ pipeline }); setVisit((n) => n + 1); setView('papers') },
      openTask: (id: string) => setTaskId(id),
      openNote: (id: string) => { setTaskId(null); setNoteId(id); setView('notes') },
      openPalette: () => setPalette(true),
      toast: show,
      run: async <T,>(action: () => Promise<T>) => {
        try { return await action() } catch (e) { show({ text: (e as Error).message, bad: true }); return undefined }
      }
    }
  }, [areas, pipelines, accounts])
  // Shown again for every message, so it also appears above an open dialog.
  const slot = useRef<HTMLDivElement>(null)
  useEffect(() => { const el = slot.current; if (!el) return; if (el.matches(':popover-open')) el.hidePopover(); if (toast) el.showPopover() }, [toast])
  const pipeline = pipelines?.find((p) => p.id === item.pipeline)
  const latest = useRef(ui)
  latest.current = ui
  const guide = !!setup && (!setup.done || view === 'setup-guide'), guided = useRef(guide)
  guided.current = guide

  useEffect(() => {
    const offs = [
      api.onOpenTask((id) => setTaskId(id)),
      api.onOpenEvent((id) => latest.current.openEvent(id)),
      api.onOpenEmail((id) => latest.current.openEmail(id)),
      api.onOpenContent((id) => latest.current.openContent(id)),
      api.onError((text) => latest.current.toast({ text, bad: true })),
      api.onGo((go) => { const u = latest.current; setPalette(false); if ('page' in go) u.go(go.page as View); else if ('board' in go) u.openBoard(go.board); else if ('space' in go) u.openSpace(go.space); else openRecord(u, go.ref.kind, go.ref.id) }),
      api.onCommand((name) => {
        const u = latest.current
        // The guide is finished or skipped with its own buttons.
        if (guided.current) return
        if (name === 'palette') setPalette(true)
        else if (name === 'new-note') void u.run(async () => u.openNote((await api.createNote({})).id))
        else if (name === 'new-task') { setPalette(false); u.go('tasks'); setTimeout(() => document.querySelector<HTMLInputElement>('.page .quick input')?.focus(), 50) }
        else if (name === 'new-event') { setPalette(false); const t = Math.ceil((Date.now() + 60_000) / 1_800_000) * 1_800_000; u.editEvent({ start: new Date(t).toISOString(), end: new Date(t + 1_800_000).toISOString() }) }
        else u.go(name as View)
      })
    ]
    return () => offs.forEach((off) => off())
  }, [])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { (document.activeElement as HTMLElement | null)?.blur(); setTaskId(null) } }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])

  return (
    <UiContext.Provider value={ui}>
      {setup && !guide && <div className={`app ${mac ? 'mac' : ''}`}>
        <nav className="side" aria-label="Main">
          <div className="find-row"><button className="find" title={`Search or add (${mac ? '⌘K' : 'Ctrl+K'})`} onClick={() => setPalette(true)}><Search size={15} />Search</button><button className="find" aria-label="Talk" title="Talk" onClick={() => ui.run(() => api.openTalk())}><Mic size={16} /></button></div>
          {NAV.filter(([id]) => !(setup.hidden as string[]).includes(id)).map(([id, label, Icon]) => <button key={id} className="nav" aria-current={view === id || (id === 'calendar' && (view === 'event' || view === 'schedule')) || (id === 'learning' && view === 'topic') || (id === 'content' && view === 'piece') || (id === 'assistant' && view === 'learned') || (id === 'today' && (view === 'morning' || view === 'evening')) ? 'page' : undefined} onClick={() => ui.go(id)}><Icon size={17} />{label}{id === 'mail' && !!counts?.reply && <small title="Need a reply">{counts.reply}</small>}</button>)}
          <div className="side-head">My pages<button className="icon" aria-label="Create a page" title="Create a page" onClick={() => ui.go('new-space')}><Plus size={15} /></button></div>
          {spaces?.map((s) => <button key={s.id} className="nav" aria-current={view === 'space' && item.space === s.id ? 'page' : undefined} onClick={() => ui.openSpace(s.id)}><LayoutGrid size={17} /><span>{s.name}</span>{s.open > 0 && <small title="Open, with a date">{s.open}</small>}</button>)}
          {spaces && !spaces.length && <button className="nav" aria-current={view === 'new-space' ? 'page' : undefined} onClick={() => ui.go('new-space')}><Plus size={17} />Describe one</button>}
          <div className="side-head">Pipelines<button className="icon" aria-label="Create a pipeline" title="Create a pipeline" onClick={() => ui.go('new-pipeline')}><Plus size={15} /></button></div>
          {pipelines?.map((p) => <button key={p.id} className="nav" aria-current={item.pipeline === p.id && (view === 'board' || view === 'setup') ? 'page' : undefined} onClick={() => ui.openBoard(p.id)}><KanbanSquare size={17} /><span>{p.name}</span>{p.openCards > 0 && <small>{p.openCards}</small>}</button>)}
          {pipelines && !pipelines.length && <button className="nav" onClick={() => ui.go('new-pipeline')}><Plus size={17} />Create one</button>}
          <span className="grow" />
          <button className="nav" aria-current={view === 'settings' ? 'page' : undefined} onClick={() => ui.go('settings')}><Cog size={17} />Settings</button>
        </nav>
        <main>
          <div className="drag" />
          <RecordingBar />
          {view === 'today' && <Today />}
          {view === 'tasks' && <Tasks />}
          {view === 'notes' && <Notes selected={noteId} select={setNoteId} />}
          {view === 'people' && <People selected={item.person ?? null} />}
          {view === 'mail' && <MailPage selected={item.email ?? null} compose={item.compose ?? null} />}
          {view === 'calendar' && <CalendarPage />}
          {view === 'schedule' && <SchedulePage key={visit} />}
          {view === 'event' && item.event && <MeetingPage key={item.event} id={item.event} />}
          {view === 'news' && <NewsPage key={`${visit}${!!item.saved}`} saved={!!item.saved} />}
          {view === 'content' && <ContentPage key={visit} start={tab.current} pick={(t) => { tab.current = t }} />}
          {view === 'piece' && item.piece && <ContentItemPage key={item.piece} id={item.piece} />}
          {view === 'learning' && <LearningPage key={`${visit}${!!item.practise}`} practise={!!item.practise} />}
          {view === 'new-space' && <NewSpace key={visit} />}
          {view === 'space' && item.space && <SpacePage key={`${item.space}${visit}`} id={item.space} gone={() => ui.go('today')} />}
          {view === 'projects' && <ProjectsPage key={visit} />}
          {view === 'papers' && <PapersPage key={visit} pipeline={item.pipeline ?? null} />}
          {view === 'money' && <MoneyPage key={visit} />}
          {view === 'topic' && item.topic && <TopicPage key={item.topic} id={item.topic} />}
          {(view === 'morning' || view === 'evening') && <DayPage key={view} part={view} />}
          {(view === 'assistant' || view === 'learned') && <AssistantPage key={view} first={view === 'learned' ? 'learned' : 'chat'} />}
          {view === 'automations' && <AutomationsPage />}
          {view === 'board' && pipeline && <Board key={`${pipeline.id}${item.noNext}`} pipeline={pipeline} noNext={!!item.noNext} />}
          {view === 'setup' && pipeline && <Setup key={pipeline.id} pipeline={pipeline} />}
          {view === 'card' && item.card && <CardPage key={item.card} id={item.card} />}
          {view === 'new-pipeline' && <NewPipeline />}
          {view === 'settings' && <Settings />}
        </main>
        {taskId && <TaskPanel key={taskId} id={taskId} close={() => setTaskId(null)} />}
      </div>}
      {guide && <Welcome state={setup} />}
      {form && <EventForm from={form} close={() => setForm(null)} />}
      {finding && <Schedule from={finding} close={() => setFinding(null)} />}
      {palette && <Palette close={() => setPalette(false)} />}
      <div className="toast-slot" role="status" popover="manual" ref={slot}>{toast && <div className={`toast ${toast.bad ? 'bad' : ''}`}>{toast.text}{toast.undo && <button onClick={() => { toast.undo!(); setToast(null) }}>Undo</button>}</div>}</div>
    </UiContext.Provider>
  )
}
