import { useState } from 'react'
import type { CalendarAccount, Hours } from '@shared/calendar'
import { api, useLive, useUi } from '../lib'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function CalendarSettings() {
  const ui = useUi()
  const setup = useLive(() => api.calendarSetup(), []), hours = useLive(() => api.getHours(), [])
  if (!setup || !hours) return null
  const save = (p: Partial<Hours>) => ui.run(() => api.setHours({ ...hours, ...p }))
  const day = (i: number, v: [string, string] | null) => save({ days: hours.days.map((d, n) => (n === i ? v : d)) })
  return <>
    <GoogleCalendar />
    {setup.accounts.length > 0 && <section><h2>Calendars</h2><p>A calendar that is not shown is also ignored when finding free time. New events go to the main one.</p>
      <div className="rows">{setup.calendars.map((c) => <div key={c.id} className="set-row"><label className="tick grow"><input type="checkbox" className="box" checked={c.shown} disabled={c.isDefault} onChange={(e) => { const shown = e.target.checked; void ui.run(() => api.setCalendar(c.id, { shown })) }} /><i className="dot" style={{ background: c.color }} />{c.name}</label>
        {c.writable && <label className="tick"><input type="radio" name="main-calendar" checked={c.isDefault} onChange={() => ui.run(() => api.setCalendar(c.id, { isDefault: true }))} />Main</label>}</div>)}</div></section>}
    <section><h2>Working hours</h2><p>Meeting times are only suggested inside these hours.</p>
      <div className="hours">{[1, 2, 3, 4, 5, 6, 0].map((i) => { const d = hours.days[i]; return (
        <div key={i}><label className="tick"><input type="checkbox" className="box" checked={!!d} onChange={(e) => day(i, e.target.checked ? ['09:00', '17:00'] : null)} />{DAYS[i]}</label>
          {d ? <><input type="time" aria-label={`${DAYS[i]} from`} value={d[0]} onChange={(e) => e.target.value && e.target.value < d[1] && day(i, [e.target.value, d[1]])} /><span>to</span><input type="time" aria-label={`${DAYS[i]} to`} value={d[1]} onChange={(e) => e.target.value > d[0] && day(i, [d[0], e.target.value])} /></> : <span className="soft">Off</span>}</div>) })}</div>
      <div className="inline">
        <label>Gap around meetings<select value={hours.buffer} onChange={(e) => save({ buffer: Number(e.target.value) })}>{[0, 5, 10, 15, 30, 60].map((n) => <option key={n} value={n}>{n ? `${n} minutes` : 'None'}</option>)}</select></label>
        <label>Shortest notice<select value={hours.notice} onChange={(e) => save({ notice: Number(e.target.value) })}>{([[0, 'None'], [1, '1 hour'], [2, '2 hours'], [4, '4 hours'], [24, '1 day'], [48, '2 days']] as const).map(([n, l]) => <option key={n} value={n}>{l}</option>)}</select></label>
        <label>Remind me before meetings<select value={hours.remind} onChange={(e) => save({ remind: Number(e.target.value) })}>{[0, 5, 10, 15, 30, 60].map((n) => <option key={n} value={n}>{n ? `${n} minutes` : 'Never'}</option>)}</select></label></div>
    </section>
  </>
}

/** Connecting Google, also shown in the guided setup. */
export function GoogleCalendar() {
  const ui = useUi(), setup = useLive(() => api.calendarSetup(), []), [guide, setGuide] = useState(false)
  const connect = () => ui.run(async () => { await api.connectGoogle(); ui.toast({ text: 'Google Calendar connected' }) })
  const choose = () => ui.run(async () => { if (await api.chooseGoogleClient()) ui.toast({ text: 'File added. Now connect your Google account.' }) })
  return setup ? <section><h2>Google Calendar</h2><p>Shows your Google events here, and puts events you add here into Google. Without it, the calendar works on this computer only.</p>
      {setup.accounts.map((a) => <Account key={a.id} a={a} connect={connect} />)}
      {setup.connecting ? <div className="ask">Finish signing in in your browser.<button className="btn small" onClick={() => ui.run(() => api.cancelGoogle())}>Cancel</button></div>
        : setup.hasClient ? <div className="tools left"><button className="btn small primary" onClick={connect}>{setup.accounts.length ? 'Connect another account' : 'Connect Google account'}</button><button className="btn small" onClick={choose}>Replace client file</button></div>
          : !guide && <button className="btn small" onClick={() => setGuide(true)}>Set up Google Calendar</button>}
      {!setup.hasClient && guide && <><p>Google asks every app to identify itself. This is a free, one-time setup.</p>
        <ol className="steps">
          <li><a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">Create a Google Cloud project</a> named Asistoo.</li>
          <li><a href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com" target="_blank" rel="noreferrer">Turn on the Google Calendar API</a> for that project.</li>
          <li><a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">Set up the sign-in screen</a>. With Google Workspace, choose Internal. With normal Gmail, choose External, then press Publish app under Audience. If you leave it in Testing, Google signs you out every 7 days.</li>
          <li><a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">Create a client</a> of the type Desktop app and download its JSON file.</li>
          <li>Choose that file here.</li></ol>
        <p className="soft">Google may then warn that the app is not verified, because it is your own. Choose Advanced to continue.</p>
        <button className="btn small primary" onClick={choose}>Choose the JSON file</button></>}
    </section> : null
}

function Account({ a, connect }: { a: CalendarAccount; connect: () => void }) {
  const ui = useUi()
  const [sure, setSure] = useState(false), bad = a.state === 'error' || a.state === 'signin'
  return <div className="account"><div className="split"><b>{a.email}</b><small className={bad ? 'late' : ''}>{a.state === 'syncing' ? 'Checking…' : a.error || (a.lastSync ? `Checked ${new Date(a.lastSync).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}` : 'Not checked yet')}</small></div>
    {sure ? <div className="ask">Its events are removed from this computer. Google Calendar is not changed.<button className="btn small danger" onClick={() => ui.run(() => api.disconnectGoogle(a.id))}>Disconnect</button><button className="btn small" onClick={() => setSure(false)}>Cancel</button></div>
      : <div className="tools left">{a.state === 'signin' && <button className="btn small primary" onClick={connect}>Connect again</button>}<button className="btn small" onClick={() => setSure(true)}>Disconnect</button></div>}</div>
}
