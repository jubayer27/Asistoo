import { complete } from '@shared/assistant'
import { finished, phrases, spokenIn } from '@shared/speaking'
import { api } from './lib'

const RATE = 16_000, STEP = 1024, MS = (STEP / RATE) * 1000
const join = (parts: Int16Array[]) => { const out = new Int16Array(parts.length * STEP); parts.forEach((p, i) => out.set(p, i * STEP)); return out.buffer }

/** An open microphone. It remembers the last two and a half seconds, so that a first word is never lost. */
type Hearer = (piece: Int16Array, loud: number) => void
interface Open { recent(): Int16Array[]; /** Where the sound is now, and everything after such a place, at most ten seconds. */ mark(): number; after(at: number): Int16Array[]; hear(fn: Hearer): void; leave(fn: Hearer): void; close(): void }
async function open(lost: () => void = () => {}): Promise<Open> {
  const sound = { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
  let stream = await navigator.mediaDevices.getUserMedia({ audio: sound })
  // Using the microphone of wireless earphones makes everything else sound bad, so the computer's own one is better.
  if (/airpods|buds|bluetooth|headset|hands-?free|beats/i.test(stream.getAudioTracks()[0]?.label ?? '')) {
    const own = (await navigator.mediaDevices.enumerateDevices()).find((d) => d.kind === 'audioinput' && /built-?in|macbook|imac|internal|array/i.test(d.label))
    if (own) { for (const t of stream.getTracks()) t.stop(); stream = await navigator.mediaDevices.getUserMedia({ audio: { ...sound, deviceId: { exact: own.deviceId } } }) }
  }
  const c = new AudioContext({ sampleRate: RATE })
  let tap: AudioWorkletNode
  try { await c.audioWorklet.addModule('./tap.js'); tap = new AudioWorkletNode(c, 'tap', { numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' }) } catch (e) { for (const t of stream.getTracks()) t.stop(); void c.close(); throw e }
  let last: Int16Array[] = [], to: Hearer | null = null, count = 0
  tap.port.onmessage = ({ data: from }: MessageEvent<Float32Array>) => {
    const piece = Int16Array.from(from, (v) => Math.max(-1, Math.min(1, v)) * 32767)
    last.push(piece); count++; if (last.length > 160) last.shift()
    to?.(piece, Math.sqrt(from.reduce((n, x) => n + x * x, 0) / from.length))
  }
  for (const t of stream.getTracks()) t.onended = lost
  c.createMediaStreamSource(stream).connect(tap); tap.connect(c.destination)
  return { recent: () => last.slice(-40), mark: () => count, after: (at) => (count > at ? last.slice(-Math.min(last.length, count - at)) : []), hear: (fn) => { to = fn }, leave: (fn) => { if (to === fn) to = null }, close: () => { tap.port.onmessage = null; to = null; last = []; for (const t of stream.getTracks()) { t.onended = null; t.stop() } void c.close() } }
}

/** Waits for the name to be said, as long as it is open. */
export interface Ear { mic: Open | null; hold(on: boolean): void; close(): void }
/** busy: it is speaking or working. Then the words that make it stop count too, and so does the user talking over it. */
export function startEar(o: { /** bare: the name without "Hey". */ woke(recent: Int16Array[], bare: boolean): void; fail(e: unknown): void; busy?(): boolean; stop?(word: string): void; over?(recent: Int16Array[]): void }): Ear {
  let over = false, held = false, talked = 0, asked = 0, again: ReturnType<typeof setTimeout> | undefined, late = 0, pair: Int16Array[] = [], bad = 0, floor = 1, awake = 0
  const ear: Ear = { mic: null, hold: (on) => { held = on; pair = []; if (!on) ear.mic?.hear(take) }, close: () => { over = true; clearTimeout(again); navigator.mediaDevices.removeEventListener('devicechange', soon); ear.mic?.close(); ear.mic = null; void api.earDone('ear').catch(() => {}) } }
  // In a quiet room nothing is worked out at all. It starts when a sound rises above the usual noise, with the moment before it.
  const quiet = (loud: number) => {
    floor = loud < floor ? floor * 0.7 + loud * 0.3 : floor * 1.0005
    const sound = loud > Math.max(floor * 1.4, 0.0003), was = awake
    awake = sound ? 26 : Math.max(0, awake - 1)
    if (sound && !was) pair = ear.mic?.recent().slice(-11, -1) ?? []
    return !awake
  }
  const take = (piece: Int16Array, loud: number) => {
    if (quiet(loud) && !o.busy?.()) { pair = []; return }
    while (pair.length > 1) send(pair.splice(0, 2))
    pair.push(piece)
    if (pair.length < 2) return
    send(pair); pair = []
  }
  const send = (l: Int16Array[]) => {
    const two = join(l)
    // A busy computer may skip a moment, but never falls further and further behind.
    if (late > 12) return
    late++
    const busy = !!o.busy?.()
    api.earPiece('ear', two, busy ? 'stop' : true).then((r) => {
      late--; bad = 0
      if (held || over || !ear.mic) return
      if (r.woke || (r.bare && !busy)) return o.woke(ear.mic.recent(), !r.woke)
      if (!busy) { talked = 0; return }
      if (r.stop) return o.stop?.(r.stop)
      // Somebody talks over the answer for about a second.
      talked = r.speech ? talked + 1 : Math.max(0, talked - 2)
      if (talked >= 8 && performance.now() - asked > 1200) { asked = performance.now(); o.over?.(ear.mic.recent()) }
    }, () => { late--; if (++bad === 20) soon() })
  }
  const start = async () => {
    try {
      const mic = await open(() => soon())
      if (over) return mic.close()
      ear.mic = mic
      if (!held) mic.hear(take)
    } catch (e) { if (!over) { o.fail(e); again = setTimeout(start, 30_000) } }
  }
  // Another microphone was connected, or this one went away.
  const soon = () => { if (over || held) return; clearTimeout(again); ear.mic?.close(); ear.mic = null; late = bad = 0; again = setTimeout(start, 1500) }
  navigator.mediaDevices.addEventListener('devicechange', soon)
  void start()
  return ear
}

export type Ending = 'finished' | 'pause' | 'nothing' | 'long' | 'button'
/** One spoken request. done gives the words, '' when they could not be made out, and null when nothing was said. */
export interface Listening { stop(): void; cancel(): void; done: Promise<string | null>; /** Why it stopped. */ why: Ending; /** Someone else spoke. */ other: boolean; /** Where in the sound it stopped. */ mark: number; sound(): ArrayBuffer }
/** Listens and writes down at the same time: the words are worked out at the first short pause, so there is little left to wait for. Nothing is kept.
 *  woken: the name was just said, so what was heard before this moment belongs to the request. */
export async function listen(o: { level(v: number): void; writing(): void; /** The words so far. */ words?(text: string): void; began?(): void; patience?: number; pause?: number; on?: Open | null; woken?: Int16Array[]; /** Only the name was heard, so it may not have been meant. */ bare?: boolean; /** Goes on at this place, so that nothing between two sentences is lost. */ from?: number; /** Short commands say less about a voice. */ short?: boolean; /** The name was said and nothing else yet. */ alone?(): void; check?: boolean; /** Nobody asked for this to be heard, so a voice has to be certain. */ sure?: boolean; /** Called when the name is said while listening. */ named?: () => void; as?: 'talk' | 'try' }): Promise<Listening> {
  const own = !o.on, mic = o.on ?? await open(), as = own ? o.as ?? 'talk' : 'ear', parts: Int16Array[] = [...(o.woken ?? [])], wait = o.pause ?? 1
  o.began?.()
  // Time is counted in sound, not by the clock, so a busy computer never cuts a sentence short.
  let now = 0, spoke = 0, quiet = 0, floor = 0.02, over = false, asked = false, enough = 150, guess: { at: number; text: string | null; /** Not meant for the app. */ no?: boolean; words: Promise<string | null>; mine?: Promise<boolean> } | null = null, live = false, shown = 0, unsaid = 0, finish = (_: string | null) => {}, fail = (_: unknown) => {}
  let line: Promise<unknown> = Promise.resolve()
  const done = new Promise<string | null>((ok, no) => { finish = ok; fail = no })
  const close = () => { if (over) return false; over = true; r.mark = mic.mark(); if (own) { mic.close(); void api.earDone(as).catch(() => {}) } else mic.leave(hear); return true }
  const as2 = o.bare ? 'name' as const : !!o.woken
  let cued = false
  const write = () => api.hear(join(parts), as2)
  const r: Listening = { stop: () => void end('button'), cancel: () => { if (close()) finish(null) }, done, why: 'nothing', other: false, mark: 0, sound: () => join(parts) }
  const end = async (why: Ending) => {
    if (!close()) return
    r.why = why
    o.writing()
    try {
      if (spoke < enough && !(guess?.text)) return finish(null)
      const mine = !o.check ? Promise.resolve(true) : (guess && guess.at >= quiet && guess.mine) || api.isMe(join(parts), o.sure, o.short)
      // Nothing was said since the last time it was written down, so that can be used.
      const text = await (guess && guess.at >= quiet ? guess.words : write())
      r.other = !(await mine)
      finish(text)
    } catch (e) { fail(e) }
  }
  const judge = (piece: Int16Array, loud: number, speech: boolean | null) => {
    if (over) return
    now += MS
    parts.push(piece)
    let on = speech
    if (on === null) {
      // Without the speech detector: the quietest moments show how noisy the room is, so a fan does not count as speech.
      floor = loud < floor ? loud : Math.min(0.03, floor * 1.005)
      on = loud > Math.max(0.01, floor * 3)
    } else enough = 100
    if (on) { spoke += MS; quiet = now } else if (spoke < enough && parts.length > 12 && !o.woken) parts.shift()
    if (!asked && spoke > 1100) { asked = true; void api.hearStart(join(parts.slice(o.woken?.length ?? 0))).catch(() => {}) }
    const pause = now - quiet, begun = spoke >= enough
    if ((begun || o.woken) && pause > 220 && (!guess || guess.at < quiet)) {
      const g: NonNullable<typeof guess> = guess = { at: now, text: null, words: write() }
      // Whose voice it is, is checked in the meantime too.
      if (o.check) { g.mine = api.isMe(join(parts), o.sure, o.short); g.mine.catch(() => {}) }
      g.words.then((t) => { g.text = t; if (guess !== g || over) return; if (t === '' && !cued && /* Not into the middle of a request */ now - quiet > 150) { cued = true; o.alone?.() } g.no = t === null; if (t) o.words?.(t) }, (e) => { if (guess === g && close()) fail(e) })
    }
    // Shown while the user speaks. One at a time, so that a slow computer never falls behind.
    if (o.words && on && begun && !live && now - shown > 500) {
      live = true; shown = now
      api.hearSoFar(join(parts), as2).then((t) => { if (over) return; if (t) o.words?.(t); /* Somebody talks on and on, and the name was not in it. */ unsaid = t === null ? unsaid + 1 : 0; if (o.bare && unsaid > 1 && now > 3500) void end('nothing') }, () => {}).finally(() => { live = false })
    }
    const known = guess && guess.at >= quiet ? guess.text : null
    // Somebody only spoke about a person with that name. A short pause is not enough to be certain.
    if (o.bare && guess?.no && guess.at >= quiet && pause > 900) return void end('nothing')
    // Only the name was said so far: the request is still to come.
    if (o.woken && known === '' && now < (o.patience ?? 9000)) return
    if (known && pause > (finished(known) ? complete(known) ? 350 + 100 * wait : 600 + 150 * wait : 1500 + 700 * wait)) void end(finished(known) ? 'finished' : 'pause')
    else if (begun && pause > 2200 + 700 * wait) void end('pause')
    else if (!begun && !known && now > (o.patience ?? 9000)) void end('nothing')
    else if (now > 110_000) void end('long')
  }
  const hear: Hearer = (piece, loud) => {
    o.level(Math.min(1, loud * 9))
    const asking = api.earPiece(as, join([piece]), !!o.named).then((x) => { if (x.woke) o.named?.(); return x.speech }, () => null)
    line = line.then(async () => judge(piece, loud, await asking))
  }
  for (const p of o.from !== undefined && !own ? mic.after(o.from) : []) hear(p, Math.sqrt(p.reduce((n, x) => n + (x / 32767) ** 2, 0) / p.length))
  mic.hear(hear)
  return r
}

const speaking = new Set<SpeechSynthesisUtterance>() // keeps it from being cleaned up while it is heard
let current = 0, ctx: AudioContext | null = null, hush = () => {}, saying = '', sentence = ''
/** The last sentence that was begun. */
export const lastSaid = () => sentence
/** What is being read aloud right now, with the sentence before it. */
export const spokenNow = () => saying
/** Stops at once, also what was still being prepared. */
export function stopSpeaking() { current++; hush(); speechSynthesis.cancel() }
export interface Speech { say(part: string): void; end(): void; done: Promise<void> }
/** Starts reading aloud, one sentence after the other, while more can still be added. English gets the natural voice when it is there, everything else a voice of this computer. done ends when all is said or it was stopped. */
export function startSpeaking(): Speech {
  stopSpeaking()
  const mine = current, parts: string[] = [], sounds: (ReturnType<typeof api.saySentence> | undefined)[] = []
  let at = 0, ended = false, wake = () => {}
  // Only one sentence ahead, so that little is wasted when it is stopped.
  const get = (i: number) => { if (parts[i] !== undefined) sounds[i] ??= api.saySentence(parts[i]!).catch((e: Error) => { console.warn(`Natural voice: ${e.message}`); return null }) }
  const run = async () => {
    for (; ; at++) {
      while (at >= parts.length) { if (ended || mine !== current) return; await new Promise<void>((ok) => { wake = ok; hush = ok }) }
      get(at)
      const sound = await sounds[at]
      if (mine !== current) return
      get(at + 1)
      saying = `${parts[at - 1] ?? ''} ${parts[at]!}`; sentence = parts[at]!
      await (sound ? play(sound) : system(parts[at]!))
      if (mine !== current) return
    }
  }
  // An open sound device uses some power, so it rests between answers.
  const done = run().finally(() => { if (mine === current) void ctx?.suspend() })
  return {
    say: (part) => {
      parts.push(part)
      get(at); get(at + 1); wake()
    },
    end: () => { ended = true; wake() }, done
  }
}
export async function speak(text: string) { const s = startSpeaking(); phrases(text).forEach(s.say); s.end(); await s.done }
async function play({ audio, rate }: { audio: ArrayBuffer; rate: number }) {
  ctx ??= new AudioContext()
  const c = ctx, mine = current
  await c.resume()
  if (mine !== current) return
  const samples = new Float32Array(audio), b = c.createBuffer(1, samples.length, rate), node = c.createBufferSource()
  b.copyToChannel(samples, 0); node.buffer = b; node.connect(c.destination)
  await new Promise<void>((ok) => { const limit = setTimeout(ok, b.duration * 1000 + 2000); node.onended = () => { clearTimeout(limit); ok() }; hush = () => { clearTimeout(limit); node.stop(); ok() }; node.start() })
  hush = () => {}
}
/** Stays silent when the computer has no voice for the language. */
async function system(text: string) {
  const lang = spokenIn(text), voices = speechSynthesis.getVoices().filter((v) => v.localService && v.lang.toLowerCase().startsWith(lang)), voice = voices.find((v) => v.default) ?? voices.find((v) => v.lang === navigator.language) ?? voices[0]
  if (!voice) return
  const u = new SpeechSynthesisUtterance(text.replace(/[*_#"]/g, ''))
  u.voice = voice; u.lang = voice.lang
  // The browser sometimes forgets to say that it is finished, so this never waits for longer than the text can take.
  await new Promise<void>((ok) => { speaking.add(u); const limit = setTimeout(ok, 3000 + text.length * 130); u.onend = u.onerror = () => { clearTimeout(limit); ok() }; hush = ok; speechSynthesis.speak(u) })
  speaking.delete(u); hush = () => {}
}

/** Rings until it is stopped, for half a minute at most. */
export function ring(): () => void {
  let left = 12, over = false
  const once = async () => {
    if (over || !left--) return
    ctx ??= new AudioContext()
    const c = ctx
    await c.resume()
    if (over) return
    for (const [i, f] of [880, 1175, 880, 1175].entries()) {
      const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * 0.16
      o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.14, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.24)
      o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.26)
    }
  }
  void once()
  const t = setInterval(() => void once(), 2500)
  return () => { over = true; clearInterval(t) }
}
/** "Yes?" when only its name was said, like a person who looks up. Two notes when there is no natural voice. */
export async function sayHere(text: string) { const mine = current, s = await api.saySentence(text).catch(() => null); if (mine !== current) return; if (s) await play(s); else await chime() }
/** Two soft notes, so that it is clear without looking that the name was heard. */
export async function chime() {
  ctx ??= new AudioContext()
  const c = ctx
  await c.resume()
  for (const [i, f] of [660, 880].entries()) {
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * 0.09
    o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.16)
    o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.18)
  }
}
