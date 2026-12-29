import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import type { VoicePrefs } from '@shared/assistant'
import { nameIn } from '@shared/sounds'
import { afterName, bareWords, calledBy, likeness, makePrint, overWords, STOP_WORDS, wakeWords, type VoicePrint } from '@shared/wake'
import { Pack, type PackFile } from './download'
import { Line, type Worker } from './line'
import { pronouncer, sound } from './pronounce'

const HF = 'https://huggingface.co', WAKE = `${HF}/mwalikokelvo/sherpa-onnx-kws-zipformer-zh-en-3M-2025-12-20/resolve/c2bcb01bdac46ff111a9302205e5a2f8f337c9f5/kevo-wake-model`, E = 'epoch-13-avg-2-chunk-16-left-64'
/** Speech detection: Silero VAD 5 (MIT). Wake word: sherpa-onnx KWS zipformer zh-en (Apache 2.0), the same files as in the project's own release. Voices: 3D-Speaker CAM++ (Apache 2.0). */
export const EAR_FILES: PackFile[] = [
  { name: 'speech.onnx', url: `${HF}/csukuangfj/vad/resolve/fba88cd2e921609e7675c3aaf51e0b9b295da4bc/silero_vad_v5.onnx`, bytes: 2_313_101, sha: '6b99cbfd39246b6706f98ec13c7c50c6b299181f2474fa05cbc8046acc274396' },
  { name: 'wake-tokens.txt', url: `${WAKE}/tokens.txt`, bytes: 1928, sha: '2d3f32311f9b692b964da3c90e830258d3e78e013cb0c992dbfb15cd5a1a71b0' },
  { name: 'wake-encoder.onnx', url: `${WAKE}/encoder-${E}.int8.onnx`, bytes: 4_599_656, sha: '408bbd740838c42d5bf6d1c5b80b3c88b616c7860b92d980328b5b068c76ae48' },
  { name: 'wake-decoder.onnx', url: `${WAKE}/decoder-${E}.onnx`, bytes: 759_829, sha: '63a22dd60f40fff082ac3e09afa507f6787da36df76ded2fbe145fa233e22c21' },
  { name: 'wake-joiner.onnx', url: `${WAKE}/joiner-${E}.int8.onnx`, bytes: 86_629, sha: '190d4067b4cc20b72a42a1916e69d92052000fb7051a427ebb1bc72a69207dc1' },
  { name: 'voice.onnx', url: `${HF}/csukuangfj/speaker-embedding-models/resolve/7829dca2f727a909e19d85983779c16db91a8f98/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx`, bytes: 28_281_165, sha: '53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b' }
]
const stream = z.enum(['ear', 'talk', 'try'])
const sounds = (max: number) => z.instanceof(ArrayBuffer).refine((b) => b.byteLength >= 1024 && b.byteLength <= 16_000 * 2 * max && b.byteLength % 2 === 0, 'That recording cannot be used')
type Answer = { speech?: boolean; woke?: boolean; bare?: boolean; stop?: string; print?: number[]; sounds?: string[] }

/** Hears when someone speaks, when the name is said, and whether it is the user. Nothing is stored except what makes the user's voice different from others. */
export class Ear {
  private line: Line<Answer>
  private pack: Pack
  private taught: number[][] = []
  /** How the user said the name while teaching it. */
  private ways: string[] = []
  private words = { key: '', text: '' }
  constructor(private dir: string, private natural: string, private prefs: () => VoicePrefs, private db: { get(key: string): string; set(key: string, v: string): void }, start: () => Worker, changed: () => void, files = EAR_FILES) {
    this.pack = new Pack(dir, '', files, changed)
    this.line = new Line(start, 'Listening', () => this.prefs().wake)
  }
  state() { return this.pack.state() }
  ready() { return this.pack.ready() }
  download() { return this.pack.download() }
  cancel() { this.pack.cancel() }
  remove() { this.line.rest(); this.pack.remove() }
  stop() { this.cancel(); this.line.rest() }

  /** How a name sounds. The dictionary of the natural voice knows common names, and others are sounded out. */
  private keywords(name: string): string {
    // This is asked many times a second, and the dictionary is big. It is only read again when it or the name is another one.
    const file = join(this.natural, 'lexicon-us-en.txt'), key = `${name} ${statSync(file, { throwIfNoEntry: false })?.size ?? 0}`
    if (this.words.key !== key) {
      let dict = ''
      try { dict = readFileSync(file, 'utf8') } catch { /* it comes with the natural voice, which is optional */ }
      const say = dict || /^asistoo$/i.test(name) ? pronouncer(dict, "ˈˌɑæəʌɐᵊɔWIɛɜAɪᵻiOYʊuʤʧʃʒθðŋɡɹjɾTbdfhklmnpstvwz") : (n: string) => n.split(' ').map((w) => sound(w) ?? '').join('')
      this.words = { key, text: wakeWords(name, say(name)) }
    }
    return this.words.text
  }
  private both = { from: '', text: '', over: '' }
  /** How this user says the name. Another name has to be learned again. */
  private learned(): string[] { const v = this.db.get('voice_name'); if (!v) return []; const x = JSON.parse(v) as { name: string; ways: string[] }; return x.name === this.prefs().wakeName ? x.ways : [] }
  private lines() {
    const hey = this.keywords(this.prefs().wakeName), own = this.learned(), from = hey + own.join('|')
    if (this.both.from !== from) this.both = { from, text: hey + bareWords(hey, own), over: overWords(hey, own) + STOP_WORDS }
    return this.both
  }
  /** Checks a new name before it is used. */
  canBeCalled(name: string) { this.keywords(name) }

  /** One short piece of sound. wake: 'stop' also listens for the words that make it stop. speech is null when the models are not there, and the window then goes by loudness. */
  async piece(id: unknown, pcm: unknown, wake: unknown): Promise<{ speech: boolean | null; woke: boolean; bare: boolean; stop: string }> {
    if (!this.ready()) return { speech: null, woke: false, bare: false, stop: '' }
    const r = await this.line.send({ dir: this.dir, do: 'piece', stream: stream.parse(id), pcm: sounds(2).parse(pcm), words: wake === true ? this.lines().text : wake === 'stop' ? this.lines().over : undefined })
    return { speech: !!r.speech, woke: !!r.woke, bare: !!r.bare, stop: r.stop ?? '' }
  }
  async forgetSound(id: unknown) { if (this.ready()) await this.line.send({ dir: this.dir, do: 'forget', stream: stream.parse(id) }) }

  // Whose voice it is
  private me(): VoicePrint | null { const v = this.db.get('voice_me'); return v ? (JSON.parse(v) as VoicePrint) : null }
  knowsMe() { return !!this.me() }
  private async print(pcm: ArrayBuffer) { return (await this.line.send({ dir: this.dir, do: 'print', pcm })).print! }
  /** short: for the name alone or a short command, which say less about a voice than a sentence. Nothing is done after the name alone: the request that follows is checked too. sure: nobody asked for this to be heard, so too little sound counts as somebody else. */
  async isMe(raw: unknown, short: boolean | 'name' = false, sure = false): Promise<boolean> {
    const me = this.me()
    if (!me || !this.prefs().mine || !this.ready()) return true
    const pcm = sounds(125).parse(raw)
    if (pcm.byteLength < 16_000) return !sure // under half a second, such as "yes"
    // Measured from further away: with 0.08 the owner was refused five times out of eleven when only the name was said.
    return likeness(await this.print(pcm), me.print) >= me.limit - (short === 'name' ? 0.25 : short || !sure ? 0.08 : 0)
  }
  /** One sentence of the voice setup. The first one starts it again. */
  async teach(raw: unknown, first: unknown): Promise<number> {
    if (!this.ready()) throw new Error('Download the listening models first')
    const pcm = sounds(60).parse(raw)
    if (first === true) { this.taught = []; this.ways = [] }
    if (pcm.byteLength < 16_000) throw new Error('That was too short. Say it once more.')
    this.taught.push(await this.print(pcm))
    // The first three sentences begin with the name.
    if (this.taught.length <= 3) {
      const own = this.keywords(this.prefs().wakeName).match(/^HH EY1 (.+?) :/)?.[1]?.split(' ') ?? [], way = nameIn((await this.line.send({ dir: this.dir, do: 'sounds', pcm })).sounds ?? [], own)
      if (way) this.ways.push(way)
    }
    return this.taught.length
  }
  saveMe() { this.db.set('voice_me', JSON.stringify(makePrint(this.taught))); if (this.ways.length) this.db.set('voice_name', JSON.stringify({ name: this.prefs().wakeName, ways: [...new Set(this.ways)] })); this.taught = []; this.ways = [] }
  forgetMe() { this.db.set('voice_me', ''); this.db.set('voice_name', ''); this.taught = []; this.ways = [] }
  /** After the name alone. Null: it was not meant for this app. */
  called(text: string) { return calledBy(text, this.prefs().wakeName) }
  clean(text: string) { return afterName(text, this.prefs().wakeName) }
}
