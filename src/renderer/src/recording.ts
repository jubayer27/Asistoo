import { api } from './lib'

const RATE = 16_000, STEP = 1024, MIN = 20 * RATE, MAX = 30 * RATE, QUIET = 0.008
interface Side { close(): void }

/** Collects sound and hands it over in pieces of 20 to 30 seconds, cut at a pause. Silence is thrown away. */
async function side(stream: MediaStream, who: 'me' | 'others', began: number): Promise<Side> {
  const c = new AudioContext({ sampleRate: RATE })
  await c.audioWorklet.addModule('./tap.js')
  const tap = new AudioWorkletNode(c, 'tap', { numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' })
  let parts: Int16Array[] = [], loud = 0, still = 0, from = performance.now()
  const flush = () => {
    const n = parts.length * STEP
    if (loud >= 6 && n > RATE) { const out = new Int16Array(n); parts.forEach((p, i) => out.set(p, i * STEP)); void api.recordPiece(who, out.buffer, (from - began) / 1000).catch(() => {}) }
    parts = []; loud = 0; still = 0; from = performance.now()
  }
  tap.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
    const level = Math.sqrt(data.reduce((s, x) => s + x * x, 0) / data.length)
    // A long pause in front of the first word is not kept.
    if (!loud && level < QUIET && parts.length > 12) { parts.shift(); from += (STEP / RATE) * 1000 }
    parts.push(Int16Array.from(data, (v) => Math.max(-1, Math.min(1, v)) * 32767))
    if (level >= QUIET) { loud++; still = 0 } else still++
    const n = parts.length * STEP
    if (n >= MAX || (n >= MIN && still >= 4) || (loud && still > 60)) flush()
  }
  c.createMediaStreamSource(stream).connect(tap); tap.connect(c.destination)
  return { close: () => { tap.port.onmessage = null; flush(); for (const t of stream.getTracks()) t.stop(); void c.close() } }
}

/** Listens to a meeting until it is closed: the user through the microphone, and the others through the sound of the computer, where that is possible. */
export function recordMeeting(others: Promise<MediaStream | null>): Side {
  let over = false
  const open: Side[] = [], began = performance.now()
  const add = async (s: MediaStream, who: 'me' | 'others') => { if (over) { for (const t of s.getTracks()) t.stop(); return } const x = await side(s, who, began); if (over) x.close(); else open.push(x) }
  void navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then((s) => add(s, 'me')).catch(() => api.stopRecording().catch(() => {}))
  void others.then(async (s) => { void api.recordHears(!s); if (s) await add(s, 'others') })
  return { close: () => { over = true; for (const x of open) x.close(); open.length = 0 } }
}
/** Has to be called right after a click, or what counts as one. The picture that comes with it is dropped at once. */
export const callSound = () => navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }).then((s) => { for (const t of s.getVideoTracks()) { t.stop(); s.removeTrack(t) } return s.getAudioTracks().length ? s : null }, () => null)
