import { Smartphone, Trash2 } from 'lucide-react'
import { dayLabel, timeLabel, toDay, toTime } from '@shared/dates'
import { api, useLive, useUi } from '../lib'

const Code = ({ cells }: { cells: boolean[][] }) => <svg className="qr" viewBox={`-3 -3 ${cells.length + 6} ${cells.length + 6}`} role="img" aria-label="Code to scan with the camera of your phone" shapeRendering="crispEdges"><rect x="-3" y="-3" width={cells.length + 6} height={cells.length + 6} fill="#fff" /><path fill="#000" d={cells.flatMap((r, y) => r.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('')} /></svg>

export function PhoneSettings() {
  const ui = useUi(), p = useLive(() => api.phone(), [])
  if (!p) return null
  const at = (iso: string) => { const d = new Date(iso); return `${dayLabel(toDay(d), toDay(new Date())).toLowerCase()}, ${timeLabel(toTime(d))}` }
  return <section id="phone"><h2>Phone</h2><p>Nothing goes through a server of ours. Emails and people never go to the phone.</p>
    {p.tasks.able && <><label className="tick"><input type="checkbox" className="box" checked={p.tasks.on} onChange={(e) => { const on = e.target.checked; void ui.run(() => api.setPhoneTasks(on)) }} />Keep tasks in Apple Reminders</label>
      <small>For an iPhone, also away from home. Tasks of the next two weeks appear in a list called Asistoo and ring there. What you add to that list, for example with Siri, becomes a task here. Your iCloud account carries it, if Reminders is turned on in iCloud.</small>
      {p.tasks.problem && <p className="late">{p.tasks.problem}</p>}</>}
    <label className="tick"><input type="checkbox" className="box" checked={p.on} onChange={(e) => { const on = e.target.checked; void ui.run(() => api.setPhonePage(on)) }} />Page for the phone in the same Wi-Fi</label>
    <small>For any phone, at home. It shows today’s tasks and meetings, and you can add tasks and notes. Only phones that you connect can open it. Use it in a Wi-Fi you trust, because the connection inside it is not encrypted.</small>
    {p.problem && <p className="late">{p.problem}</p>}
    {p.on && (p.code ? <div className="pairing"><Code cells={p.code.cells} /><div><p>Open the camera of your phone and point it at the code. It works once, until {timeLabel(toTime(new Date(p.code.until)))}.</p><button className="btn small" onClick={() => ui.run(() => api.stopPairing())}>Cancel</button></div></div>
      : <div className="tools left"><button className="btn small" onClick={() => ui.run(() => api.pairPhone())}><Smartphone size={14} />Connect a phone</button>{p.address && <span className="soft">{p.address}</span>}</div>)}
    {p.devices.map((d) => <div key={d.id} className="row"><div className="row-main"><Smartphone size={15} /><span>{d.name}</span><small>Last used {at(d.lastAt)}</small></div><button className="icon" aria-label={`Remove ${d.name}`} title="Remove. It can then no longer open the page." onClick={() => ui.run(() => api.forgetPhone(d.id))}><Trash2 size={15} /></button></div>)}
  </section>
}
