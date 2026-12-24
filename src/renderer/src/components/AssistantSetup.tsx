import { ArrowDown, ArrowUp, Download, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { LANGUAGES, SHORTCUTS, STEPS, type AssistantHome, type Routine, type Step, type VoicePrefs, type VoiceSetup } from '@shared/assistant'
import { LIVELY } from '@shared/habits'
import { HUMOUR, STYLES } from '@shared/companion'
import { SPEEDS, VOICES } from '@shared/speaking'
import { api, mac, useLive, useUi } from '../lib'
import { speak, stopSpeaking } from '../mic'
import { Modal, SaveField } from './form'
import { Controls } from './Controls'
import { Hearing } from './Listening'

const READY: { name: string; steps: Step[] }[] = [
  { name: 'Start work', steps: [{ kind: 'open', text: 'Today' }, { kind: 'open', text: 'Gmail' }, { kind: 'open', text: 'WhatsApp Web' }] },
  { name: 'Start recording', steps: [{ kind: 'volume', n: 0 }, { kind: 'open', text: 'Content' }, { kind: 'open', text: 'YouTube Studio' }, { kind: 'task', text: 'Back up the footage tomorrow at 10' }] }
]
const words = (s: Step) => s.kind === 'open' ? `open ${s.text}` : s.kind === 'quit' ? `quit ${s.text}` : s.kind === 'task' ? `add the task ${s.text}` : 'n' in s ? (s.kind === 'volume' ? `volume ${s.n}` : `wait ${s.n} seconds`) : ''
const sentence = (r: Routine) => { const t = r.steps.map(words).join(', then '); return t ? t[0]!.toUpperCase() + t.slice(1) : 'No steps yet' }

export function Routines({ home, ran }: { home: AssistantHome; ran: () => void }) {
  const ui = useUi()
  const [edit, setEdit] = useState<{ id?: string; name: string; steps: Step[] } | null>(null)
  const starters = READY.filter((r) => !home.routines.some((x) => x.name.toLowerCase() === r.name.toLowerCase()))
  return <div className="manage">
    <section><h2>Routines</h2><p>Several steps that start with one sentence. Say or type its name to run it.</p>
      <div className="rows">{home.routines.map((r) => <div key={r.id} className="routine"><div><b>{r.name}</b><small title={sentence(r)}>{sentence(r)}</small></div>
        <button className="btn small" disabled={home.busy || !r.steps.length} onClick={() => { ran(); void ui.run(() => api.askAssistant(`Run ${r.name}`)) }}><Play size={13} />Run</button>
        <button className="icon" aria-label={`Edit ${r.name}`} onClick={() => setEdit(r)}><Pencil size={15} /></button>
        <button className="icon" aria-label={`Delete ${r.name}`} onClick={() => ui.run(async () => { await api.deleteRoutine(r.id); ui.toast({ text: `${r.name} deleted`, undo: () => void ui.run(() => api.saveRoutine({ name: r.name, steps: r.steps })) }) })}><Trash2 size={15} /></button></div>)}</div>
      <div className="tools left"><button className="btn" onClick={() => setEdit({ name: '', steps: [{ kind: 'open', text: '' }] })}><Plus size={15} />New routine</button>
        {starters.map((r) => <button key={r.name} className="btn" onClick={() => setEdit(structuredClone(r))}>{r.name}</button>)}</div>
    </section>
    {edit && <RoutineForm from={edit} home={home} close={() => setEdit(null)} />}
  </div>
}
function RoutineForm({ from, home, close }: { from: { id?: string; name: string; steps: Step[] }; home: AssistantHome; close: () => void }) {
  const ui = useUi()
  const [name, setName] = useState(from.name), [steps, setSteps] = useState(from.steps)
  const put = (i: number, s: Step) => setSteps((l) => l.map((x, n) => (n === i ? s : x)))
  const swap = (i: number, by: number) => setSteps((l) => { const c = [...l]; [c[i], c[i + by]] = [c[i + by]!, c[i]!]; return c })
  const kinds = home.canControl ? STEPS : STEPS.filter(([k]) => k !== 'quit' && k !== 'volume')
  return <Modal title={from.id ? 'Edit routine' : 'New routine'} close={close}>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { await api.saveRoutine({ ...(from.id && { id: from.id }), name, steps }); close() }) }}>
      <label>Name, as you will say it<input autoFocus required maxLength={80} placeholder="For example Start work" value={name} onChange={(e) => setName(e.target.value)} /></label>
      {steps.map((s, i) => <div key={i} className="step">
        <select aria-label={`Step ${i + 1}`} value={s.kind} onChange={(e) => { const k = e.target.value as Step['kind']; put(i, k === 'volume' || k === 'wait' ? { kind: k, n: k === 'wait' ? 5 : 30 } : { kind: k, text: 'text' in s ? s.text : '' }) }}>{kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {'n' in s ? <><input type="number" min={0} max={100} required aria-label={s.kind === 'wait' ? 'Seconds' : 'Volume'} value={s.n} onChange={(e) => put(i, { ...s, n: Number(e.target.value) })} /><small>{s.kind === 'wait' ? 'seconds' : 'percent'}</small></>
          : <input required maxLength={500} aria-label="What" list={s.kind === 'open' ? 'can-open' : s.kind === 'quit' ? 'can-quit' : undefined} placeholder={s.kind === 'open' ? 'An app, page, website or saved name' : s.kind === 'quit' ? 'An app' : 'For example Check WhatsApp at 5pm'} value={s.text} onChange={(e) => put(i, { ...s, text: e.target.value })} />}
        <button type="button" className="icon" aria-label="Move up" disabled={!i} onClick={() => swap(i, -1)}><ArrowUp size={15} /></button><button type="button" className="icon" aria-label="Move down" disabled={i === steps.length - 1} onClick={() => swap(i, 1)}><ArrowDown size={15} /></button>
        <button type="button" className="icon" aria-label="Remove step" onClick={() => setSteps((l) => l.filter((_, n) => n !== i))}><Trash2 size={15} /></button></div>)}
      <button type="button" className="link" onClick={() => setSteps((l) => [...l, { kind: 'open', text: '' }])}>Add a step</button>
      <datalist id="can-open">{[...home.names, ...home.apps].map((n) => <option key={n} value={n} />)}</datalist><datalist id="can-quit">{home.apps.map((n) => <option key={n} value={n} />)}</datalist>
      <footer><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={!name.trim()}>Save</button></footer>
    </form></Modal>
}

export function Names({ home }: { home: AssistantHome }) {
  const ui = useUi()
  const [name, setName] = useState(''), [url, setUrl] = useState('')
  return <div className="manage"><section><h2>Names you can say</h2><p>Give a website, file or folder a name, then say "open" and the name. Pages of this app, your pipelines, {home.apps.length ? `your ${home.apps.length} apps` : 'your apps'} and common websites already work.</p>
    <div className="rows">{home.places.map((p) => <div key={p.id} className="set-row"><SaveField bare className="name" label="Name" maxLength={80} value={p.name} save={(v) => ui.run(() => api.savePlace({ id: p.id, name: v }))} />
      {p.isFile ? <span className={p.missing ? 'late' : 'soft'}>{p.missing ? 'Moved or deleted' : 'File or folder'}</span> : <SaveField bare className="name" label="Web address" maxLength={2000} value={p.url} save={(v) => ui.run(() => api.savePlace({ id: p.id, name: p.name, url: v }))} />}
      <button className="icon" aria-label={`Remove ${p.name}`} onClick={() => ui.run(() => api.deletePlace(p.id))}><Trash2 size={15} /></button></div>)}</div>
    <form className="inline" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { await api.savePlace({ name, url }); setName(''); setUrl('') }) }}>
      <label>Name<input placeholder="Student portal" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></label><label>Web address<input placeholder="portal.example.com" maxLength={2000} value={url} onChange={(e) => setUrl(e.target.value)} /></label>
      <button className="btn" disabled={!name.trim() || !url.trim()}>Add website</button><button type="button" className="btn" onClick={() => ui.run(() => api.addPlaceFiles())}>Add files or folders</button></form>
  </section></div>
}

export function Voice() {
  const ui = useUi(), v = useLive(() => api.voiceSetup(), [])
  if (!v) return null
  const save = (p: Partial<VoicePrefs>) => ui.run(() => api.setVoice(p)), [first, second] = v.languages
  return <div className="manage">
    <section><h2>Speech model</h2><p>Turns your voice into text on this computer. Your recordings never leave it, and they are not kept. Models are downloaded from huggingface.co.</p>
      {v.mic === 'blocked' && <p className="late">The microphone is turned off for Asistoo. {mac ? 'Turn it on in System Settings, Privacy & Security, Microphone, then open Asistoo again.' : 'Allow it in the privacy settings of your computer.'}</p>}
      <div className="rows">{v.models.map((m) => { const busy = v.download?.id === m.id; return <div key={m.id} className="routine">
        {m.ready ? <input type="radio" name="model" aria-label={`Use ${m.name}`} checked={v.model === m.id} onChange={() => save({ model: m.id })} /> : <span style={{ width: 13 }} />}
        <div><b>{m.name}</b><small>{m.about} {m.mb} MB.</small></div>
        {busy ? <><span className="soft" role="status">{v.download!.percent}%</span><button className="btn small" onClick={() => ui.run(() => api.cancelVoice())}>Cancel</button></>
          : m.ready ? <button className="icon" aria-label={`Delete ${m.name}`} title="Delete from this computer" onClick={() => ui.run(() => api.deleteVoice(m.id))}><Trash2 size={15} /></button>
            : <button className="btn small" disabled={!!v.download} onClick={() => ui.run(async () => { await api.setVoice({ model: m.id }); await api.downloadVoice(m.id) })}><Download size={14} />Download</button>}</div> })}</div>
      {v.error && <p className="late" role="alert">{v.error}</p>}
    </section>
    <section><h2>Languages</h2><p>Choose the one or two that you speak. With one language it answers faster. Bangla is understood, but it makes more spelling mistakes than English, so check names.</p>
      <div className="inline"><label>First<select value={first} onChange={(e) => save({ languages: [e.target.value, second].filter((x, i, l): x is string => !!x && l.indexOf(x) === i) })}>{LANGUAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label>Second<select value={second ?? ''} onChange={(e) => save({ languages: e.target.value ? [first!, e.target.value] : [first!] })}><option value="">None</option>{LANGUAGES.filter(([k]) => k !== first).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label></div>
    </section>
    <Hearing v={v} save={save} />
    <Controls />
    <Speaking v={v} save={save} />
    <Nature />
    <section><h2>Talking</h2><p>The shortcut opens the small talk window from any app. Press it, speak and pause, or hold it while you speak.</p>
      <div className="inline"><label>Shortcut<select value={v.shortcut} onChange={(e) => save({ shortcut: e.target.value })}>{SHORTCUTS.map(([k, m, o]) => <option key={k} value={k}>{mac ? m : o}</option>)}</select></label><button className="btn" onClick={() => ui.run(() => api.openTalk())}>Try it</button></div>
      <label className="tick" style={{ marginTop: 14 }}><input type="checkbox" className="box" checked={v.follow} onChange={(e) => save({ follow: e.target.checked })} />Keep listening after an answer, like a conversation</label>
      <label className="tick" style={{ marginTop: 9 }}><input type="checkbox" className="box" checked={v.ready} onChange={(e) => save({ ready: e.target.checked })} />Always ready: answers sooner, but uses about 5 GB of memory while Asistoo is open</label>
      {!v.shortcutOk && <p className="late" style={{ marginTop: 8 }}>Another app already uses this shortcut. Choose a different one.</p>}
    </section>
  </div>
}

/** How Asistoo sounds when it answers. */
function Speaking({ v, save }: { v: VoiceSetup; save: (p: Partial<VoicePrefs>) => Promise<unknown> }) {
  const ui = useUi(), n = v.natural, [talking, setTalking] = useState(false)
  useEffect(() => stopSpeaking, [])
  const listen = async () => { if (talking) { stopSpeaking(); return setTalking(false) } setTalking(true); await speak("Good morning. You have two meetings today, and I've added a task to call Rahim tomorrow at 4 PM."); setTalking(false) }
  return <section><h2>Asistoo's voice</h2><p>Reads answers aloud in the talk window. The natural voice sounds like a person, works without internet and speaks English. Other languages, such as Bangla, use the voice of your computer.</p>
    <label className="tick"><input type="checkbox" className="box" checked={v.speak} onChange={(e) => save({ speak: e.target.checked })} />Read answers aloud</label>
    {!n.ready && <div className="rows"><div className="routine"><div><b>Natural voice</b><small>Kokoro, downloaded once from huggingface.co. Uses about 750 MB of memory while in use. {n.mb} MB.</small></div>
      {n.percent !== null ? <><span className="soft" role="status">{n.percent}%</span><button className="btn small" onClick={() => ui.run(() => api.cancelNatural())}>Cancel</button></> : <button className="btn small" onClick={() => ui.run(() => api.downloadNatural())}><Download size={14} />Download</button>}</div></div>}
    {n.error && <p className="late" role="alert">{n.error}</p>}
    <div className="inline" style={{ marginTop: 14 }}>{n.ready && <><label>Voice<select value={v.voice} onChange={(e) => save({ voice: e.target.value })}>{VOICES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}<option value="system">Voice of this computer</option></select></label>
      {v.voice !== 'system' && <label>Speed<select value={v.speed} onChange={(e) => save({ speed: Number(e.target.value) })}>{SPEEDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}</>}
      <button className="btn" onClick={() => void listen()}>{talking ? 'Stop' : 'Listen'}</button>{n.ready && <button className="icon" aria-label="Delete the natural voice" title="Delete from this computer" onClick={() => ui.run(() => api.deleteNatural())}><Trash2 size={15} /></button>}</div>
  </section>
}

/** Its character, and what it may look up on the internet. */
export function Nature() {
  const ui = useUi(), c = useLive(() => api.companion(), []), [name, setName] = useState<string | null>(null)
  if (!c) return null
  const save = (p: Parameters<typeof api.saveCompanion>[0]) => ui.run(() => api.saveCompanion(p))
  return <section><h2>Character and help</h2><p>How Asistoo talks with you. You can also say it, for example "be more formal" or "call me Boss".</p>
    <div className="inline" style={{ alignItems: 'start' }}><label>Style<select value={c.style} onChange={(e) => save({ style: e.target.value })}>{STYLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label>Humour<select value={c.humour} onChange={(e) => save({ humour: e.target.value })}>{HUMOUR.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label>What it calls you<input value={name ?? c.name} maxLength={30} placeholder="Nothing" onChange={(e) => setName(e.target.value)} onBlur={() => { if (name !== null && name.trim() !== c.name) void save({ name }); setName(null) }} /></label>
      <label>Says something by itself<select value={c.hints} onChange={(e) => save({ hints: e.target.value })}>{LIVELY.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label>Suggest a break<select value={c.breakAfter} onChange={(e) => save({ breakAfter: Number(e.target.value) })}>{[...new Set([0, 60, 90, 120, 180, c.breakAfter])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n ? `After ${n} minutes without a pause` : 'Never'}</option>)}</select></label></div>
    <p className="soft" style={{ marginTop: 10 }}>It never speaks up at night, in a meeting, during a film or call, or in your focus time. Say “focus time for an hour” when you want quiet.</p>
    <label className="tick" style={{ marginTop: 12, alignItems: 'start' }}><input type="checkbox" className="box" checked={c.web} onChange={(e) => save({ web: e.target.checked })} />Find answers on the web. The words it searches for go to DuckDuckGo or Wikipedia, and the pages it reads see your internet address.</label>
    <label className="tick" style={{ marginTop: 12, alignItems: 'start' }}><input type="checkbox" className="box" checked={c.online} onChange={(e) => save({ online: e.target.checked })} />Look up the weather and exchange rates. Only the rough place of a city and the currency are sent.</label>
    {c.watches.length > 0 && <><h3 style={{ marginTop: 20 }}>Pages it looks at once a day</h3><div className="rows">{c.watches.map((w) => <div className="routine" key={w.id}><div><b>{w.title}</b><small>{w.url}</small></div><button className="btn small" onClick={() => ui.run(() => api.unwatchPage(w.id))}>Stop</button></div>)}</div></>}
  </section>
}
