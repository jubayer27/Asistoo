// Listens for speech, for the wake word and for whose voice it is. It runs in its own process, so that a problem in it can never stop the app.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { KeywordSpotter, SpeakerEmbeddingExtractor, Vad } from 'sherpa-onnx-node'

interface Job { id: number; dir: string; do: 'piece' | 'print' | 'forget'; stream?: string; pcm?: ArrayBuffer; words?: string }
const port = process.parentPort, RATE = 16_000
/** Every microphone that is open has its own memory of what came before. */
const ears = new Map<string, { vad: Vad; kws: ReturnType<KeywordSpotter['createStream']> | null; words: string }>()
let spotter: { at: string; k: KeywordSpotter } | null = null, prints: SpeakerEmbeddingExtractor | null = null

const samples = (pcm: ArrayBuffer) => Float32Array.from(new Int16Array(pcm), (v) => v / 32768)
function piece(job: Job) {
  const at = (f: string) => join(job.dir, f)
  let ear = ears.get(job.stream!)
  if (!ear) ears.set(job.stream!, ear = { vad: new Vad({ sileroVad: { model: at('speech.onnx'), threshold: 0.4, minSpeechDuration: 0.1, minSilenceDuration: 0.1, windowSize: 512, maxSpeechDuration: 60 }, sampleRate: RATE, numThreads: 1, provider: 'cpu' }, 20), kws: null, words: '' })
  const s = samples(job.pcm!)
  ear.vad.acceptWaveform(s)
  while (!ear.vad.isEmpty()) ear.vad.pop()
  let woke = false
  if (!job.words) ear.kws = null
  else {
    if (spotter?.at !== job.words) {
      // The engine only takes the words from a file.
      writeFileSync(at('wake.txt'), job.words, { mode: 0o600 })
      spotter = { at: job.words, k: new KeywordSpotter({ featConfig: { sampleRate: RATE, featureDim: 80 }, modelConfig: { transducer: { encoder: at('wake-encoder.onnx'), decoder: at('wake-decoder.onnx'), joiner: at('wake-joiner.onnx') }, tokens: at('wake-tokens.txt'), numThreads: 1, provider: 'cpu' }, maxActivePaths: 4, numTrailingBlanks: 1, keywordsScore: 1, keywordsThreshold: 0.25, keywordsFile: at('wake.txt') }) }
      for (const e of ears.values()) e.kws = null
    }
    const k = spotter.k, st = ear.kws ??= k.createStream()
    st.acceptWaveform({ sampleRate: RATE, samples: s })
    while (k.isReady(st)) { k.decode(st); if (k.getResult(st).keyword) { woke = true; k.reset(st) } }
  }
  return { speech: ear.vad.isDetected(), woke }
}
/** What makes a voice different from others, as a row of numbers. The sound cannot be made again from it. */
function print(job: Job) {
  prints ??= new SpeakerEmbeddingExtractor({ model: join(job.dir, 'voice.onnx'), numThreads: 2, provider: 'cpu' })
  const st = prints.createStream()
  st.acceptWaveform({ sampleRate: RATE, samples: samples(job.pcm!) })
  st.inputFinished()
  const v = [...prints.compute(st, false)], size = Math.hypot(...v) || 1
  return { print: v.map((x) => x / size) }
}
port.on('message', ({ data: job }: { data: Job }) => {
  try {
    if (job.do === 'forget') ears.delete(job.stream!)
    port.postMessage({ id: job.id, ...(job.do === 'piece' ? piece(job) : job.do === 'print' ? print(job) : {}) })
  } catch (e) { spotter = null; ears.clear(); port.postMessage({ id: job.id, error: e instanceof Error ? e.message : String(e) }) }
})
