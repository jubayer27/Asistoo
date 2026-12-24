import { CloudAiSettings } from '../components/CloudAi'
import { PhoneSettings } from '../components/PhoneSettings'
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { CalendarSettings } from '../components/CalendarSettings'
import { MailSettings } from '../components/MailSettings'
import { SaveField } from '../components/form'
import { POWERS } from '@shared/power'
import { PAGES, type Page } from '@shared/setup'
import type { Area } from '@shared/types'
import { api, useLive, useUi } from '../lib'

export function Settings() {
  const ui = useUi()
  const info = useLive(() => api.info(), [])
  const [pw, setPw] = useState(''), [again, setAgain] = useState(''), [restorePw, setRestorePw] = useState(''), [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  const act = async (fn: () => Promise<void>) => { setBusy(true); await ui.run(fn); setBusy(false) }
  return (
    <div className="page settings">
      <header className="head"><h1>Settings</h1>{info && <p>{plural(info.tasks, 'task')}, {plural(info.notes, 'note')} and {info.people} {info.people === 1 ? 'person' : 'people'}, stored only on this computer</p>}</header>

      <section><h2>Setup guide</h2><p>Walks you through email, calendar, the AI, voice and reminders. Nothing you have set is lost.</p><button className="btn small" onClick={() => ui.go('setup-guide')}>Open the setup guide</button></section>

      <section><h2>Change things by voice</h2><p>Nearly every setting of every page can be changed by saying or typing it to the assistant, for example “speak slower”, “my work hours are 10 to 7, not on Friday”, “hide the news page” or “add a stage called Interview after Documents”. Everything can be undone.</p><button className="btn small" onClick={() => void ui.run(async () => { await api.askAssistant('set me up'); ui.go('assistant') })}>Set up by talking</button></section>

      <MenuSettings />

      <section><h2>Areas</h2><p>Areas group your tasks and notes, such as a business or a course.</p>
        <div className="area-list">{ui.areas.map((a) => <AreaRow key={a.id} area={a} />)}</div>
        <button className="btn small" onClick={() => ui.run(() => api.saveArea({ name: 'New area', color: '#b07a2a' }))}>Add area</button>
      </section>

      {info && <section><h2>Phone numbers</h2><p>Used to open WhatsApp for numbers saved without a country code.</p>
        <div className="inline"><SaveField label="Your usual country code" placeholder="For example 44" value={info.countryCode} save={(v) => ui.run(() => api.setCountryCode(v))} /></div>
      </section>}

      <DaySettings />
      <PhoneSettings />
      <MailSettings />
      <CloudAiSettings />
      <CalendarSettings />

      {info && <section><h2>Speed and memory</h2><p>Automatic fits Asistoo to the memory, processor and battery of this computer. It uses {POWERS.find((p) => p[0] === info.powerNow)![1].toLowerCase()} now.</p>
        <div className="inline"><label>Power use<select value={info.power} onChange={(e) => { const v = e.target.value; void ui.run(() => api.setPower(v)) }}>{POWERS.map(([p, n]) => <option key={p} value={p}>{n}</option>)}</select></label></div>
        <small>{POWERS.find((p) => p[0] === info.power)![2]}.</small></section>}

      <section><h2>Back up</h2><p>Saves one encrypted file that opens on any computer with your password. Keep it somewhere other than this computer. A forgotten password cannot be recovered.</p>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); void act(async () => { const f = await api.backup(pw); if (f) { setPw(''); setAgain(''); ui.toast({ text: 'Backup saved' }) } }) }}>
          <label>Backup password<input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
          <label>Repeat password<input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} /></label>
          <button className="btn primary" disabled={busy || pw.length < 8 || pw !== again}>Save backup</button>
        </form>
        <small>{pw && pw.length < 8 ? 'Use at least 8 characters.' : again && pw !== again ? 'The passwords do not match yet.' : info?.lastAutoBackup ? `The app also keeps 7 daily copies on this computer. Latest: ${new Date(info.lastAutoBackup).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}.` : ''}</small>
      </section>

      <section><h2>Restore</h2><p>Replaces everything in the app with the contents of a backup. You are asked to confirm first.</p>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); void act(async () => { if (await api.restore(restorePw)) { setRestorePw(''); ui.toast({ text: 'Backup restored' }) } }) }}>
          <label>Password for that backup<input type="password" autoComplete="off" value={restorePw} onChange={(e) => setRestorePw(e.target.value)} /></label>
          <button className="btn" disabled={busy || !restorePw}>Choose backup file</button>
        </form>
      </section>

      <section><h2>Export</h2><p>Saves your tasks, notes, people, pipelines, events, meeting notes, content, learning, saved news, routines and assistant chat as a JSON file. Email stays in your mailbox and is not included. The file is not encrypted, so anyone who has it can read it.</p>
        <button className="btn" onClick={() => act(async () => { if (await api.exportJson()) ui.toast({ text: 'Export saved' }) })}>Export as JSON</button>
      </section>

      {info?.hasSample && <section><h2>Sample data</h2><p>Removes the example tasks, notes, events, people, topic and content, including any you edited. Your own items stay.</p>
        <button className="btn" onClick={() => act(async () => { await api.removeSample(); ui.toast({ text: 'Sample data removed' }) })}>Remove sample data</button>
      </section>}

      <section><h2>Delete all data</h2><p>Permanently deletes every task, note, person, pipeline, topic, piece of content, downloaded email, news, routine, assistant chat and daily copy on this computer. Downloaded speech models stay. Backup files you saved elsewhere are not touched. This cannot be undone.</p>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); void act(async () => { await api.deleteAll(); setWord(''); ui.toast({ text: 'All data deleted' }) }) }}>
          <label>Type DELETE to confirm<input value={word} onChange={(e) => setWord(e.target.value)} /></label>
          <button className="btn danger" disabled={busy || word !== 'DELETE'}>Delete all data</button>
        </form>
      </section>
      {info && <small>Asistoo {info.version}. Data folder: <span className="path">{info.dataDir}</span></small>}
    </div>
  )
}

const MENU: Record<Page, string> = { assistant: 'Assistant', tasks: 'Tasks', notes: 'Notes', people: 'People', mail: 'Email', calendar: 'Calendar', content: 'Content', news: 'News', learning: 'Learning', projects: 'Projects', money: 'Money', automations: 'Automations' }
function MenuSettings() {
  const ui = useUi(), setup = useLive(() => api.setup(), [])
  if (!setup) return null
  return <section><h2>Menu</h2><p>Choose what you want to see in the sidebar. Hiding something does not delete or stop it, and search still finds it.</p>
    <div className="menu-choice">{PAGES.map((p) => <label key={p} className="tick"><input type="checkbox" className="box" checked={!setup.hidden.includes(p)} onChange={(e) => { const on = e.target.checked; void ui.run(() => api.setHidden(on ? setup.hidden.filter((x) => x !== p) : [...setup.hidden, p])) }} />{MENU[p]}</label>)}</div></section>
}

export function DaySettings() {
  const ui = useUi()
  const times = useLive(() => api.getDayTimes(), []), read = useLive(() => api.getBriefing(), []), agent = useLive(() => api.agent(), [])
  if (!times || !agent) return null
  const row = (key: 'morning' | 'evening', label: string, usual: string) => <div><label className="tick"><input type="checkbox" className="box" checked={!!times[key]} onChange={(e) => { const on = e.target.checked; void ui.run(() => api.setDayTimes({ [key]: on ? usual : null })) }} />{label}</label>
    {times[key] ? <input type="time" aria-label={`${label} time`} value={times[key]!} onChange={(e) => { const v = e.target.value; if (v) void ui.run(() => api.setDayTimes({ [key]: v })) }} /> : <span className="soft">Off</span>}</div>
  return <section><h2>Daily reminders</h2><p>A notification to plan your day in the morning and review it in the evening.</p><div className="hours">{row('morning', 'Plan my day', '08:30')}{row('evening', 'Review my day', '18:00')}
    {read !== undefined && <div><label className="tick"><input type="checkbox" className="box" checked={!!read} onChange={(e) => { const on = e.target.checked; void ui.run(() => api.setBriefing(on ? '08:30' : null)) }} />Read the briefing aloud</label>
      {read ? <input type="time" aria-label="Read the briefing aloud time" value={read} onChange={(e) => { const v = e.target.value; if (v) void ui.run(() => api.setBriefing(v)) }} /> : <span className="soft">Off</span>}</div>}</div>
    {read && <small>It waits until you are at the computer, and until a film or call is over. Say “stop” to end it, or “skip” for the next part.</small>}
    <label className="tick"><input type="checkbox" className="box" checked={agent.tell} onChange={(e) => { const on = e.target.checked; void ui.run(() => api.setPlanNotices(on)) }} />Tell me when planned work starts, and when the plan slips</label></section>
}

function AreaRow({ area }: { area: Area }) {
  const ui = useUi()
  const [name, setName] = useState(area.name)
  const [sure, setSure] = useState(false)
  return (
    <div className="area-row">
      <input type="color" aria-label={`Colour for ${area.name}`} defaultValue={area.color} onBlur={(e) => { if (e.target.value !== area.color) void ui.run(() => api.saveArea({ ...pick(area), color: e.target.value })) }} />
      <input aria-label="Area name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
        onBlur={() => { if (!name.trim()) setName(area.name); else if (name.trim() !== area.name) void ui.run(() => api.saveArea({ ...pick(area), name: name.trim() })) }} />
      {sure ? <><span>Items keep existing without an area.</span><button className="btn small danger" onClick={() => ui.run(() => api.deleteArea(area.id))}>Delete area</button><button className="btn small" onClick={() => setSure(false)}>Cancel</button></>
        : <button className="icon" aria-label={`Delete ${area.name}`} onClick={() => setSure(true)}><Trash2 size={15} /></button>}
    </div>
  )
}
const pick = ({ id, name, color }: Area) => ({ id, name, color })
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
