import { pace } from '@shared/warmth'
import { z } from 'zod'
import { greeting, HERE, spokenIn, VOICES, WAIT } from '@shared/speaking'
import { Pack, type PackFile } from './download'
import { limits } from './power'
import { Line, type Worker } from './line'

/** Kokoro 82M (Apache 2.0), as prepared by the sherpa-onnx project, from one fixed version. */
export const FILES = [
  { name: 'tokens.txt', bytes: 687, sha: '6ebb6bb288f20f3ae8d004d3c2ca27697da27c037d75e81a60e2a6a663f95425' },
  { name: 'lexicon-us-en.txt', bytes: 5_956_885, sha: '7daaab53a181be9885b853a8582bf1838186317e5dadacbcef9c426d6fa0da14' },
  { name: 'lexicon-gb-en.txt', bytes: 6_366_635, sha: 'c4cbb37316f62210dff52718a7afcaae24f50c032cc75ab47ae67b831d1049e7' },
  { name: 'voices.bin', bytes: 28_200_960, sha: '1c5a5b983d3d50d8586d437a51f3faa2da7919ce76a013c081e65671a3447c29' },
  { name: 'model.onnx', bytes: 325_560_556, sha: 'b40f62b166ac8164b0627ef48a0b358eda0985e272fb03ef5252e7206305da11' }
]
const SOURCE = 'https://huggingface.co/csukuangfj/kokoro-multi-lang-v1_0/resolve/f7b96bb6bef5c5da4d3aa4f4e0498fbbf62dc78b'
export interface Sound { audio: ArrayBuffer; rate: number }

/** Reads English aloud with a natural voice. Everything else is left to the voices of the computer. */
export class Speaker {
  private line: Line<{ audio: ArrayBuffer | null; rate: number }>
  private pack: Pack
  private heard = new Map<string, Sound>()
  constructor(private dir: string, private prefs: () => { voice: string; speed: number; ready?: boolean }, start: () => Worker, changed: () => void, source = SOURCE, files: PackFile[] = FILES) { this.pack = new Pack(dir, source, files, changed); this.line = new Line(start, 'The natural voice', () => !!this.prefs().ready && limits().stayReady) }

  ready() { return this.pack.ready() }
  /** Gives its memory back until the next sentence. */
  rest() { this.line.rest() }
  state() { return this.pack.state() }
  download() { return this.pack.download() }
  cancel() { this.pack.cancel() }
  remove() { this.line.rest(); this.pack.remove() }

  private send(text: string) { const { voice, speed } = this.prefs(), v = VOICES.find((x) => x[0] === voice)!; return this.line.send({ dir: this.dir, text, sid: v[2], british: ['emma', 'george'].includes(voice), speed: speed * pace(text) }) }
  private usable() { return this.prefs().voice !== 'system' && this.ready() }
  /** Loads the voice before the answer is there, and prepares what is said while the AI is thinking. */
  warm() {
    if (!this.usable()) return
    // A few at a time, so that the answer never has to wait for them.
    const { voice, speed } = this.prefs(), l = [HERE[0]!, WAIT[0]!, `${greeting(new Date())}.`, ...HERE, ...WAIT].filter((t, i, all) => all.indexOf(t) === i && !this.heard.has(`${voice} ${speed} ${t}`))
    for (const t of l.slice(0, 4)) void this.say(t).catch(() => {})
  }
  /** The sound of one sentence, or null when a voice of the computer has to read it. */
  async say(raw: unknown): Promise<Sound | null> {
    const text = z.string().max(400).parse(raw)
    if (!this.usable() || spokenIn(text) !== 'en') return null
    // Short sentences come back often, such as "Opened Calendar."
    const { voice, speed } = this.prefs(), key = `${voice} ${speed} ${text}`, have = this.heard.get(key)
    if (have) return have
    const r = await this.send(text), sound = r.audio && { audio: r.audio, rate: r.rate }
    if (sound && text.length <= 60) { this.heard.set(key, sound); if (this.heard.size > 60) this.heard.delete(this.heard.keys().next().value!) }
    return sound
  }
  stop() { this.cancel(); this.line.rest() }
}
