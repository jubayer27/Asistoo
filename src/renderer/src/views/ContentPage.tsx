import { ChevronLeft, ChevronRight, ExternalLink, File, Link2, Plus, RefreshCw, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { ContentItem, ContentSetup, Post } from '@shared/content'
import { addDays, dayLabel, fromDay, timeLabel, toDay } from '@shared/dates'
import { ContentSettings } from '../components/ContentSettings'
import { Modal, SaveField } from '../components/form'
import { api, useLive, useUi } from '../lib'
import { startOfWeek } from './CalendarPage'

export type ContentTab = 'board' | 'calendar' | 'library' | 'results'
const TABS: [ContentTab, string][] = [['board', 'Board'], ['calendar', 'Calendar'], ['library', 'Library'], ['results', 'Results']]
export const postDay = (p: { day: string | null; time: string | null }) => (p.day ? `${dayLabel(p.day, toDay(new Date()))}${p.time ? ` ${timeLabel(p.time)}` : ''}` : 'No date')

export function ContentPage({ start, pick }: { start: ContentTab; pick: (t: ContentTab) => void }) {
  const ui = useUi()
  const setup = useLive(() => api.contentSetup(), []), items = useLive(() => api.listContent(), []), ai = useLive(() => api.aiStatus(), [])
  const [tab, setTab] = useState(start), [editing, setEditing] = useState(false), [thinking, setThinking] = useState(false)
  if (!setup || !items) return null
  if (editing) return <ContentSettings setup={setup} close={() => setEditing(false)} />
  return (
    <div className="board-page content">
      <header className="head split"><h1>Content</h1><div className="tools">
        <button className="btn small" onClick={() => setEditing(true)}><SlidersHorizontal size={14} />Customize</button>
        {ai?.model && <button className="btn small" onClick={() => setThinking(true)}><Sparkles size={14} />Brainstorm</button>}
        <button className="btn small primary" onClick={() => ui.run(async () => ui.openContent(await api.saveContent({ title: 'New idea' })))}><Plus size={15} />New idea</button></div></header>
      <div className="seg content-tabs" role="group" aria-label="Show">{TABS.map(([t, l]) => <button key={t} aria-pressed={tab === t} onClick={() => { setTab(t); pick(t) }}>{l}</button>)}</div>
      {tab === 'board' && <IdeaBoard setup={setup} items={items} />}
      {tab === 'calendar' && <Plan setup={setup} items={items} />}
      {tab === 'library' && <Library setup={setup} items={items} />}
      {tab === 'results' && <Results setup={setup} />}
      {thinking && <Brainstorm close={() => setThinking(false)} />}
    </div>
  )
}

function IdeaBoard({ setup, items }: { setup: ContentSetup; items: ContentItem[] }) {
  const ui = useUi()
  const [over, setOver] = useState(''), [title, setTitle] = useState('')
  const today = toDay(new Date()), first = setup.stages.find((s) => !s.done)!.id
  const move = (id: string, stageId: string) => ui.run(async () => {
    const i = items.find((x) => x.id === id)
    if (!i || i.stageId === stageId) return
    await api.saveContent({ id, stageId })
    ui.toast({ text: `Moved to ${setup.stages.find((s) => s.id === stageId)!.name}`, undo: () => void ui.run(() => api.saveContent({ id, stageId: i.stageId })) })
  })
  return <div className="board">{setup.stages.map((s) => {
    const list = items.filter((i) => i.stageId === s.id), shown = s.done ? list.slice(0, 20) : list
    return <section key={s.id} className={`col ${over === s.id ? 'over' : ''}`} aria-label={s.name}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('text/asistoo-content')) { e.preventDefault(); setOver(s.id) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver('') }}
      onDrop={(e) => { e.preventDefault(); setOver(''); void move(e.dataTransfer.getData('text/asistoo-content'), s.id) }}>
      <h2>{s.name}<span className="count">{list.length}</span></h2>
      {s.id === first && <form className="col-add" onSubmit={(e) => { e.preventDefault(); if (title.trim()) void ui.run(async () => { await api.saveContent({ title }); setTitle('') }) }}><input aria-label="Add an idea" placeholder="Add an idea" maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} /></form>}
      <div className="col-cards">{shown.map((i) => <button key={i.id} className="card" draggable onDragStart={(e) => { e.dataTransfer.setData('text/asistoo-content', i.id); e.dataTransfer.effectAllowed = 'move' }} onClick={() => ui.openContent(i.id)}>
        <b>{i.title}</b>{i.next && <span className={i.next.day < today ? 'late' : ''}>{i.next.platform}, {postDay(i.next)}</span>}
        <small className="foot"><span>{i.format}</span>{i.posts > 0 && <span>{i.published} of {i.posts} out</span>}</small></button>)}
        {list.length > shown.length && <small>{list.length - shown.length} more in Library</small>}</div>
    </section>
  })}</div>
}

function Plan({ setup, items }: { setup: ContentSetup; items: ContentItem[] }) {
  const ui = useUi()
  const today = toDay(new Date())
  const [month, setMonth] = useState(`${today.slice(0, 8)}01`), [adding, setAdding] = useState<string | null>(null), [over, setOver] = useState('')
  const first = startOfWeek(month), days = Array.from({ length: 42 }, (_, i) => addDays(first, i))
  const posts = useLive(() => api.listPosts(first, days.at(-1)!), [first])
  const go = (n: number) => { const d = fromDay(month); setMonth(toDay(new Date(d.getFullYear(), d.getMonth() + n, 1))) }
  const move = (id: string, day: string) => ui.run(async () => {
    const p = posts?.find((x) => x.id === id)
    if (!p || p.day === day) return
    await api.savePost({ id, day })
    ui.toast({ text: `Moved to ${dayLabel(day, today)}`, undo: () => void ui.run(() => api.savePost({ id, day: p.day, time: p.time })) })
  })
  return <>
    <div className="split plan-bar"><h2>{fromDay(month).toLocaleDateString('en', { month: 'long', year: 'numeric' })}</h2><div className="tools"><button className="btn small" onClick={() => setMonth(`${today.slice(0, 8)}01`)}>This month</button><span><button className="icon" aria-label="Earlier" onClick={() => go(-1)}><ChevronLeft size={17} /></button><button className="icon" aria-label="Later" onClick={() => go(1)}><ChevronRight size={17} /></button></span></div></div>
    <div className="cal-month plan">{days.slice(0, 7).map((d) => <small key={d} className="dow">{fromDay(d).toLocaleDateString('en', { weekday: 'short' })}</small>)}
      {days.map((d) => <div key={d} className={`${d === today ? 'is-today' : ''} ${d.startsWith(month.slice(0, 7)) ? '' : 'other'} ${over === d ? 'over' : ''}`}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('text/asistoo-post')) { e.preventDefault(); setOver(d) } }} onDragLeave={() => setOver('')} onDrop={(e) => { e.preventDefault(); setOver(''); void move(e.dataTransfer.getData('text/asistoo-post'), d) }}>
        <button className="date" aria-label={`Plan for ${fromDay(d).toLocaleDateString('en', { day: 'numeric', month: 'long' })}`} onClick={() => setAdding(d)}><b>{fromDay(d).getDate()}</b><Plus size={13} /></button>
        {posts?.filter((p) => p.day === d).map((p) => <button key={p.id} className={`chip post ${p.publishedAt ? 'out' : d < today ? 'missed' : ''}`} draggable={!p.publishedAt} onDragStart={(e) => e.dataTransfer.setData('text/asistoo-post', p.id)} title={`${p.platform}: ${p.title}${p.publishedAt ? ' (published)' : ''}`} onClick={() => ui.openContent(p.itemId)}><small>{p.platform}</small>{p.title}</button>)}</div>)}</div>
    {adding && <PlanPost setup={setup} items={items} day={adding} close={() => setAdding(null)} />}
  </>
}
function PlanPost({ setup, items, day, close }: { setup: ContentSetup; items: ContentItem[]; day: string; close: () => void }) {
  const ui = useUi()
  const open = items.filter((i) => !setup.stages.find((s) => s.id === i.stageId)?.done), [item, setItem] = useState(open[0]?.id ?? 'new'), [title, setTitle] = useState('')
  const [platform, setPlatform] = useState(setup.platforms[0]!.name), [on, setOn] = useState(day), [time, setTime] = useState('')
  return <Modal title="Plan a post" close={close}><form className="stack" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => {
    const itemId = item === 'new' ? await api.saveContent({ title }) : item
    await api.savePost({ itemId, platform, day: on, time: time || null }); close()
  }) }}>
    <label>Content<select value={item} onChange={(e) => setItem(e.target.value)}>{open.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}<option value="new">New idea</option></select></label>
    {item === 'new' && <label>Title<input autoFocus maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} /></label>}
    <label>Where<select value={platform} onChange={(e) => setPlatform(e.target.value)}>{setup.platforms.map((p) => <option key={p.name}>{p.name}</option>)}</select></label>
    <div className="when"><label>Day<input type="date" required value={on} onChange={(e) => setOn(e.target.value)} /></label><label>Time<input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label></div>
    <footer><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={item === 'new' && !title.trim()}>Plan</button></footer></form></Modal>
}

function Library({ setup, items }: { setup: ContentSetup; items: ContentItem[] }) {
  const ui = useUi()
  const files = useLive(() => api.contentFiles(), []), lines = useLive(() => api.listSnippets(), [])
  const [find, setFind] = useState(''), [kind, setKind] = useState('Hook'), [text, setText] = useState('')
  const q = find.trim().toLowerCase(), has = (...s: string[]) => !q || s.some((x) => x.toLowerCase().includes(q))
  const shown = items.filter((i) => has(i.title, i.format, ...i.tags)), kinds = [...new Set(['Hook', 'Title', 'Ending', ...(lines ?? []).map((l) => l.kind)])]
  return <div className="library">
    <input type="search" aria-label="Find in library" placeholder="Find content, files and saved lines" value={find} onChange={(e) => setFind(e.target.value)} />
    <div className="two"><div>
      <section><h2>All content<span className="count">{shown.length}</span></h2>{shown.slice(0, 200).map((i) => <button key={i.id} className="lib-row" onClick={() => ui.openContent(i.id)}><span>{i.title}</span><small>{i.format}</small><small>{setup.stages.find((s) => s.id === i.stageId)?.name}</small></button>)}{!shown.length && <p className="none">{q ? 'Nothing matches.' : 'Your ideas, scripts and published pieces appear here.'}</p>}</section>
      <section><h2>Files and links</h2>{files?.filter((f) => has(f.title, f.item)).map((f) => <FileRow key={f.id} f={f} showItem />)}{files && !files.length && <p className="none">Add thumbnails, footage or links on a content page.</p>}</section>
    </div><div><section><h2>Lines to use again</h2>
      <form className="stack line-form" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { await api.saveSnippet({ kind, text }); setText('') }) }}><input list="line-kinds" aria-label="Kind of line" maxLength={60} value={kind} onChange={(e) => setKind(e.target.value)} /><datalist id="line-kinds">{kinds.map((k) => <option key={k} value={k} />)}</datalist><textarea aria-label="New line" placeholder="A hook, title or ending that works well" rows={2} maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} /><button className="btn small" disabled={!text.trim() || !kind.trim()}>Save line</button></form>
      {lines?.filter((l) => has(l.text, l.kind)).map((l) => <div key={l.id} className="line"><small>{l.kind}</small><SaveField bare multiline rows={1} label={`${l.kind} text`} maxLength={5000} value={l.text} save={(v) => { if (v.trim()) void ui.run(() => api.saveSnippet({ ...l, text: v })) }} />
        <div><button className="link" onClick={() => ui.run(async () => { await navigator.clipboard.writeText(l.text); ui.toast({ text: 'Copied' }) })}>Copy</button><button className="icon" aria-label={`Delete ${l.text}`} onClick={() => ui.run(async () => { await api.deleteSnippet(l.id); ui.toast({ text: 'Line deleted', undo: () => void ui.run(() => api.saveSnippet({ kind: l.kind, text: l.text })) }) })}><Trash2 size={14} /></button></div></div>)}
    </section></div></div>
  </div>
}
export function FileRow({ f, showItem }: { f: import('@shared/content').ContentFile; showItem?: boolean }) {
  const ui = useUi(), [busy, setBusy] = useState(false)
  return <div className="lib-file">{f.isFile ? <File size={15} /> : <Link2 size={15} />}
    {f.isFile ? <button className="name" disabled={f.missing} onClick={() => ui.run(() => api.showContentFile(f.id))}>{f.title}</button> : <a className="name" href={f.url} target="_blank" rel="noreferrer">{f.title}</a>}
    {f.missing ? <small className="late">Moved or deleted</small> : showItem && <button className="link" onClick={() => ui.openContent(f.itemId)}>{f.item}</button>}
    {!showItem && f.isFile && !f.missing && /\.(?:mp4|mov|m4v|m4a|mp3|wav)$/i.test(f.title) && <button className="btn small" disabled={busy} title="Writes an SRT file beside the video. Everything stays on this computer." onClick={async () => { setBusy(true); const n = await ui.run(() => api.makeSubtitles(f.id)); setBusy(false); if (n) ui.toast({ text: `Subtitles saved as ${n}` }) }}>{busy ? 'Listening…' : 'Make subtitles'}</button>}
    {!showItem && <button className="icon" aria-label={`Remove ${f.title}`} title="Remove from this list. The file itself stays." onClick={() => ui.run(() => api.deleteContentFile(f.id))}><Trash2 size={14} /></button>}</div>
}

const num = (n: number | null) => (n === null ? '' : n.toLocaleString())
function Results({ setup }: { setup: ContentSetup }) {
  const ui = useUi()
  const videos = useLive(() => api.listVideos(), []), posts = useLive(() => api.postResults(), [])
  const [address, setAddress] = useState(''), [busy, setBusy] = useState(false), [sure, setSure] = useState(false), c = setup.channel
  const places = [...new Set((posts ?? []).map((p) => p.platform))].map((name) => { const list = posts!.filter((p) => p.platform === name); return { name, n: list.length, views: list.reduce((s, p) => s + (p.views ?? 0), 0) } }).sort((a, b) => b.views - a.views)
  return <div className="results">
    <section><h2>YouTube{c && <span className="count">{c.name}</span>}</h2>
      {!c && <><p className="soft">Enter your channel to see views and likes here. It uses the numbers YouTube shows publicly, so no sign-in is needed.</p><form className="inline" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await ui.run(() => api.setChannel(address)); setBusy(false) }}><label>Channel address<input value={address} placeholder="youtube.com/@yourname" onChange={(e) => setAddress(e.target.value)} /></label><button className="btn" disabled={busy || !address.trim()}>{busy ? 'Looking…' : 'Follow channel'}</button></form></>}
      {c?.error && <p className="late">{c.error}</p>}
      {c && videos && <><div className="table-wrap"><table><thead><tr><th>Video</th><th>Published</th><th className="num">Views</th><th className="num">Last 7 days</th><th className="num">Likes</th><th /></tr></thead>
        <tbody>{videos.map((v) => <tr key={v.id}><td><a href={v.url} target="_blank" rel="noreferrer">{v.title}</a></td><td>{dayLabel(toDay(new Date(v.published)), toDay(new Date()))}</td><td className="num">{num(v.views)}</td><td className="num">{v.week === null ? <span title="Shown once the app has watched this video for a day">–</span> : `+${num(v.week)}`}</td><td className="num">{num(v.likes)}</td>
          <td>{v.item ? <button className="link" onClick={() => ui.openContent(v.item!.id)}>Open</button> : <button className="link" aria-label={`Add ${v.title} to library`} onClick={() => ui.run(async () => { const id = await api.addVideo(v.id); ui.toast({ text: 'Added to your library' }); return id })}>Add to library</button>}</td></tr>)}</tbody></table></div>
        <div className="tools left"><button className="btn small" disabled={setup.checking} onClick={() => ui.run(() => api.syncChannel())}><RefreshCw size={13} className={setup.checking ? 'spin' : ''} />Check now</button>{sure ? <><button className="btn small danger" onClick={() => { setSure(false); void ui.run(() => api.setChannel(null)) }}>Stop following</button><button className="btn small" onClick={() => setSure(false)}>Cancel</button></> : <button className="btn small" onClick={() => setSure(true)}>Change channel</button>}</div>
        <p className="soft">YouTube shares the 15 newest videos. The app keeps the older ones it has seen.</p></>}</section>
    <section><h2>Published posts</h2>
      {places.length > 0 && <p className="soft">{places.map((p) => `${p.name}: ${p.n} ${p.n === 1 ? 'post' : 'posts'}${p.views ? `, ${num(p.views)} views` : ''}`).join(' · ')}</p>}
      {posts && posts.length > 0 ? <div className="table-wrap"><table><thead><tr><th>Post</th><th>Where</th><th>Published</th><th className="num">Views</th><th className="num">Likes</th><th className="num">Comments</th></tr></thead><tbody>{posts.map((p) => <ResultRow key={p.id} p={p} />)}</tbody></table></div> : <p className="none">Posts you mark as published appear here.</p>}
      {posts && posts.length > 0 && <p className="soft">Facebook and LinkedIn do not share numbers without a sign-in, so type them in yourself.</p>}</section>
  </div>
}
function ResultRow({ p }: { p: Post }) {
  const ui = useUi()
  const cell = (key: 'views' | 'likes' | 'comments') => <td className="num">{p.live && key !== 'comments' ? num(p[key]) : <SaveField bare className="num-field" label={`${key} of ${p.title} on ${p.platform}`} value={p[key] === null ? '' : String(p[key])} save={(v) => { const t = v.replace(/[\s,]/g, ''); void ui.run(() => api.savePost({ id: p.id, [key]: t ? Number(t) : null })) }} />}</td>
  return <tr><td><button onClick={() => ui.openContent(p.itemId)}><b>{p.title}</b></button>{p.url && <a className="out-link" href={p.url} target="_blank" rel="noreferrer" aria-label={`Open ${p.title} on ${p.platform}`}><ExternalLink size={13} /></a>}</td><td>{p.platform}</td><td>{p.day && dayLabel(p.day, toDay(new Date()))}</td>{cell('views')}{cell('likes')}{cell('comments')}</tr>
}

function Brainstorm({ close }: { close: () => void }) {
  const ui = useUi()
  const [about, setAbout] = useState(''), [ideas, setIdeas] = useState<{ title: string; angle: string }[] | null>(null), [busy, setBusy] = useState(false)
  return <Modal title="Brainstorm" close={close}><form className="stack" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const r = await ui.run(() => api.brainstorm(about)); setBusy(false); if (r) setIdeas(r) }}>
    <label>What is it about?<textarea autoFocus rows={2} maxLength={6000} value={about} placeholder="For example: first month abroad for students" onChange={(e) => setAbout(e.target.value)} /></label>
    <div className="tools left"><button className="btn primary" disabled={busy || !about.trim()}><Sparkles size={14} />{busy ? 'Thinking…' : ideas ? 'More ideas' : 'Get ideas'}</button></div>
    {ideas && <ul className="steps-found">{ideas.map((i) => <li key={i.title}><span><b>{i.title}</b><br />{i.angle}</span><button type="button" className="btn small" aria-label={`Keep ${i.title}`} onClick={() => ui.run(async () => { await api.saveContent({ title: i.title, notes: i.angle }); setIdeas((x) => x!.filter((y) => y !== i)); ui.toast({ text: 'Added to your ideas' }) })}>Keep</button></li>)}{!ideas.length && <li>Nothing left. Ask again, or change the subject.</li>}</ul>}
  </form></Modal>
}
