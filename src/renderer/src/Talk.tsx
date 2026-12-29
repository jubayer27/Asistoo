import { Check, Keyboard, LoaderCircle, Mic, Square, VolumeX, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Answer } from './components/Answer'
import { api, mac, useLive } from './lib'
import { HERE, reader, spokenIn, waitFor } from '@shared/speaking'
import { enough, ownEcho } from '@shared/wake'
import type { Mode } from '@shared/hands'
import { BRIEF_END } from '@shared/companion'
import { callSound, recordMeeting } from './recording'
import { chime, lastSaid, listen as hearOne, ring, sayHere, spokenNow, startEar, startSpeaking, stopSpeaking, type Ear, type Listening } from './mic'

/** Without a word for this long, voice control ends by itself. */
const SILENT = { stay: 4 * 60_000, dictate: 3 * 60_000 }
type State = 'idle' | 'opening' | 'listening' | 'hearing' | 'thinking'
/** The small window for talking. It works above any other app. */
export function Talk() {
  const [state, setState] = useState<State>('idle'), [text, setText] = useState(''), [reply, setReply] = useState(''), [problem, setProblem] = useState(''), [soFar, setSoFar] = useState(''), [talking, setTalking] = useState(false), [words, setWords] = useState(''), [typing, setTyping] = useState(false), [levels, setLevels] = useState<number[]>(Array(24).fill(0))
  const setup = useLive(() => api.voiceSetup(), []), home = useLive(() => api.assistant(), [])
  const rec = useRef<Listening | null>(null), started = useRef(0), now = useRef<State>('idle'), turn = useRef(0), waits = useRef(0), partial = useRef<(t: string) => void>(() => {}), again = useRef<() => void>(() => {}), ear = useRef<Ear | null>(null), byName = useRef(false), ending = useRef<() => void>(() => {}), open = useRef(false), loud = useRef(false), follows = useRef(0), ringing = useRef<(() => void) | null>(null), hushed = useRef<() => void>(() => {}), [rings, setRings] = useState('')
  // Voice control: every sentence is carried out, or typed, until the user ends it.
  const mode = useRef<Mode>(''), [shownMode, setShownMode] = useState<Mode>(''), [note, setNote] = useState(''), from = useRef<number | undefined>(undefined), lastHeard = useRef(0), lent = useRef(false), brief = useRef(false)
  const setMode = (m: Mode) => {
    if (m === mode.current) return
    if (m && !mode.current) { lastHeard.current = performance.now(); if (!ear.current) { ear.current = startEar(minds.current); lent.current = true } }
    if (!m) { from.current = undefined; setNote(''); if (lent.current) { ear.current?.close(); ear.current = null; lent.current = false } }
    mode.current = m; setShownMode(m)
  }
  /** It is heard right now, so it can be stopped by voice, with Escape, with a click and from the menu bar. */
  const aloud = useCallback((on: boolean) => { if (loud.current !== on) void api.speaking(on || !!ringing.current); loud.current = on; setTalking(on) }, [])
  const set = (s: State) => { now.current = s; setState(s) }
  const fail = (e: unknown) => { const m = (e as Error).message; setProblem(/Permission|NotAllowed/i.test(`${(e as Error).name} ${m}`) ? blocked : /NotFound/i.test((e as Error).name) ? 'No microphone was found.' : m); set('idle') }

  const ask = useCallback(async (t: string, spoken = false) => {
    if (!t.trim()) return
    const mine = ++turn.current
    let here: Ear | null = null
    stopSpeaking(); aloud(false); set('thinking'); setText(t); setReply(''); setSoFar(''); setProblem(''); brief.current = false
    try {
      if (spoken && mode.current) {
        const r = await api.hands(t)
        if (mine !== turn.current) return
        if (r.handled) {
          setMode(r.mode); setNote(r.note); set('idle')
          if (r.mode) again.current(); else { setProblem(r.note); setTimeout(() => { if (mine === turn.current && now.current === 'idle') ending.current() }, 1800) }
          return
        }
        from.current = undefined
      }
      const prefs = await api.voiceSetup(), voice = prefs.speak && !(await api.quietNow()) ? startSpeaking() : null
      if (mine !== turn.current) return
      // Sentences are read while the rest is still being written.
      const reading = reader(3)
      // Without the wake word the microphone is only open during a spoken conversation, so that "stop" is heard.
      if (voice && spoken && !ear.current) here = startEar(minds.current)
      partial.current = (now) => {
        if (mine !== turn.current) return
        setSoFar(now)
        for (const x of reading.more(now)) { voice?.say(x); aloud(!!voice) }
      }
      const wait = voice && spokenIn(t) === 'en' && window.setTimeout(() => { if (mine === turn.current && !reading.started) { voice.say(waitFor(t, waits.current++)); aloud(true) } }, 900)
      const m = await api.askAssistant(t, lastSaid()).finally(() => { clearTimeout(wait || undefined); partial.current = () => {} })
      if (mine !== turn.current) return
      setReply(m.id); setSoFar(''); set('idle'); setMode(m.mode ?? ''); setNote(''); brief.current = !!m.quiet
      if (m.quiet) voice?.end()
      else if (voice) {
        // A briefing is read to the end. It can be skipped through.
        aloud(true); if (m.lead && !reading.started && spokenIn(m.text) === 'en') voice.say(m.lead); reading.end(m.text, m.full || m.text.endsWith(BRIEF_END) ? 60 : 3).forEach(voice.say); voice.end(); await voice.done
        if (mine !== turn.current) return
        aloud(false)
      }
      here?.close(); here = null
      // Like a conversation: after an answer to something spoken, the next request can simply be said.
      // A voice that is not known, or a film, could start something by itself. Then only an open question is listened to.
      if (m.more) follows.current = 0
      const question = m.more || m.acts.some((a) => a.state === 'waiting') || /\?\s*$/.test(m.text)
      if (mode.current) { if (mine === turn.current) again.current(); return }
      if (spoken && prefs.follow && follows.current < 8 && (question || (prefs.knowsMe && prefs.mine)) && !(await api.quietNow()) && mine === turn.current) { follows.current++; again.current() }
    } catch (e) { if (mine === turn.current) { stopSpeaking(); aloud(false); setSoFar(''); fail(e); if (mode.current && spoken) setTimeout(() => { if (mine === turn.current) again.current() }, 1500) } } finally { (here as Ear | null)?.close() }
  }, [aloud])
  /** more: after an answer, which stays on the screen until something is said. */
  const listen = useCallback(async (more = false, woken?: Int16Array[], bare?: { chime: boolean }) => {
    const mine = ++turn.current
    stopSpeaking(); aloud(false); quiet(); setProblem('')
    if (!more) { setReply(''); setText(''); follows.current = 0 }
    setTyping(false)
    const s = await api.voiceSetup()
    if (!s.models.some((m) => m.ready)) return set('idle')
    if (!more) byName.current = !!woken
    setWords(''); set('opening'); started.current = performance.now()
    ear.current?.hold(true)
    const free = () => { if (mine === turn.current) ear.current?.hold(false) }
    try {
      if (mode.current && more) { /* it is already listening */ } else if (!(await api.readyToListen())) { setProblem(blocked); free(); return set('idle') }
      const r = await hearOne({ on: ear.current?.mic, woken, bare: !!bare, alone: () => { if (bare?.chime) void sayHere(HERE[waits.current++ % HERE.length]!) }, check: byName.current || more, sure: more && !open.current, short: !!mode.current, from: mode.current ? from.current : undefined, pause: s.patience, began: () => { if (mine === turn.current) set('listening') }, words: (t) => { if (mine === turn.current) setWords(t) }, level: (v) => setLevels((l) => [...l.slice(1), v]), writing: () => { if (mine === turn.current) set('hearing') }, patience: more || woken ? 6000 : 9000 })
      if (mine !== turn.current) return r.cancel()
      rec.current = r
      const heard = await r.done
      rec.current = null
      if (mine !== turn.current) return
      if (mode.current) {
        // Nothing said between two sentences is lost while the first one is written down.
        from.current = r.mark
        if (heard && !r.other) lastHeard.current = performance.now()
        const over = performance.now() - lastHeard.current > SILENT[mode.current] || (heard && !r.other && mode.current === 'stay' && enough(heard) && !open.current)
        if (over) return ending.current()
        if (!heard || r.other) return void again.current()
        return void await ask(heard, true)
      }
      free()
      // Somebody else in the room, or the television: not worth a word.
      if (r.other && more) return set('idle')
      if (r.other) { setProblem('That did not sound like you, so I did nothing. You can turn this off in Assistant, Voice.'); return set('idle') }
      if (heard && enough(heard) && !open.current) return ending.current()
      if (!heard) { if (woken) return ending.current(); if (!more) setProblem(heard === null ? 'I did not hear anything. Press the microphone and try again.' : 'I did not catch that. Please say it again.'); return set('idle') }
      await ask(heard, true)
    } catch (e) { rec.current = null; free(); if (mine === turn.current) fail(e) }
  }, [ask, aloud])
  again.current = () => void listen(true)
  const quiet = useCallback(() => { if (ringing.current) { ringing.current(); ringing.current = null; setRings(''); void api.speaking(loud.current) } }, [])
  /** Silent at once. What was being worked on ends too. */
  const hush = useCallback(() => {
    const was = now.current, rang = !!ringing.current
    quiet()
    if (rang && !loud.current && was === 'idle') return
    turn.current++; partial.current = () => {}
    rec.current?.cancel(); rec.current = null; ear.current?.hold(false)
    stopSpeaking(); aloud(false); follows.current = 99
    if (was === 'thinking') { void api.stopAssistant(); setSoFar(''); setProblem('Stopped.') }
    if (was !== 'idle') set('idle')
    // Only the answer was stopped. Voice control goes on.
    if (mode.current) { from.current = undefined; const mine = turn.current; setTimeout(() => { if (mine === turn.current && mode.current) again.current() }, 400) }
  }, [aloud, quiet])
  hushed.current = hush
  const toggle = useCallback(() => { if (loud.current || ringing.current) return hush(); if (mode.current) return ending.current(); if (now.current === 'listening') rec.current?.stop(); else if (now.current === 'idle') void listen() }, [listen, hush])
  const close = useCallback(() => {
    turn.current++
    rec.current?.cancel(); rec.current = null; ear.current?.hold(false); stopSpeaking(); aloud(false); quiet(); setMode('')
    if (now.current === 'thinking') void api.stopAssistant()
    set('idle'); setReply(''); setSoFar(''); setText(''); setWords(''); setProblem(''); setTyping(false)
    void api.closeTalk()
  }, [aloud, quiet])

  ending.current = close
  const minds = useRef<Parameters<typeof startEar>[0]>(null!)
  minds.current ??= {
    fail: (x) => console.warn(`Listening: ${(x as Error).message}`),
    woke: (recent, bare) => {
      if (now.current !== 'idle' && now.current !== 'thinking') return
      void api.woke(sound(recent), bare).then(async (r) => {
        if (!r.ok || (now.current !== 'idle' && now.current !== 'thinking')) return
        if (now.current === 'thinking') { hushed.current(); setProblem('') }
        if (r.chime && !bare) void chime()
        void start.current(false, ear.current?.mic?.recent() ?? recent, bare ? { chime: r.chime } : undefined)
      }).catch(() => {})
    },
    busy: () => loud.current || !!ringing.current || now.current === 'thinking',
    stop: (word) => { if (!(loud.current && ownEcho(word, spokenNow()))) hushed.current() },
    // Talking over an answer works like the name, but only for a voice that is known.
    over: (recent) => { if (!loud.current) return; const mine = turn.current; void api.voiceSetup().then(async (s) => { if (!s.knowsMe || !s.mine || !(await api.isMe(sound(recent), true)) || mine !== turn.current || !loud.current) return; void start.current(true, recent) }).catch(() => {}) }
  }
  const start = useRef(listen)
  start.current = listen
  // Waits for the name, also while this window is hidden and while an answer is read aloud.
  const on = setup?.listening === 'on'
  useEffect(() => {
    if (!on) return
    if (lent.current) { ear.current?.close(); lent.current = false }
    const e = ear.current = startEar(minds.current)
    return () => { ear.current = null; e.close() }
  }, [on])

  useEffect(() => {
    const off = api.onTalk(toggle), offAnswer = api.onAnswer((t) => partial.current(t))
    // A click has to come first for the sound of the computer, so that is asked for apart from the start.
    let sound: Promise<MediaStream | null> = Promise.resolve(null), meeting: { close(): void } | null = null
    const click = () => { sound = callSound(); meeting?.close(); meeting = recordMeeting(sound) }
    window.addEventListener('record-meeting', click)
    const offRecord = api.onRecord((on) => { if (!on) { meeting?.close(); meeting = null; void sound.then((s) => s?.getTracks().forEach((t) => t.stop())); sound = Promise.resolve(null) } })
    const offSay = api.onSay((t) => void ask(t))
    const offRing = api.onRing((t) => {
      if (!t) return hushed.current()
      ringing.current?.(); ringing.current = ring(); setRings(t); void api.speaking(true)
      const mine = ringing.current
      setTimeout(() => { if (ringing.current === mine) { ringing.current = null; mine(); void api.speaking(loud.current) } }, 31_000)
    })
    const key = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; if (loud.current || ringing.current) hushed.current(); else close() }
    // Holding the shortcut works like a walkie-talkie: letting go ends the recording.
    const up = (e: KeyboardEvent) => { if (['Meta', 'Control', 'Alt', 'Shift', ' '].includes(e.key) && now.current === 'listening' && performance.now() - started.current > 900) rec.current?.stop() }
    window.addEventListener('keydown', key); window.addEventListener('keyup', up)
    return () => { off(); offAnswer(); offRing(); offRecord(); offSay(); meeting?.close(); window.removeEventListener('record-meeting', click); window.removeEventListener('keydown', key); window.removeEventListener('keyup', up) }
  }, [toggle, close, ask])
  const message = home?.messages.find((m) => m.id === reply), waiting = message?.acts.some((a) => a.state === 'waiting' && !a.idea)
  open.current = !!waiting
  // Goes away by itself once the answer has been there for a while and nothing is left to decide.
  useEffect(() => {
    if (!message || waiting || talking || shownMode || state !== 'idle') return
    const wait = brief.current ? 3000 : 20_000
    let t = setTimeout(close, wait)
    const again = () => { clearTimeout(t); t = setTimeout(close, wait) }
    window.addEventListener('mousemove', again); window.addEventListener('keydown', again)
    return () => { clearTimeout(t); window.removeEventListener('mousemove', again); window.removeEventListener('keydown', again) }
  }, [message, waiting, talking, shownMode, state, close])

  const ready = setup?.models.some((m) => m.ready), normal = setup?.look === 'normal', bars = <span className="level" aria-hidden>{levels.slice(-14).map((v, i) => <i key={i} style={{ height: `${Math.max(12, v * 100)}%` }} />)}</span>
  const busy = state === 'opening' || state === 'hearing' || state === 'thinking', writes = state === 'idle' && !shownMode && (typing || !ready || (!message && !problem && !rings))
  const text1 = state === 'thinking' ? soFar || words || text : words
  // The window is exactly as large as what it shows: a slim strip while it listens, more only when there is something to read.
  const box = useRef<HTMLDivElement>(null), reads = !shownMode && (!!message || !!problem || !!rings || writes || !!soFar || (!ready && !!setup)), width = shownMode && !waiting ? (normal ? 360 : 280) : normal ? 460 : reads ? 340 : 280
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const tell = () => void api.talkSize(width, Math.min(420, Math.max(36, Math.ceil(el.getBoundingClientRect().height)))).catch(() => {})
    tell()
    const o = new ResizeObserver(tell); o.observe(el)
    return () => o.disconnect()
  }, [width])
  const look = `talk${normal ? '' : ' small'}`
  if (shownMode && !waiting) { const line = words && state !== 'idle' ? words : soFar || (message && !note ? message.text : note) || problem || (shownMode === 'dictate' ? 'Speak, and I type. Say "stop typing" to end.' : 'Say what to do, such as "click Send". "Stop listening" ends it.'); return (
    <div ref={box} className={`${look} hands`}>
      <header><Mic size={14} />{shownMode === 'dictate' ? 'Voice typing' : 'Voice control'}{state === 'thinking' || state === 'hearing' ? <LoaderCircle size={13} className="spin" /> : null}<button className="icon" aria-label="Stop voice control" title="Stop" onClick={close}><X size={15} /></button></header>
      <div className="body" aria-live="polite"><p title={line}>{line}</p></div>
    </div>
  ) }
  return (
    <div ref={box} className={look} onClick={(e) => { if ((loud.current || ringing.current) && !(e.target as HTMLElement).closest('button, input')) hush() }}>
      <header><span className="now">{state === 'opening' ? 'Getting ready' : state === 'listening' ? 'Listening' : state === 'hearing' ? 'Writing it down' : state === 'thinking' ? home?.doing || 'Working on it' : 'Asistoo'}</span>{state === 'listening' && bars}{busy && <LoaderCircle size={14} className="spin" />}
        <span className="tools">
          {talking && <button className="icon" aria-label="Stop reading aloud" title="Stop reading aloud" onClick={hush}><VolumeX size={15} /></button>}
          {state === 'listening' && <button className="icon" aria-label="Done" title="Done speaking" onClick={toggle}><Check size={15} /></button>}
          {state === 'thinking' && <button className="icon" aria-label="Stop" title="Stop" onClick={hush}><Square size={13} /></button>}
          {state === 'idle' && !writes && <button className="icon" aria-label="Type" title="Type a request" onClick={() => setTyping(true)}><Keyboard size={15} /></button>}
          {state === 'idle' && ready && <button className="icon" aria-label="Speak" title="Speak" onClick={toggle}><Mic size={15} /></button>}
          <button className="icon" aria-label="Close" title="Close" onClick={close}><X size={15} /></button>
        </span></header>
      <div className="body" aria-live="polite">
        {(state !== 'idle' || (soFar && !message)) && text1 && <p className={state === 'thinking' && !soFar ? 'soft line' : ''}>{text1}</p>}
        {rings && <div className="rings"><p>{rings}</p><button className="btn small primary" onClick={() => { const alone = !message && now.current === 'idle'; quiet(); setRings(''); if (alone) close() }}>Stop</button></div>}
        {problem && <p>{problem}</p>}
        {message && state === 'idle' && <Answer message={message} run={(f) => void f().catch(fail)} />}
        {setup && !ready && state === 'idle' && !message && <p>To use your voice, download a speech model first: Assistant, then Voice. You can already type here.</p>}
      </div>
      <form hidden={!writes} onSubmit={(e) => { e.preventDefault(); setTyping(true); void ask(text) }}><input aria-label="Your request" placeholder="Type what you need" value={text} disabled={state !== 'idle'} autoFocus={typing} ref={(el) => { if (typing) el?.focus() }} onChange={(e) => setText(e.target.value)} /></form>
    </div>
  )
}
const sound = (l: Int16Array[]) => { const out = new Int16Array(l.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of l) { out.set(p, at); at += p.length } return out.buffer }
const blocked = mac ? 'The microphone is turned off for Asistoo. Turn it on in System Settings, Privacy & Security, Microphone, then open Asistoo again.' : 'The microphone is turned off for Asistoo. Allow it in the privacy settings of your computer.'
