// Listens for speech, for the wake word and for whose voice it is. It runs in its own process, so that a problem in it can never stop the app.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { KeywordSpotter, OnlineRecognizer, SpeakerEmbeddingExtractor, Vad } from 'sherpa-onnx-node'

interface Job { id: number; dir: string; do: 'piece' | 'print' | 'sounds' | 'forget'; stream?: string; pcm?: ArrayBuffer; words?: string }
const port = process.parentPort, RATE = 16_000, SHIFT = 1360
/** Every microphone that is open has its own memory of what came before. */
const ears = new Map<string, { vad: Vad; kws: ReturnType<KeywordSpotter['createStream']> | null; /** The same again, a little shifted, while somebody speaks. */ also: ReturnType<KeywordSpotter['createStream']> | null; words: string; still: number; /** The word that was heard last, and how much sound ago. */ hit: { word: string; ago: number }; /** How much was heard since somebody began to speak. */ run: number; last: Float32Array[] }>()
/** One for the name alone and one that also knows the words to stop. Loading one takes a moment, so both are kept. */
const spotters = new Map<string, KeywordSpotter>()
let prints: SpeakerEmbeddingExtractor | null = null

const samples = (pcm: ArrayBuffer) => Float32Array.from(new Int16Array(pcm), (v) => v / 32768)
function piece(job: Job) {
  const at = (f: string) => join(job.dir, f)
  let ear = ears.get(job.stream!)
  if (!ear) ears.set(job.stream!, ear = { vad: new Vad({ sileroVad: { model: at('speech.onnx'), threshold: 0.4, minSpeechDuration: 0.1, minSilenceDuration: 0.1, windowSize: 512, maxSpeechDuration: 60 }, sampleRate: RATE, numThreads: 1, provider: 'cpu' }, 20), kws: null, also: null, words: '', still: 0, hit: { word: '', ago: 0 }, run: 0, last: [] })
  const s = samples(job.pcm!)
  ear.vad.acceptWaveform(s)
  while (!ear.vad.isEmpty()) ear.vad.pop()
  const on = ear.vad.isDetected(), begins = on && ear.still > RATE / 2
  ear.still = on ? 0 : ear.still + s.length
  ear.run = begins ? s.length : ear.run + s.length
  let woke = false, bare = false, stop = ''
  // Nobody speaks, so there is no name to look for. What was heard just before is kept for when somebody begins.
  if (!job.words || (!on && ear.still > RATE * 0.7)) ear.kws = ear.also = null
  else {
    let k = spotters.get(job.words)
    if (!k) {
      if (spotters.size > 2) { spotters.clear(); for (const e of ears.values()) e.kws = e.also = null }
      // The engine only takes the words from a file.
      writeFileSync(at('wake.txt'), job.words, { mode: 0o600 })
      spotters.set(job.words, k = new KeywordSpotter({ featConfig: { sampleRate: RATE, featureDim: 80 }, modelConfig: { transducer: { encoder: at('wake-encoder.onnx'), decoder: at('wake-decoder.onnx'), joiner: at('wake-joiner.onnx') }, tokens: at('wake-tokens.txt'), numThreads: 1, provider: 'cpu' }, /* With 4, "stop" over a spoken answer was missed one time in six. With 12 it is one in forty, for the same work. */ maxActivePaths: 12, numTrailingBlanks: 1, keywordsScore: 1, keywordsThreshold: 0.25, keywordsFile: at('wake.txt') }))
    }
    if (ear.words !== job.words) { ear.kws = ear.also = null; ear.words = job.words }
    // After a longer silence the engine misses about one name in four. It hears every one when it starts fresh, with a little of the silence before.
    if (begins) ear.kws = null
    const fresh = !ear.kws, st = ear.kws ?? (ear.kws = k.createStream())
    if (begins) {
      for (const p of ear.last) st.acceptWaveform({ sampleRate: RATE, samples: p })
      // The engine reads in blocks, and misses about one name in ten when a block ends at an unlucky moment. A second reading starts at another moment.
      ear.also = k.createStream()
      const lead = Float32Array.from(ear.last.flatMap((p) => [...p])); ear.also.acceptWaveform({ sampleRate: RATE, samples: lead.subarray(Math.min(lead.length, SHIFT)) })
    } else if (fresh || ear.still > RATE) ear.also = null
    const heard = new Set<string>()
    for (const one of [st, ear.also]) {
      if (!one) continue
      one.acceptWaveform({ sampleRate: RATE, samples: s })
      while (k.isReady(one)) { k.decode(one); const word = k.getResult(one).keyword; if (word) { heard.add(word); k.reset(one) } }
    }
    ear.hit.ago += s.length
    // Both readings hear the same word, but not always in the same piece.
    for (const word of heard) { if (word === ear.hit.word && ear.hit.ago < RATE * 0.6) continue; ear.hit = { word, ago: 0 }; if (word === 'WAKE') woke = true; else if (word === 'NAME') bare = ear.run < RATE * 2.5 || /* A film or a fan that never pauses */ ear.run > RATE * 8; else stop = word }
  }
  ear.last.push(s)
  while (ear.last.reduce((n, p) => n + p.length, 0) > RATE * 0.65) ear.last.shift()
  return { speech: on, woke, bare: bare && !woke, stop }
}
/** The sounds of a short recording as the same model hears them, to learn how somebody says the name. */
function sounds(job: Job) {
  const at = (f: string) => join(job.dir, f), r = new OnlineRecognizer({ featConfig: { sampleRate: RATE, featureDim: 80 }, modelConfig: { transducer: { encoder: at('wake-encoder.onnx'), decoder: at('wake-decoder.onnx'), joiner: at('wake-joiner.onnx') }, tokens: at('wake-tokens.txt'), numThreads: 1, provider: 'cpu' }, decodingMethod: 'modified_beam_search', maxActivePaths: 8 }), st = r.createStream()
  st.acceptWaveform({ sampleRate: RATE, samples: samples(job.pcm!) }); st.acceptWaveform({ sampleRate: RATE, samples: new Float32Array(RATE) })
  while (r.isReady(st)) r.decode(st)
  return { sounds: r.getResult(st).tokens ?? [] }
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
    port.postMessage({ id: job.id, ...(job.do === 'piece' ? piece(job) : job.do === 'print' ? print(job) : job.do === 'sounds' ? sounds(job) : {}) })
  } catch (e) { spotters.clear(); ears.clear(); port.postMessage({ id: job.id, error: e instanceof Error ? e.message : String(e) }) }
})
