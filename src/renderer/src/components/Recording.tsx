import { Mic, Square } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, useLive, useUi } from '../lib'

const Clock = ({ since }: { since: string }) => { const [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t) }, []); const s = Math.max(0, Math.floor((Date.now() - new Date(since).getTime()) / 1000)), two = (n: number) => String(n).padStart(2, '0'); return <span className="clock">{s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}{s >= 3600 ? two(Math.floor(s / 60) % 60) : Math.floor(s / 60)}:{two(s % 60)}</span> }
/** Always in sight while a meeting is written down. */
export function RecordingBar() {
  const ui = useUi(), r = useLive(() => api.recording(), [])
  if (!r || (!r.on && !r.writing)) return null
  return <div className="recording" role="status">{r.on ? <><i /><span><b>{r.title}</b><small>Writing it down <Clock since={r.since} />{r.micOnly && '. Only your microphone is heard. Use loudspeakers for the others.'}</small></span><button className="btn small" onClick={() => ui.run(() => api.stopRecording())}><Square size={12} />Stop</button></> : <span>Writing the notes of the meeting…</span>}</div>
}
export function RecordButton({ title }: { title: string }) {
  const ui = useUi(), r = useLive(() => api.recording(), [])
  if (!r || r.on) return null
  return <button className="btn small" title="Writes down what is said, then sums it up. The sound is not kept. Tell the others first." onClick={() => ui.run(async () => { await api.startRecording(title); ui.toast({ text: 'Writing it down. Please tell the others.' }) })}><Mic size={14} />Write down this meeting</button>
}
