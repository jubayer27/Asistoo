import { ArrowDown, ArrowLeft, ArrowUp, Check, ChevronLeft, ChevronRight, ExternalLink, Folder, Mic, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { parseCapture } from '@shared/capture'
import { addDays, dayLabel, fromDay, timeLabel, toDay } from '@shared/dates'
import { KINDS_OF_PART, PARTS, type ColumnType, type SpaceDetail, type SpaceItem, type SpacePart } from '@shared/spaces'
import { Attached } from '../components/Attached'
import { Modal, SaveField } from '../components/form'
import { api, useLive, useUi } from '../lib'
import { startOfWeek } from './CalendarPage'

const IDEAS: [string, string][] = [
  ['Courses', 'My courses, with a folder for lectures, assignments and exams, a calendar, my deadlines and a table with my grades'], ['Trip', 'A trip to Istanbul with a packing list, a calendar, a table for the costs and folders for tickets and hotel'],
  ['Gym', 'My gym training, with things to tick off every day, a table with exercise, date, sets, reps and weight, and a calendar'], ['Reading', 'The books I read, on a board with want to read, reading and finished, and a goal of 12 books this year'],
  ['Job search', 'My job applications, on a board with to apply, applied, interview and answer, with my papers in folders and a calendar'], ['Savings', 'My savings, with a goal, a table of my costs and a calendar for the bills']
]
/** What is to be built, in the user's own words. */
export function NewSpace() {
  const ui = useUi(), ai = useLive(() => api.aiStatus(), []), [wish, setWish] = useState(''), [busy, setBusy] = useState(false)
  const build = async () => { setBusy(true); const id = await ui.run(() => api.buildSpace(wish)); setBusy(false); if (id) ui.openSpace(id) }
  return <div className="page">
    <header className="head"><h1>Create your own page</h1><p>Say what you want to keep track of and what should be on the page. It is built for you, and you can change everything afterwards.</p></header>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (wish.trim() && !busy) void build() }}>
      <textarea autoFocus className="long" aria-label="What do you want on the page?" rows={4} maxLength={3000} placeholder="For example: my courses in three folders, with a calendar, my deadlines and a table for my grades" value={wish} onChange={(e) => setWish(e.target.value)} />
      <div className="tools left"><button className="btn primary" disabled={wish.trim().length < 3 || busy}>{busy ? 'Building your page…' : 'Build the page'}</button><button type="button" className="btn" onClick={() => ui.run(() => api.openTalk())}><Mic size={15} />Say it instead</button></div>
    </form>
    <section><h2>Start from an idea</h2><div className="chips">{IDEAS.map(([name, text]) => <button key={name} aria-pressed={wish === text} onClick={() => setWish(text)}>{name}</button>)}</div></section>
    <section><h2>What a page can hold</h2><dl className="space-kinds">{KINDS_OF_PART.map((k) => <div key={k}><dt>{PARTS[k].name}</dt><dd>{PARTS[k].about}</dd></div>)}</dl>
      {ai && !ai.model && <p className="none">Without the local AI, the page is built from the words you use, such as folders, calendar, table or board.</p>}</section>
  </div>
}

type Edit = { part: SpacePart; item?: SpaceItem; groupId?: string; day?: string }
export function SpacePage({ id, gone }: { id: string; gone: () => void }) {
  const ui = useUi(), got = useLive(async () => ({ s: await api.getSpace(id) }), [id]), s = got?.s, [edit, setEdit] = useState<Edit | null>(null), [change, setChange] = useState(false), [say, setSay] = useState(''), [busy, setBusy] = useState(false), [folder, setFolder] = useState<Record<string, string>>({})
  useEffect(() => { if (s) void api.openedSpace(s.id) }, [s?.id])
  useEffect(() => { if (got && !got.s) gone() }, [got])
  // Something that was found by searching is shown at once.
  useEffect(() => { if (s?.focus) for (const part of s.parts) { const item = part.items.find((x) => x.id === s.focus); if (item && part.kind !== 'table' && part.kind !== 'habit') { setFolder({ [part.id]: item.groupId }); setEdit({ part, item }) } } }, [s?.focus])
  if (!s) return null
  const wide = broad(s.parts)
  const tell = async () => {
    setBusy(true); await api.openedSpace(s.id)
    const said = say.trim().replace(/[.!]+$/, ''), order = /^(?:add|remove|delete|rename|move|put|what|how|show|open|set|mark|tick|create|make|undo|i (?:did|have))\b/i.test(said), m = await ui.run(() => api.askAssistant(!order ? `add ${said} to this page` : /^add\b/i.test(said) && !/\b(?:to|in|into|on|under) .{2,60}$/i.test(said) ? `${said} to this page` : said))
    setBusy(false); setSay('')
    if (m?.acts.some((a) => a.state === 'waiting')) ui.go('assistant'); else if (m) ui.toast({ text: m.text })
  }
  return <div className="page wide space">
    <header className="head split"><SaveField bare multiline rows={1} className="title-field" label="Name of the page" maxLength={80} value={s.name} save={(v) => { const name = v.replace(/\s+/g, ' ').trim(); if (name) void ui.run(() => api.saveSpace({ id: s.id, name })) }} />
      <div className="tools"><button className={`btn small ${change ? 'primary' : ''}`} onClick={() => setChange(!change)}>{change ? <><Check size={14} />Finished</> : <><Pencil size={14} />Change this page</>}</button>
        {change && <button className="icon" aria-label="Delete page" title="Delete page" onClick={() => ui.run(async () => { await api.deleteSpace(s.id); ui.toast({ text: 'Page deleted', undo: () => void ui.run(async () => { await api.restoreSpace(s.id); ui.openSpace(s.id) }) }) })}><Trash2 size={16} /></button>}</div></header>
    <form className="quick space-say" onSubmit={(e) => { e.preventDefault(); if (say.trim() && !busy) void tell() }}><Plus size={17} aria-hidden /><input aria-label="Add or change something" placeholder={busy ? 'One moment…' : 'Add something, or say what should change: “essay on Friday”, “a table for my grades”'} maxLength={500} disabled={busy} value={say} onChange={(e) => setSay(e.target.value)} /></form>
    {change && <div className="space-add" role="group" aria-label="Add a part"><small>Add a part</small>{KINDS_OF_PART.filter((k) => k !== 'calendar' || !s.parts.some((p) => p.kind === 'calendar')).map((k) => <button key={k} className="btn small" title={PARTS[k].about} onClick={() => ui.run(() => api.saveSpacePart({ spaceId: s.id, kind: k }))}><Plus size={13} />{PARTS[k].name}</button>)}</div>}
    <div className="space-parts">{s.parts.map((p, i) => <section key={p.id} className={`space-part ${wide.has(p.id) ? 'broad' : ''}`} aria-label={p.name}>
      <header>{change ? <SaveField bare label="Name of this part" maxLength={80} value={p.name} save={(v) => { if (v.trim()) void ui.run(() => api.saveSpacePart({ id: p.id, name: v.trim() })) }} /> : <h2>{p.name}</h2>}
        {change && <span className="tools"><button className="icon" disabled={!i} aria-label={`Move ${p.name} up`} onClick={() => ui.run(() => api.moveSpacePart(p.id, true))}><ArrowUp size={15} /></button><button className="icon" disabled={i === s.parts.length - 1} aria-label={`Move ${p.name} down`} onClick={() => ui.run(() => api.moveSpacePart(p.id, false))}><ArrowDown size={15} /></button>
          <button className="icon" aria-label={`Remove ${p.name}`} title="Remove this part" onClick={() => ui.run(async () => { await api.deleteSpacePart(p.id); ui.toast({ text: `${p.name} removed`, undo: () => void ui.run(() => api.restoreSpacePart(p.id)) }) })}><Trash2 size={15} /></button></span>}</header>
      <Body s={s} p={p} change={change} edit={setEdit} folder={folder[p.id] ?? ''} open={(g) => setFolder({ ...folder, [p.id]: g })} />
    </section>)}</div>
    {!s.parts.length && <p className="none">This page is empty. Choose “Change this page” to add a part.</p>}
    {edit && <ItemForm key={edit.item?.id ?? 'new'} s={s} edit={{ ...edit, item: edit.item && (s.parts.flatMap((p) => p.items).find((x) => x.id === edit.item!.id) ?? edit.item) }} close={() => setEdit(null)} />}
  </div>
}

const BROAD = ['board', 'calendar', 'table']
/** Two small parts share a row. One that would stand alone takes the whole width. */
const broad = (parts: SpacePart[]) => { const wide = new Set<string>(); for (let i = 0; i < parts.length; i++) { const p = parts[i]!, next = parts[i + 1]; if (BROAD.includes(p.kind) || !next || BROAD.includes(next.kind)) wide.add(p.id); else i++ } return wide }
interface BodyProps { s: SpaceDetail; p: SpacePart; change: boolean; edit: (e: Edit) => void; folder: string; open: (g: string) => void }
function Body(x: BodyProps): ReactNode {
  switch (x.p.kind) {
    case 'folders': return <Folders {...x} />
    case 'board': return <Board {...x} />
    case 'table': return <Table {...x} />
    case 'calendar': return <Month {...x} />
    case 'habit': return <Habit {...x} />
    case 'progress': return <Progress {...x} />
    case 'notes': return <Notes {...x} />
    default: return <List {...x} items={x.p.items} groupId="" />
  }
}
/** Typed in one line. "Essay friday 5pm" gets its day and time. */
function Add({ p, groupId, label }: { p: SpacePart; groupId: string; label: string }) {
  const ui = useUi(), [text, setText] = useState('')
  const add = () => ui.run(async () => {
    if (p.kind === 'links') { const m = text.match(/(?:https?:\/\/)?(?:[a-z\d-]+\.)+[a-z]{2,}(?:[/:?#]\S*)?/i); if (!m) throw new Error('Enter a web address, such as moodle.org'); const url = /^http/i.test(m[0]) ? m[0] : `https://${m[0]}`, rest = text.replace(m[0], '').replace(/[:,-]+\s*$|^\s*[:,-]+/g, '').trim(); await api.saveSpaceItem({ partId: p.id, title: rest || new URL(url).hostname.replace(/^www\./, ''), url }) }
    else { const t = p.kind === 'habit' ? { title: text.trim(), dueDate: null, dueTime: null } : parseCapture(text); await api.saveSpaceItem({ partId: p.id, groupId, title: t.title || text.trim(), day: t.dueDate ?? null, time: t.dueTime ?? null }) }
    setText('')
  })
  return <form className="mini space-new" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void add() }}><input aria-label={`${label} (${groupId ? p.groups.find((g) => g.id === groupId)?.name : p.name})`} placeholder={label} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />{text.trim() && <button className="btn small">Add</button>}</form>
}
const Due = ({ x }: { x: SpaceItem }) => { const today = toDay(new Date()); return x.day ? <span className={!x.doneAt && x.day < today ? 'late' : ''}>{dayLabel(x.day, today)}{x.time ? `, ${timeLabel(x.time)}` : ''}</span> : null }

function List({ p, items, groupId, edit }: BodyProps & { items: SpaceItem[]; groupId: string }) {
  const ui = useUi(), [old, setOld] = useState(false), open = items.filter((x) => !x.doneAt).sort((a, b) => `${a.day ?? '9999'} ${a.time ?? '24'}`.localeCompare(`${b.day ?? '9999'} ${b.time ?? '24'}`)), done = items.filter((x) => x.doneAt), links = p.kind === 'links'
  return <div>
    {[...open, ...(old ? done : [])].map((x) => <div key={x.id} className={`row ${x.doneAt ? 'is-done' : ''}`}>
      {!links && <input type="checkbox" className="check" checked={!!x.doneAt} aria-label={`Mark "${x.title}" ${x.doneAt ? 'not done' : 'done'}`} onChange={() => ui.run(() => api.saveSpaceItem({ id: x.id, done: !x.doneAt }))} />}
      <button className="row-main" onClick={() => edit({ part: p, item: x })}><span className="row-title">{x.title}</span><span className="row-meta"><Due x={x} /></span></button>
      {x.url && <a className="icon" href={x.url} target="_blank" rel="noreferrer" aria-label={`Open ${x.title}`} title={x.url}><ExternalLink size={14} /></a>}
    </div>)}
    <Add p={p} groupId={groupId} label={links ? 'Paste a link' : p.kind === 'folders' ? 'Add to this folder' : 'Add, for example: essay friday 5pm'} />
    {done.length > 0 && <button className="link space-done" onClick={() => setOld(!old)}>{old ? 'Hide what is done' : `${done.length} done`}</button>}
  </div>
}

function NewGroup({ p, label }: { p: SpacePart; label: string }) {
  const ui = useUi(), [name, setName] = useState('')
  return <form className="mini" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void ui.run(async () => { await api.saveSpaceGroup({ partId: p.id, name }); setName('') }) }}><input aria-label={`${label} (${p.name})`} placeholder={label} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />{name.trim() && <button className="btn small">Add</button>}</form>
}
/** The name of a folder, step or column while the page is being changed. */
function GroupName({ p, g }: { p: SpacePart; g: SpacePart['groups'][number] }) {
  const ui = useUi(), n = p.items.filter((x) => x.groupId === g.id).length
  return <span className="space-group"><SaveField bare label={`Name of ${g.name}`} maxLength={80} value={g.name} save={(v) => { if (v.trim()) void ui.run(() => api.saveSpaceGroup({ partId: p.id, id: g.id, name: v.trim() })) }} />
    {p.kind === 'table' && <select aria-label={`Kind of ${g.name}`} value={g.type ?? 'text'} onChange={(e) => ui.run(() => api.saveSpaceGroup({ partId: p.id, id: g.id, type: e.target.value as ColumnType }))}><option value="text">Text</option><option value="number">Number</option><option value="date">Date</option><option value="check">Tick</option></select>}
    <button className="icon" aria-label={`Remove ${g.name}`} onClick={() => ui.run(async () => { await api.saveSpaceGroup({ partId: p.id, id: g.id, gone: true }); ui.toast({ text: `${g.name} removed${n ? ` with ${n} ${n === 1 ? 'entry' : 'entries'}` : ''}`, undo: () => void ui.run(() => api.saveSpaceGroup({ partId: p.id, id: g.id, gone: false })) }) })}><X size={14} /></button></span>
}

function Folders(x: BodyProps) {
  const { p, change, folder, open } = x, g = p.groups.find((y) => y.id === folder)
  if (change) return <div className="stack">{p.groups.map((y) => <GroupName key={y.id} p={p} g={y} />)}<NewGroup p={p} label="Add a folder" /></div>
  if (g) return <div><button className="back" onClick={() => open('')}><ArrowLeft size={15} />All folders</button><h3>{g.name}</h3><List {...x} items={p.items.filter((y) => y.groupId === g.id)} groupId={g.id} /></div>
  return <div className="space-folders">{p.groups.map((y) => { const l = p.items.filter((i) => i.groupId === y.id), left = l.filter((i) => !i.doneAt).length; return <button key={y.id} className="linked" onClick={() => open(y.id)}><Folder size={19} /><span><b>{y.name}</b><small>{!l.length ? 'Empty' : left === l.length ? `${l.length} ${l.length === 1 ? 'entry' : 'entries'}` : `${left} open, ${l.length - left} done`}</small></span></button> })}</div>
}

const DRAG = 'text/asistoo-space'
function Board({ p, change, edit }: BodyProps) {
  const ui = useUi(), [over, setOver] = useState('')
  const move = (id: string, groupId: string) => { if (id && p.items.find((x) => x.id === id)?.groupId !== groupId) void ui.run(() => api.saveSpaceItem({ id, groupId })) }
  if (change) return <div className="stack">{p.groups.map((g) => <GroupName key={g.id} p={p} g={g} />)}<NewGroup p={p} label="Add a step" /></div>
  return <div className="board space-board">{p.groups.map((g) => { const l = p.items.filter((x) => x.groupId === g.id); return <section key={g.id} className={`col ${over === g.id ? 'over' : ''}`} aria-label={g.name}
    onDragOver={(e) => { if (e.dataTransfer.types.includes(DRAG)) { e.preventDefault(); setOver(g.id) } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver('') }} onDrop={(e) => { e.preventDefault(); setOver(''); move(e.dataTransfer.getData(DRAG), g.id) }}>
    <h2>{g.name}<span className="count">{l.length}</span></h2>
    <div className="col-cards">{l.map((x) => <button key={x.id} className="card" draggable onDragStart={(e) => { e.dataTransfer.setData(DRAG, x.id); e.dataTransfer.effectAllowed = 'move' }} onClick={() => edit({ part: p, item: x })}><b>{x.title}</b>{x.body && <span>{x.body.slice(0, 80)}</span>}{x.day && <small><Due x={x} /></small>}</button>)}<Add p={p} groupId={g.id} label="Add a card" /></div>
  </section> })}</div>
}

const plain = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
function Table({ p, change }: BodyProps) {
  const ui = useUi(), cols = p.groups, value = (x: SpaceItem, i: number) => x.values[cols[i]!.id] ?? (i === 0 ? x.title : '')
  const set = (x: SpaceItem, i: number, v: string) => ui.run(() => api.saveSpaceItem({ id: x.id, ...(i === 0 && { title: v.trim().slice(0, 300) }), values: { [cols[i]!.id]: v } }))
  if (change) return <div className="stack">{cols.map((g) => <GroupName key={g.id} p={p} g={g} />)}<NewGroup p={p} label="Add a column" /></div>
  const numbers = (i: number) => p.items.map((x) => value(x, i)).filter((v) => v !== '' && !Number.isNaN(Number(v))).map(Number)
  return <div className="space-table"><table><thead><tr>{cols.map((c) => <th key={c.id} className={c.type === 'number' ? 'num' : ''}>{c.name}</th>)}<th /></tr></thead>
    <tbody>{p.items.map((x) => <tr key={x.id}>{cols.map((c, i) => <td key={c.id}>{c.type === 'check' ? <input type="checkbox" className="box" aria-label={`${c.name}, ${x.title || 'new row'}`} checked={value(x, i) === '1'} onChange={(e) => set(x, i, e.target.checked ? '1' : '')} />
      : <SaveField bare label={`${c.name}, ${x.title || 'new row'}`} type={c.type === 'number' ? 'number' : c.type === 'date' ? 'date' : 'text'} step={c.type === 'number' ? 'any' : undefined} className={c.type === 'number' ? 'num' : ''} maxLength={2000} value={value(x, i)} save={(v) => set(x, i, v)} />}</td>)}
      <td><button className="icon" aria-label={`Remove row ${x.title}`} onClick={() => ui.run(async () => { await api.deleteSpaceItem(x.id); ui.toast({ text: 'Row removed', undo: () => void ui.run(() => api.restoreSpaceItem(x.id)) }) })}><X size={14} /></button></td></tr>)}</tbody>
    {p.items.length > 1 && cols.some((c, i) => c.type === 'number' && numbers(i).length > 1) && <tfoot><tr>{cols.map((c, i) => { const n = c.type === 'number' ? numbers(i) : []; return <td key={c.id} className="num">{n.length > 1 && <small>{plain(n.reduce((a, b) => a + b, 0))} in all<br />{plain(n.reduce((a, b) => a + b, 0) / n.length)} on average</small>}</td> })}<td /></tr></tfoot>}
  </table><button className="btn small quiet" onClick={() => ui.run(() => api.saveSpaceItem({ partId: p.id, title: '' }))}><Plus size={14} />Add a row</button></div>
}

/** Everything on the page that has a day. */
function Month({ s, p, edit }: BodyProps) {
  const today = toDay(new Date()), [month, setMonth] = useState(today.slice(0, 7)), first = startOfWeek(`${month}-01`), move = (n: number) => { const d = fromDay(`${month}-01`); setMonth(toDay(new Date(d.getFullYear(), d.getMonth() + n, 1)).slice(0, 7)) }
  const weeks = Math.ceil((Math.round((fromDay(`${month}-01`).getTime() - fromDay(first).getTime()) / 86_400_000) + new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate()) / 7), days = Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i))
  const all = s.parts.flatMap((part) => part.kind === 'table' ? part.items.flatMap((item) => part.groups.filter((g) => g.type === 'date' && item.values[g.id]).map((g) => ({ part, item, day: item.values[g.id]! }))) : part.items.filter((x) => x.day).map((item) => ({ part, item, day: item.day! })))
  return <div>
    <div className="plan-bar tools"><b>{fromDay(`${month}-01`).toLocaleDateString('en', { month: 'long', year: 'numeric' })}</b><span className="grow" /><button className="btn small" onClick={() => setMonth(today.slice(0, 7))}>Today</button><button className="icon" aria-label="Earlier month" onClick={() => move(-1)}><ChevronLeft size={16} /></button><button className="icon" aria-label="Later month" onClick={() => move(1)}><ChevronRight size={16} /></button></div>
    <div className="cal-month space-month" style={{ gridTemplateRows: `auto repeat(${weeks}, minmax(74px, auto))` }}>{days.slice(0, 7).map((d) => <small key={d} className="dow">{fromDay(d).toLocaleDateString('en', { weekday: 'short' })}</small>)}
      {days.map((d) => <div key={d} className={`${d === today ? 'is-today' : ''} ${d.startsWith(month) ? '' : 'other'}`}>
        <button className="date" aria-label={`Add on ${fromDay(d).toLocaleDateString('en', { day: 'numeric', month: 'long' })}`} onClick={() => edit({ part: p, day: d })}><b>{fromDay(d).getDate()}</b></button>
        {all.filter((x) => x.day === d).sort((a, b) => (a.item.time ?? '').localeCompare(b.item.time ?? '')).map((x) => <button key={`${x.item.id}${x.day}`} className={`chip post ${x.item.doneAt ? 'out' : ''}`} title={x.item.title} onClick={() => { if (x.part.kind !== 'table') edit({ part: x.part, item: x.item }) }}>{x.item.time && <small>{timeLabel(x.item.time)}</small>}{x.item.title}</button>)}</div>)}</div>
  </div>
}

function Habit({ p }: BodyProps) {
  const ui = useUi(), today = toDay(new Date()), days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))
  /** Today still counts as open, so a row is not lost in the morning. */
  const row = (x: SpaceItem) => { let n = 0; for (let d = x.values[today] ? today : addDays(today, -1); x.values[d]; d = addDays(d, -1)) n++; return n }
  return <div><table className="space-habit"><thead><tr><th />{days.map((d) => <th key={d} className={d === today ? 'now-day' : ''}>{fromDay(d).toLocaleDateString('en', { weekday: 'short' })}</th>)}<th /></tr></thead>
    <tbody>{p.items.map((x) => <tr key={x.id}><td>{x.title}{row(x) > 1 && <small>{row(x)} days in a row</small>}</td>{days.map((d) => <td key={d}><input type="checkbox" className="check" checked={!!x.values[d]} aria-label={`${x.title}, ${d === today ? 'today' : fromDay(d).toLocaleDateString('en', { weekday: 'long' })}`} onChange={(e) => ui.run(() => api.tickSpaceItem(x.id, d, e.target.checked))} /></td>)}
      <td><button className="icon" aria-label={`Remove ${x.title}`} onClick={() => ui.run(async () => { await api.deleteSpaceItem(x.id); ui.toast({ text: `${x.title} removed`, undo: () => void ui.run(() => api.restoreSpaceItem(x.id)) }) })}><X size={13} /></button></td></tr>)}</tbody></table>
    <Add p={p} groupId="" label="Add something for every day" /></div>
}
function Progress({ p }: BodyProps) {
  const ui = useUi(), [n, setN] = useState(''), save = (x: { have?: number; goal?: number; unit?: string }) => ui.run(() => api.saveSpacePart({ id: p.id, ...x })), number = (v: string, f: (n: number) => void) => { const x = Number(v); if (v.trim() && x >= 0) f(x) }
  return <div className="stack"><div className="bar"><p><b>{plain(p.have)}</b> of {plain(p.goal)} {p.unit}<span className="count">{Math.min(100, Math.round((p.have / p.goal) * 100))}%</span></p><i><u style={{ width: `${Math.min(100, (p.have / p.goal) * 100)}%` }} /></i></div>
    <form className="mini" onSubmit={(e) => { e.preventDefault(); number(n, (x) => { void save({ have: Math.round((p.have + x) * 100) / 100 }); setN('') }) }}><input type="number" step="any" min={0} aria-label={`Add to ${p.name}`} placeholder="Add a number" value={n} onChange={(e) => setN(e.target.value)} /><button className="btn small" disabled={!n.trim()}>Add</button></form>
    <div className="space-goal"><SaveField label="So far" type="number" min={0} step="any" value={String(p.have)} save={(v) => number(v, (have) => void save({ have }))} /><SaveField label="Goal" type="number" min={0} step="any" value={String(p.goal)} save={(v) => number(v, (goal) => void save({ goal }))} /><SaveField label="Of what" maxLength={20} placeholder="books" value={p.unit} save={(unit) => void save({ unit })} /></div></div>
}
function Notes({ p }: BodyProps) { const ui = useUi(); return <SaveField bare multiline rows={6} className="long" label={p.name} placeholder="Write anything" maxLength={100000} value={p.text} save={(text) => ui.run(() => api.saveSpacePart({ id: p.id, text }))} /> }

function ItemForm({ s, edit: { part, item, day }, close }: { s: SpaceDetail; edit: Edit; close: () => void }) {
  const ui = useUi(), p = s.parts.find((x) => x.id === part.id) ?? part, [title, setTitle] = useState(''), [when, setWhen] = useState(day ?? ''), [time, setTime] = useState(''), save = (x: Omit<Parameters<typeof api.saveSpaceItem>[0], 'id'>) => ui.run(() => api.saveSpaceItem({ id: item!.id, ...x }))
  if (!item) return <Modal title={when ? `Add on ${fromDay(when).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' })}` : 'Add'} close={close}><form className="stack" onSubmit={(e) => { e.preventDefault(); if (title.trim()) void ui.run(async () => { await api.saveSpaceItem({ partId: p.id, title, day: when || null, time: when && time ? time : null }); close() }) }}>
    <label>What<input autoFocus maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} /></label><div className="grid2"><label>Day<input type="date" value={when} onChange={(e) => setWhen(e.target.value)} /></label><label>Time<input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label></div><footer><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={!title.trim()}>Add</button></footer></form></Modal>
  return <Modal title={p.name} close={close}><div className="stack">
    <SaveField label="Title" maxLength={300} value={item.title} save={(v) => { if (v.trim()) void save({ title: v }) }} />
    {p.kind !== 'links' && <div className="grid2"><label>Day<input type="date" value={item.day ?? ''} onChange={(e) => save({ day: e.target.value || null })} /></label><label>Time<input type="time" disabled={!item.day} value={item.time ?? ''} onChange={(e) => save({ time: e.target.value || null })} /></label></div>}
    {p.groups.length > 1 && <label>{p.kind === 'folders' ? 'Folder' : 'Step'}<select value={item.groupId} onChange={(e) => save({ groupId: e.target.value })}>{p.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
    <SaveField label="Notes" multiline rows={5} maxLength={50000} value={item.body} save={(body) => save({ body })} />
    <SaveField label="Link" placeholder="https://" maxLength={2000} value={item.url} save={(v) => save({ url: v.trim() && !/^https?:/i.test(v.trim()) ? `https://${v.trim()}` : v.trim() })} />
    <Attached kind="space" id={item.id} />
    <footer className="space-foot">{p.kind !== 'links' && <label className="tick"><input type="checkbox" className="box" checked={!!item.doneAt} onChange={(e) => save({ done: e.target.checked })} />Done</label>}<span className="grow" />
      {item.url && <a className="btn small" href={item.url} target="_blank" rel="noreferrer"><ExternalLink size={14} />Open link</a>}<button className="btn small danger" onClick={() => ui.run(async () => { await api.deleteSpaceItem(item.id); close(); ui.toast({ text: `${item.title} deleted`, undo: () => void ui.run(() => api.restoreSpaceItem(item.id)) }) })}><Trash2 size={14} />Delete</button></footer>
  </div></Modal>
}
