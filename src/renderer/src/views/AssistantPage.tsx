import { ArrowUp, FileText, LoaderCircle, Mic } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Answer } from '../components/Answer'
import { useCloud } from '../components/CloudAi'
import { Memory } from '../components/Agent'
import { LearnedPage } from '../components/Learned'
import { Names, Routines, Voice } from '../components/AssistantSetup'
import { api, useLive, useUi } from '../lib'

const TABS = [['chat', 'Chat'], ['memory', 'Memory'], ['learned', 'Learned'], ['routines', 'Routines'], ['names', 'Names'], ['voice', 'Voice']] as const
export function AssistantPage({ first = 'chat' }: { first?: 'chat' | 'learned' }) {
  const ui = useUi(), home = useLive(() => api.assistant(), []), agent = useLive(() => api.agent(), []), far = useCloud()
  const [tab, setTab] = useState<(typeof TABS)[number][0]>(first), [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null), field = useRef<HTMLTextAreaElement>(null), count = home?.messages.length
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [count, home?.busy, tab])
  if (!home) return null
  const send = () => { const t = text.trim(); if (!t || home.busy) return; setText(''); void ui.run(() => api.askAssistant(t)) }
  const examples = ['Plan my day', 'What should I do now?', 'Remind me to call Rahim tomorrow at 4 and open the calendar', 'Remember that my first consultation is free', ...(ui.pipelines[0]?.openCards ? [`Who is in ${ui.pipelines[0].name}?`] : []), 'Move all my late tasks to tomorrow', 'When am I free this week for an hour?', 'I want to launch a new course by the end of next month, plan it']
  const drop = (e: React.DragEvent) => { const f = e.dataTransfer.files[0]; if (!f) return; e.preventDefault(); setTab('chat'); if (home.busy) return; void ui.run(() => api.dropped(f)) }
  return (
    <div className="page assistant" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }} onDrop={drop}>
      <header className="head split"><div><h1>Assistant</h1></div><div className="tools">{tab === 'chat' && !!count && <button className="btn" disabled={home.busy} onClick={() => ui.run(() => api.clearAssistant())}>Clear chat</button>}<button className="btn" onClick={() => ui.run(() => api.openTalk())}><Mic size={15} />Talk</button></div></header>
      <div className="seg content-tabs">{TABS.map(([k, l]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'routines' && <Routines home={home} ran={() => setTab('chat')} />}
      {tab === 'memory' && agent && <Memory home={agent} />}
      {tab === 'learned' && <LearnedPage ran={() => setTab('chat')} />}
      {tab === 'names' && <Names home={home} />}
      {tab === 'voice' && <Voice />}
      {tab === 'chat' && <>
        <div className="chat" role="log" aria-label="Conversation">
          {!home.messages.some((m) => m.role === 'user') && <div className="try"><p className="soft">Ask about your own tasks, people, email and calendar, or say what to do. {far?.on ? 'Your own data stays on this computer. General questions go to your cloud AI.' : 'Everything stays on this computer.'} It never sends or publishes anything by itself, and asks before it deletes.</p>{examples.map((e) => <button key={e} onClick={() => { setText(e); field.current?.focus() }}>{e}</button>)}</div>}
          {home.messages.map((m) => m.role === 'user' ? <div key={m.id} className="said">{m.text}</div> : <Answer key={m.id} message={m} run={(f) => void ui.run(f)} />)}
          {home.busy && <div className="working" role="status"><LoaderCircle size={16} className="spin" />{home.doing || 'Working on it'}<button className="link" onClick={() => ui.run(() => api.stopAssistant())}>Stop</button></div>}
          <div ref={end} />
        </div>
        <form className="asking" onSubmit={(e) => { e.preventDefault(); send() }}>
          <textarea ref={field} autoFocus rows={1} maxLength={4000} aria-label="Message" placeholder="Ask, or say what to do" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
          <button type="button" className="btn" aria-label="Read a document or photo" title="Read a document or photo. You can also drop it here." disabled={home.busy} onClick={() => void ui.run(() => api.readDocument())}><FileText size={16} /></button>
          <button className="btn primary" aria-label="Send" disabled={!text.trim() || home.busy}><ArrowUp size={16} /></button>
        </form>
      </>}
    </div>
  )
}
