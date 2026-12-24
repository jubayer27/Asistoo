import { CORNERS, LOOKS } from '@shared/assistant'
import { Check, Download, LoaderCircle, Mic, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { VoicePrefs, VoiceSetup } from '@shared/assistant'
import { PATIENCE, WAKE_NAMES } from '@shared/wake'
import { api, useUi } from '../lib'
import { listen, type Ending, type Listening as One } from '../mic'
import { Modal } from './form'

type Props = { v: VoiceSetup; save: (p: Partial<VoicePrefs>) => Promise<unknown> }
const WHY: Record<Ending, string> = { finished: 'The sentence sounded complete, so it stopped.', pause: 'There was a longer pause, so it stopped.', nothing: 'Nothing was said.', long: 'It stopped after almost two minutes.', button: 'You pressed Done.' }
const STATE: Record<VoiceSetup['listening'], string> = { on: 'Listening for its name', off: 'Off', paused: 'Paused', battery: 'Waiting until the Mac is plugged in', blocked: 'The microphone is not allowed yet', missing: 'The models below are needed first' }

/** How well it hears, the name it listens to, and whose voice it knows. */
export function Hearing({ v, save }: Props) {
  const ui = useUi(), e = v.ear, speech = v.models.some((m) => m.ready), [own, setOwn] = useState(''), [teach, setTeach] = useState(false), [problem, setProblem] = useState('')
  const name = async (n: string) => { try { await api.setVoice({ wakeName: n }); setOwn(''); setProblem('') } catch (x) { setProblem((x as Error).message) } }
  return <>
    <section><h2>Hearing you</h2><p>Small models that tell speech from noise, hear the name and recognise your voice. They work on this computer only. Without them Asistoo goes by loudness, and can miss a soft voice.</p>
      {!e.ready && <div className="rows"><div className="routine"><div><b>Listening models</b><small>Downloaded once from huggingface.co. {e.mb} MB.</small></div>
        {e.percent !== null ? <><span className="soft" role="status">{e.percent}%</span><button className="btn small" onClick={() => ui.run(() => api.cancelEar())}>Cancel</button></> : <button className="btn small" onClick={() => ui.run(() => api.downloadEar())}><Download size={14} />Download</button>}</div></div>}
      {e.error && <p className="late" role="alert">{e.error}</p>}
      <div className="inline"><label>Wait when I pause<select value={v.patience} onChange={(x) => save({ patience: Number(x.target.value) })}>{PATIENCE.map(([n, l]) => <option key={n} value={n}>{l}</option>)}</select></label>
        <label>Talk window<select value={v.look} onChange={(x) => save({ look: x.target.value as typeof v.look })}>{LOOKS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label>Its place<select value={v.corner} onChange={(x) => save({ corner: x.target.value as typeof v.corner })}>{CORNERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {speech && <Test />}{e.ready && <button className="icon" aria-label="Delete the listening models" title="Delete from this computer" onClick={() => ui.run(() => api.deleteEar())}><Trash2 size={15} /></button>}</div>
    </section>
    <section><h2>Calling it by name</h2><p>Say "{v.wakeName}, open my calendar" or "Hey {v.wakeName}" from any app. No button is needed. It listens all the time while this is on, but nothing is recorded or sent: only the last few seconds are in memory. The Mac shows its orange microphone dot, and Asistoo an icon in the menu bar. It does not listen while the Mac is asleep or locked.</p>
      <label className="tick"><input type="checkbox" className="box" checked={v.wake} disabled={!e.ready || !speech} onChange={(x) => { const wake = x.target.checked; void ui.run(async () => { if (wake && v.mic !== 'ok') await api.allowMic(); await api.setVoice({ wake, pausedUntil: '' }) }) }} />Listen for "{v.wakeName}"</label>
      <p className={v.wake && ['blocked', 'missing'].includes(v.listening) ? 'late' : 'soft'} role="status">{!v.wake && (!e.ready || !speech) ? 'Download the listening models and a speech model first.' : STATE[v.listening]}{v.listening === 'paused' && <> <button className="link" onClick={() => save({ pausedUntil: '' })}>Listen again</button></>}</p>
      <div className="inline"><label>Name<select value={WAKE_NAMES.includes(v.wakeName) ? v.wakeName : 'own'} onChange={(x) => { if (x.target.value !== 'own') void name(x.target.value) }}>{WAKE_NAMES.map((n) => <option key={n}>{n}</option>)}<option value="own">{WAKE_NAMES.includes(v.wakeName) ? 'My own' : v.wakeName}</option></select></label>
        <form className="inline" onSubmit={(x) => { x.preventDefault(); void name(own) }}><label>Or your own name for it<input value={own} maxLength={24} placeholder="For example Nova" onChange={(x) => setOwn(x.target.value)} /></label><button className="btn" disabled={!own.trim()}>Use it</button></form></div>
      {problem && <p className="late" role="alert">{problem}</p>}
      <label className="tick" style={{ marginTop: 14 }}><input type="checkbox" className="box" checked={v.pluggedOnly} onChange={(x) => save({ pluggedOnly: x.target.checked })} />Only while the Mac is plugged in</label>
      <label className="tick" style={{ marginTop: 9 }}><input type="checkbox" className="box" checked={v.quietInVideo} onChange={(x) => save({ quietInVideo: x.target.checked })} />Do not speak while a video or call is on, only show the answer</label>
    </section>
    <section><h2>Your voice</h2><p>{v.knowsMe ? 'Asistoo knows your voice. A voice that is not yours cannot wake it.' : 'Read five sentences, so that other people and videos do not wake it.'} This is for convenience and is not a lock, because a recording can sound like you.</p>
      <div className="inline"><button className="btn" disabled={!e.ready || !speech} onClick={() => setTeach(true)}>{v.knowsMe ? 'Teach it again' : 'Teach it my voice'}</button>{v.knowsMe && <button className="btn" onClick={() => ui.run(() => api.forgetVoice())}>Forget my voice</button>}</div>
      {v.knowsMe && <label className="tick" style={{ marginTop: 14 }}><input type="checkbox" className="box" checked={v.mine} onChange={(x) => save({ mine: x.target.checked })} />Only react to my voice when it is called by name</label>}
    </section>
    {teach && <Teach v={v} close={() => setTeach(false)} />}
  </>
}

const mic = (x: unknown) => /Permission|NotAllowed/i.test(`${(x as Error).name} ${(x as Error).message}`) ? 'The microphone is not allowed yet' : (x as Error).message
function Level({ v }: { v: number }) { return <meter aria-label="Loudness" min={0} max={1} value={v} style={{ width: 160 }} /> }
/** One sentence, with everything Asistoo made of it. */
function Test() {
  const [on, setOn] = useState(false), [level, setLevel] = useState(0), [out, setOut] = useState<{ text: string; why: string } | null>(null), rec = useRef<One | null>(null)
  useEffect(() => () => rec.current?.cancel(), [])
  const go = async () => {
    setOn(true); setOut(null)
    try {
      if (!(await api.readyToListen())) throw new Error('The microphone is not allowed yet')
      const v = await api.voiceSetup(), r = rec.current = await listen({ as: 'try', pause: v.patience, level: setLevel, writing: () => {} }), text = await r.done
      const me = text && v.knowsMe ? await api.isMe(r.sound()) : null
      setOut({ text: text ? `I heard: ${text}` : text === '' ? 'I heard a voice, but no words.' : 'I heard nothing.', why: `${WHY[r.why]}${me === null ? '' : me ? ' It sounded like you.' : ' It did not sound like you.'}` })
    } catch (x) { setOut({ text: mic(x), why: '' }) }
    rec.current = null; setOn(false)
  }
  return <><button className="btn" onClick={() => (on ? rec.current?.stop() : void go())}>{on ? 'Done' : 'Test my microphone'}</button>{on && <Level v={level} />}{out && <div role="status"><b>{out.text}</b><br /><small>{out.why}</small></div>}</>
}

function Teach({ v, close }: { v: VoiceSetup; close(): void }) {
  const ui = useUi(), n = v.wakeName, lines = [`Hey ${n}, what should I do now?`, `Hey ${n}, remind me to call Nadia tomorrow at four.`, `Hey ${n}, plan my day.`, 'Most of my work is answering students and preparing their documents.', v.languages.includes('bn') ? 'আগামীকাল সকালে আমাকে ফোন করার কথা মনে করিয়ে দিও।' : 'Show me everything that is late or urgent today.']
  const [at, setAt] = useState(0), [state, setState] = useState<'idle' | 'on' | 'busy'>('idle'), [level, setLevel] = useState(0), [note, setNote] = useState(''), [heard, setHeard] = useState(0), rec = useRef<One | null>(null)
  useEffect(() => () => rec.current?.cancel(), [])
  const go = async () => {
    setState('on'); setNote('')
    try {
      if (!(await api.readyToListen())) throw new Error('The microphone is not allowed yet')
      let named = false
      const r = rec.current = await listen({ as: 'try', pause: 1.6, level: setLevel, writing: () => setState('busy'), named: at < 3 ? () => { named = true } : undefined }), text = await r.done
      if (text === null) { setNote('I heard nothing. Press the button and read the sentence aloud.'); return setState('idle') }
      await api.teachVoice(r.sound(), at === 0)
      const total = (at === 0 ? 0 : heard) + +named
      setHeard(total); setNote(`I heard: ${text || 'a voice, but no words'}${at < 3 ? (named ? '. The name was clear.' : '. I missed the name.') : ''}`)
      if (at === 4) await api.saveVoice()
      setAt(at + 1)
    } catch (x) { setNote(mic(x)) }
    rec.current = null; setState('idle')
  }
  return <Modal title="Teach it your voice" close={close}>
    {at < 5 ? <><p className="soft">Sentence {at + 1} of 5. Sit as you normally do, press the button and read this aloud:</p><p style={{ fontSize: 19, margin: '12px 0' }}>{lines[at]}</p>
      <div className="inline"><button className="btn primary" disabled={state === 'busy'} onClick={() => (state === 'on' ? rec.current?.stop() : void go())}>{state === 'busy' ? <LoaderCircle size={15} className="spin" /> : <Mic size={15} />}{state === 'on' ? 'Done' : 'Read it'}</button>{state === 'on' && <Level v={level} />}</div></>
      : <><p className="good"><Check size={16} />Asistoo knows your voice now.</p><p>It heard its name {heard} out of 3 times.{heard < 2 ? ` "Hey ${n}" is hard to hear the way you say it. Choose another name, such as Buddy, and teach it again.` : ''}</p>
        <div className="inline">{!v.wake && heard >= 2 && <button className="btn primary" onClick={() => { void ui.run(() => api.setVoice({ wake: true, pausedUntil: '' })); close() }}>Start listening for "Hey {n}"</button>}<button className="btn" onClick={close}>Close</button></div></>}
    {note && <p role="status" style={{ marginTop: 12 }}>{note}</p>}
  </Modal>
}
