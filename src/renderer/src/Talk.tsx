import { LoaderCircle, Mic, Square, VolumeX, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Answer } from './components/Answer'
import { api, mac, useLive } from './lib'
import { reader, spokenIn, WAIT } from '@shared/speaking'
import { enough } from '@shared/wake'
import { chime, listen as hearOne, startEar, startSpeaking, stopSpeaking, type Ear, type Listening } from './mic'

type State = 'idle' | 'opening' | 'listening' | 'hearing' | 'thinking'
/** The small window for talking. It works above any other app. */
export function Talk() {
  const [state, setState] = useState<State>('idle'), [text, setText] = useState(''), [reply, setReply] = useState(''), [problem, setProblem] = useState(''), [soFar, setSoFar] = useState(''), [talking, setTalking] = useState(false), [levels, setLevels] = useState<number[]>(Array(24).fill(0))
  const setup = useLive(() => api.voiceSetup(), []), home = useLive(() => api.assistant(), [])
  const rec = useRef<Listening | null>(null), started = useRef(0), now = useRef<State>('idle'), turn = useRef(0), waits = useRef(0), partial = useRef<(t: string) => void>(() => {}), again = useRef<() => void>(() => {}), ear = useRef<Ear | null>(null), byName = useRef(false), ending = useRef<() => void>(() => {}), open = useRef(false)
  const set = (s: State) => { now.current = s; setState(s) }
  const fail = (e: unknown) => { const m = (e as Error).message; setProblem(/Permission|NotAllowed/i.test(`${(e as Error).name} ${m}`) ? blocked : /NotFound/i.test((e as Error).name) ? 'No microphone was found.' : m); set('idle') }

  const ask = useCallback(async (t: string, spoken = false) => {
    if (!t.trim()) return
    const mine = ++turn.current
    stopSpeaking(); setTalking(false); set('thinking'); setText(t); setReply(''); setSoFar(''); setProblem('')
    try {
      const prefs = await api.voiceSetup(), voice = prefs.speak && !(await api.quietNow()) ? startSpeaking() : null
      if (mine !== turn.current) return
      // Sentences are read while the rest is still being written.
      const reading = reader()
      partial.current = (now) => {
        if (mine !== turn.current) return
        setSoFar(now)
        for (const x of reading.more(now)) { voice?.say(x); setTalking(!!voice) }
      }
      const wait = voice && spokenIn(t) === 'en' && window.setTimeout(() => { if (mine === turn.current && !reading.started) { voice.say(WAIT[waits.current++ % WAIT.length]!); setTalking(true) } }, 400)
      const m = await api.askAssistant(t).finally(() => { clearTimeout(wait || undefined); partial.current = () => {} })
      if (mine !== turn.current) return
      setReply(m.id); setSoFar(''); set('idle')
      if (voice) {
        setTalking(true); reading.end(m.text).forEach(voice.say); voice.end(); await voice.done
        if (mine !== turn.current) return
        setTalking(false)
      }
      // Like a conversation: after an answer to something spoken, the next request can simply be said.
      if (spoken && prefs.follow) again.current()
    } catch (e) { if (mine === turn.current) { stopSpeaking(); setTalking(false); setSoFar(''); fail(e) } }
  }, [])
  /** more: after an answer, which stays on the screen until something is said. */
  const listen = useCallback(async (more = false, woken?: Int16Array[]) => {
    const mine = ++turn.current
    stopSpeaking(); setTalking(false); setProblem('')
    if (!more) { setReply(''); setText('') }
    const s = await api.voiceSetup()
    if (!s.models.some((m) => m.ready)) return set('idle')
    if (!more) byName.current = !!woken
    set('opening'); started.current = performance.now()
    ear.current?.hold(true)
    const free = () => { if (mine === turn.current) ear.current?.hold(false) }
    try {
      if (!(await api.readyToListen())) { setProblem(blocked); free(); return set('idle') }
      const r = await hearOne({ on: ear.current?.mic, woken, check: byName.current, pause: s.patience, began: () => { if (mine === turn.current) set('listening') }, level: (v) => setLevels((l) => [...l.slice(1), v]), writing: () => { if (mine === turn.current) set('hearing') }, patience: more || woken ? 6000 : 9000 })
      if (mine !== turn.current) return r.cancel()
      rec.current = r
      const heard = await r.done
      rec.current = null
      if (mine !== turn.current) return
      free()
      if (r.other) { setProblem('That did not sound like you, so I did nothing. You can turn this off in Assistant, Voice.'); return set('idle') }
      if (heard && enough(heard) && !open.current) return ending.current()
      if (!heard) { if (woken) return ending.current(); if (!more) setProblem(heard === null ? 'I did not hear anything. Press the microphone and try again.' : 'I did not catch that. Please say it again.'); return set('idle') }
      await ask(heard, true)
    } catch (e) { rec.current = null; free(); if (mine === turn.current) fail(e) }
  }, [ask])
  again.current = () => void listen(true)
  const toggle = useCallback(() => { if (now.current === 'listening') rec.current?.stop(); else if (now.current === 'idle') void listen() }, [listen])
  const close = useCallback(() => {
    turn.current++
    rec.current?.cancel(); rec.current = null; ear.current?.hold(false); stopSpeaking(); setTalking(false)
    if (now.current === 'thinking') void api.stopAssistant()
    set('idle'); setReply(''); setSoFar(''); setText(''); setProblem('')
    void api.closeTalk()
  }, [])

  ending.current = close
  // Waits for the name, also while this window is hidden and while an answer is read aloud.
  const on = setup?.listening === 'on'
  useEffect(() => {
    if (!on) return
    const e = ear.current = startEar({
      fail: (x) => console.warn(`Listening: ${(x as Error).message}`),
      woke: (recent) => { if (now.current === 'idle') void api.woke(sound(recent)).then((r) => { if (!r.ok || now.current !== 'idle') return; if (r.chime) void chime(); void listen(false, e.mic?.recent() ?? recent) }).catch(() => {}) }
    })
    return () => { ear.current = null; e.close() }
  }, [on, listen])

  useEffect(() => {
    const off = api.onTalk(toggle), offAnswer = api.onAnswer((t) => partial.current(t))
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    // Holding the shortcut works like a walkie-talkie: letting go ends the recording.
    const up = (e: KeyboardEvent) => { if (['Meta', 'Control', 'Alt', 'Shift', ' '].includes(e.key) && now.current === 'listening' && performance.now() - started.current > 900) rec.current?.stop() }
    window.addEventListener('keydown', key); window.addEventListener('keyup', up)
    return () => { off(); offAnswer(); window.removeEventListener('keydown', key); window.removeEventListener('keyup', up) }
  }, [toggle, close])
  const message = home?.messages.find((m) => m.id === reply), waiting = message?.acts.some((a) => a.state === 'waiting')
  open.current = !!waiting
  // Goes away by itself once the answer has been there for a while and nothing is left to decide.
  useEffect(() => {
    if (!message || waiting || talking || state !== 'idle') return
    let t = setTimeout(close, 20_000)
    const again = () => { clearTimeout(t); t = setTimeout(close, 20_000) }
    window.addEventListener('mousemove', again); window.addEventListener('keydown', again)
    return () => { clearTimeout(t); window.removeEventListener('mousemove', again); window.removeEventListener('keydown', again) }
  }, [message, waiting, talking, state, close])

  const ready = setup?.models.some((m) => m.ready)
  return (
    <div className="talk">
      <header>{state === 'opening' ? 'Getting ready' : state === 'listening' ? 'Listening' : state === 'hearing' ? 'Writing it down' : state === 'thinking' ? home?.doing || 'Working on it' : 'Asistoo'}{(state === 'opening' || state === 'hearing' || state === 'thinking') && <LoaderCircle size={15} className="spin" />}{talking && <button className="icon" aria-label="Stop reading aloud" title="Stop reading aloud" onClick={() => { stopSpeaking(); setTalking(false) }}><VolumeX size={16} /></button>}<button className="icon" aria-label="Close" onClick={close}><X size={16} /></button></header>
      <div className="body" aria-live="polite">
        {state === 'listening' && <div className="level" aria-hidden>{levels.map((v, i) => <i key={i} style={{ height: `${Math.max(8, v * 100)}%` }} />)}</div>}
        {state === 'listening' && !message && <p className="soft">Say what you need, then pause. For example: remind me to call Rahim tomorrow at 4.</p>}
        {problem && <p>{problem}</p>}
        {soFar && !message && <p>{soFar}</p>}
        {message && <Answer message={message} run={(f) => void f().catch(fail)} />}
        {setup && !ready && state === 'idle' && !message && <p>To use your voice, download a speech model first: Assistant, then Voice. You can already type here.</p>}
      </div>
      {state !== 'listening' && <form onSubmit={(e) => { e.preventDefault(); void ask(text) }}><footer>
        <input aria-label="Your request" placeholder="Or type it here" value={text} disabled={state !== 'idle'} onChange={(e) => setText(e.target.value)} />
        {state === 'thinking' ? <button type="button" className="btn" onClick={() => void api.stopAssistant()}>Stop</button> : <button type="button" className="btn primary" aria-label="Speak" disabled={state !== 'idle' || !ready} onClick={toggle}><Mic size={16} /></button>}
      </footer></form>}
      {state === 'listening' && <footer><span className="soft" style={{ flex: 1 }}>Esc to cancel</span><button className="btn primary" onClick={toggle}><Square size={13} />Done</button></footer>}
    </div>
  )
}
const sound = (l: Int16Array[]) => { const out = new Int16Array(l.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of l) { out.set(p, at); at += p.length } return out.buffer }
const blocked = mac ? 'The microphone is turned off for Asistoo. Turn it on in System Settings, Privacy & Security, Microphone, then open Asistoo again.' : 'The microphone is turned off for Asistoo. Allow it in the privacy settings of your computer.'
