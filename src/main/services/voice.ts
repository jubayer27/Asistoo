import { existsSync, rmSync, statSync } from 'node:fs'
import { totalmem } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { LANGUAGES, SHORTCUTS, distance, type VoiceModel, type VoicePrefs, type VoiceSetup } from '@shared/assistant'
import { carryOn, easy, unbroken, SPEEDS, VOICES } from '@shared/speaking'
import type { Cue } from '@shared/more'
import { PATIENCE } from '@shared/wake'
import { getFile, prepare, reason } from './download'
import { speechFor } from '@shared/power'
import { limits } from './power'
import { Line, type Worker } from './line'

/** whisper.cpp models (MIT licence), from one fixed version. Each file is checked after the download. */
export const MODELS = [
  { id: 'base', file: 'ggml-base-q5_1.bin', name: 'Quick', about: 'For older computers. English commands only.', bytes: 59_707_625, sha: '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898' },
  { id: 'small', file: 'ggml-small-q5_1.bin', name: 'Balanced', about: 'Good for English and large European languages.', bytes: 190_085_487, sha: 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb' },
  { id: 'large', file: 'ggml-large-v3-turbo-q5_0.bin', name: 'Most accurate', about: 'Best for names and for other languages, such as Bangla. Uses about 1 GB of memory while in use.', bytes: 574_041_195, sha: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2' }
]
const SOURCE = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1'
const prefsShape = z.strictObject({
  model: z.enum(MODELS.map((m) => m.id) as [string, ...string[]]), languages: z.array(z.enum(LANGUAGES.map((l) => l[0]) as [string, ...string[]])).min(1, 'Choose a language').max(2, 'Choose at most two languages'),
  voice: z.enum(['system', ...VOICES.map((v) => v[0])]), speed: z.number().refine((n) => SPEEDS.some((s) => s[0] === n), 'Choose a speed'), follow: z.boolean(), ready: z.boolean(), speak: z.boolean(), shortcut: z.enum(SHORTCUTS.map((s) => s[0]) as [string, ...string[]]),
  wake: z.boolean(), wakeName: z.string().trim().regex(/^[A-Za-z]+(?: [A-Za-z]+)?$/, 'Use one or two words in English letters').max(24, 'Choose a shorter name'), mine: z.boolean(), pluggedOnly: z.boolean(),
  pausedUntil: z.union([z.literal(''), z.iso.datetime()]), patience: z.number().refine((n) => PATIENCE.some((p) => p[0] === n), 'Choose how long to wait'), quietInVideo: z.boolean(),
  look: z.enum(['small', 'normal']), corner: z.enum(['right', 'left', 'middle', 'top'])
})
/** Languages with their own letters must not get hints in English letters, or the model writes the words in those. */
const OWN_LETTERS = new Set(['bn', 'hi', 'ur', 'ar', 'zh', 'ja', 'ko', 'ru'])
const HINTS: Record<string, string> = { bn: 'আগামীকাল সকাল দশটায়, বিকাল পাঁচটায়, সন্ধ্যা সাতটায়। মনে করিয়ে দিও। মিটিং, কাজ, ফোন, নোট, ডকুমেন্টস, ইমেইল, ক্যালেন্ডার।' }
const USUAL: VoicePrefs = { model: speechFor(totalmem()), languages: ['en'], voice: 'heart', speed: 1, follow: true, ready: totalmem() > 15e9, speak: true, shortcut: SHORTCUTS[0]![0], wake: false, wakeName: 'Asistoo', mine: true, pluggedOnly: false, pausedUntil: '', patience: 1.6, quietInVideo: true, look: 'small', corner: 'right' }
export type { Worker }

export class Voice {
  private line: Line<{ text: string; language: string; cues?: Cue[] }>
  private job: { id: string; percent: number; stop: AbortController } | null = null
  private error = ''
  constructor(private dir: string, private db: { get(key: string): string; set(key: string, v: string): void }, start: () => Worker, private changed: () => void, private source = SOURCE, private models = MODELS) { this.line = new Line(start, 'Speech recognition', () => this.prefs().ready && limits().stayReady) }

  prefs(): VoicePrefs { const v = this.db.get('voice'); return v ? { ...USUAL, ...(JSON.parse(v) as VoicePrefs) } : USUAL }
  setPrefs(p: Partial<VoicePrefs>) { const next = prefsShape.parse({ ...this.prefs(), ...p }); if (next.model !== this.prefs().model) this.rest(); this.db.set('voice', JSON.stringify(next)) }
  private file(mid: string) { return join(this.dir, this.models.find((m) => m.id === mid)!.file) }
  private ready(mid: string) { if (!this.models.some((m) => m.id === mid)) return false; const f = this.file(mid); return existsSync(f) && statSync(f).size === this.models.find((m) => m.id === mid)!.bytes }
  /** The quick model helps the larger ones: it recognises the language and simple requests almost at once. */
  private helper() { return this.models.find((m) => m.id === 'base') }
  private needs(mid: string) { const h = this.helper(); return [...(h && h.id !== mid && !this.ready(h.id) ? [h] : []), ...(this.ready(mid) ? [] : [this.models.find((m) => m.id === mid)!])] }
  list(): VoiceModel[] { return this.models.map((m) => ({ id: m.id, name: m.name, about: m.about, mb: Math.round((this.ready(m.id) ? [m] : this.needs(m.id)).reduce((n, x) => n + x.bytes, 0) / 1e6), ready: this.ready(m.id) })) }
  setup(): Omit<VoiceSetup, 'mic' | 'shortcutOk' | 'natural' | 'ear' | 'listening' | 'knowsMe'> { return { ...this.prefs(), models: this.list(), download: this.job && { id: this.job.id, percent: this.job.percent }, error: this.error } }
  /** The chosen model, or another one that is already here. */
  private usable(): string | null { const p = this.prefs().model; return this.ready(p) ? p : this.models.find((m) => this.ready(m.id))?.id ?? null }

  async download(mid: string) {
    const m = this.models.find((x) => x.id === mid)
    if (!m) throw new Error('Choose a speech model')
    if (this.job) throw new Error('A download is already running')
    const files = this.needs(mid), size = files.reduce((n, f) => n + f.bytes, 0)
    if (!files.length) return
    prepare(this.dir, size)
    const job = this.job = { id: mid, percent: 0, stop: new AbortController() }
    let got = 0
    this.error = ''
    this.changed()
    try {
      for (const f of files) await getFile({ url: `${this.source}/${f.file}`, to: this.file(f.id), bytes: f.bytes, sha: f.sha }, job.stop.signal, (n) => { got += n; const p = Math.floor((got / size) * 100); if (p > job.percent) { job.percent = p; this.changed() } })
    } catch (e) { if (!job.stop.signal.aborted) this.error = reason(e)
    } finally { this.job = null; this.changed() }
  }
  cancel() { this.job?.stop.abort() }
  remove(mid: string) { if (!this.models.some((m) => m.id === mid)) return; this.rest(); rmSync(this.file(mid), { force: true }) }

  private send(m: object) { return this.line.send(m) }
  rest() { this.line.rest() }
  /** Loads the model while the user is still speaking. */
  warm() { const m = this.usable(); if (m) for (const x of new Set([m, this.quick()])) if (x) this.send({ file: this.file(x) }).catch(() => {}) }
  private quick() { return this.usable() !== 'base' && this.ready('base') ? 'base' : null }
  /** The language of the sentence that is being spoken, worked out while the user is still speaking. Null when it has to be found afterwards. */
  private early: Promise<string | null> | null = null
  private language: string | null = null
  /** The beginning of this sentence as the accurate model wrote it down, and up to which point. */
  private begin = { at: 0, text: '' }
  private busy = 0
  private turn = 0
  private spoken = 0
  fresh() { this.early = null; this.language = null; this.begin = { at: 0, text: '' }; this.turn++; this.spoken++ }
  private async accurate(pcm: ArrayBuffer, language: string, hints: string) {
    const mine = this.spoken
    this.busy++
    try {
      const r = await this.listen(pcm, language, hints), text = tidy(r.text)
      if (mine === this.spoken && pcm.byteLength > this.begin.at) this.begin = { at: pcm.byteLength, text }
      return { ...r, text }
    } finally { this.busy-- }
  }
  /** What has been said so far, while the user is still speaking. Empty when there is nothing certain to show. */
  async soFar(raw: unknown, names: (heard: string) => string, call = ''): Promise<string> {
    const pcm = this.sound(raw), { languages } = this.prefs(), quick = this.quick(), language = languages.length > 1 ? this.language : languages[0]!
    // The accurate model works on what is there already, so that only the last words are left when the user stops.
    const ahead = (heard: string) => { if (!this.busy && pcm.byteLength - this.begin.at > 2 * 32_000) void this.accurate(pcm, language!, names(heard)).catch(() => {}) }
    // Only English is written well enough by the quick model.
    if (language !== 'en' || !quick) { if (language) ahead(''); return this.begin.text }
    const whole = tidy((await this.send({ file: this.file(quick), pcm, language, prompt: call })).text)
    ahead(whole)
    return carryOn(this.begin.text, whole)?.text ?? whole
  }
  private listen(pcm: ArrayBuffer, language: string, names: string) { return this.send({ file: this.file(this.usable()!), pcm, language, prompt: OWN_LETTERS.has(language) ? HINTS[language] ?? '' : names }) }
  private sound(raw: unknown) {
    const pcm = z.instanceof(ArrayBuffer).refine((b) => b.byteLength >= 3200 && b.byteLength <= 16_000 * 2 * 125 && b.byteLength % 2 === 0, 'That recording cannot be used').parse(raw)
    if (!this.usable()) throw new Error('Download a speech model first')
    return pcm
  }
  /** Gets the beginning of a sentence. Finding the language takes as long as writing the words down, so it is done early. */
  hearStart(raw: unknown) {
    const pcm = this.sound(raw), { languages } = this.prefs()
    if (languages.length < 2) return
    const mine = this.spoken
    this.early = (async () => {
      const quick = languages.includes('en') && this.quick()
      // The quick model knows English from other languages, but mixes up the others. Those are left to the accurate one.
      if (quick && (await this.send({ file: this.file(quick), pcm, language: 'auto', prompt: '' })).language === 'en') { if (mine === this.spoken) this.language = 'en'; return 'en' }
      const r = await this.accurate(pcm, 'auto', ''), l = this.known(r.language)
      if (mine === this.spoken) { this.language = l; if (l !== r.language) this.begin = { at: 0, text: '' } }
      return l
    })().catch(() => null)
  }
  // Related languages are easily confused, for example Bangla with Hindi. Only the chosen ones are possible.
  private known(found: string) { const l = this.prefs().languages; return l.includes(found) ? found : l.includes('en') ? l.find((x) => x !== 'en')! : l[0]! }
  /** simple: whether the words are a request that the quick model can be trusted with, because it holds no names. call: how the assistant is called, when the sentence begins with that. */
  async hear(raw: unknown, names: (heard: string) => string, simple: (text: string) => boolean = () => false, call = ''): Promise<string> {
    const pcm = this.sound(raw), { languages } = this.prefs(), quick = this.quick(), mine = ++this.turn
    let sure = languages.length > 1 ? await this.early : languages[0]!
    let heard = ''
    if (quick && languages.includes('en') && (!sure || sure === 'en')) {
      const q = await this.send({ file: this.file(quick), pcm, language: sure ?? 'auto', prompt: call })
      heard = tidy(q.text)
      if (!sure && q.language === 'en') sure = this.language = 'en'
      if ((sure ?? this.known(q.language)) === 'en') {
        // After the name alone, working ahead only starts with the request.
        if (simple(heard)) { if (!this.begin.text) this.begin.at = pcm.byteLength; return heard }
        const all = carryOn(this.begin.text, heard), known = names(heard).toLowerCase().split(/[^\p{L}\p{M}]+/u).filter((w) => w.length > 2)
        if (all && unbroken(all.text) && easy(all.rest, (w) => known.some((n) => distance(n, w) <= (n.length > 5 ? 2 : 1)))) return all.text
      }
    }
    // The user went on speaking, so this is no longer the whole sentence.
    if (mine !== this.turn) return heard
    const hints = names(heard)
    let r = await this.accurate(pcm, sure ?? 'auto', hints)
    if (!sure && !languages.includes(r.language)) r = await this.accurate(pcm, this.known(r.language), hints)
    return r.text
  }
  /** Writes down a longer recording, such as a meeting or a video, without touching what is being said to the assistant. */
  async write(raw: unknown, language?: string): Promise<{ text: string; language: string; cues: Cue[] }> {
    const pcm = this.sound(raw), { languages } = this.prefs()
    let r = await this.send({ file: this.file(this.usable()!), pcm, language: language ?? (languages.length > 1 ? 'auto' : languages[0]!), prompt: '', times: true })
    if (!language && languages.length > 1 && !languages.includes(r.language)) r = await this.send({ file: this.file(this.usable()!), pcm, language: this.known(r.language), prompt: '', times: true })
    return { text: tidy(r.text), language: r.language, cues: (r.cues ?? []).map((c) => ({ ...c, text: tidy(c.text) })).filter((c) => c.text) }
  }
  get able() { return !!this.usable() }
  stop() { this.cancel(); this.rest() }
}
/** Removes sounds the model describes, and the phrases it makes up for silence. */
export const tidy = (s: string) => {
  const t = s.replace(/\[[^\]]*\]|\([^)]*\)|♪/g, ' ').replace(/\s+/g, ' ').trim()
  return /^(thank you( for watching)?|thanks for watching|you|bye|subtitles by.*|\.+)[.!]?$/i.test(t) ? '' : t
}
