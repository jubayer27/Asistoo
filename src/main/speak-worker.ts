// The natural voice runs in its own process, so that a problem in it can never stop the app.
import { readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { threads } from '@shared/power'
import { OfflineTts } from 'sherpa-onnx-node'
import { pronouncer } from './services/pronounce'

interface Job { id: number; dir: string; text: string; sid: number; british: boolean; speed: number }
const port = process.parentPort, say = new Map<string, (text: string) => string>()
let voice: Promise<OfflineTts> | null = null
let line: Promise<void> = Promise.resolve()

port.on('message', ({ data: job }: { data: Job }) => {
  line = line.then(async () => {
    try {
      const at = (f: string) => join(job.dir, f), lexicon = at(`lexicon-${job.british ? 'gb' : 'us'}-en.txt`)
      voice ??= OfflineTts.createAsync({ model: { kokoro: { model: at('model.onnx'), voices: at('voices.bin'), tokens: at('tokens.txt'), lexicon }, numThreads: threads(availableParallelism()), provider: 'cpu' }, maxNumSentences: 1 })
      const v = await voice
      if (!say.has(lexicon)) say.set(lexicon, pronouncer(readFileSync(lexicon, 'utf8'), readFileSync(at('tokens.txt'), 'utf8').split('\n').map((l) => l[0] ?? '').join('')))
      const sounds = job.text ? say.get(lexicon)!(job.text) : ''
      if (!/\p{L}/u.test(sounds)) return port.postMessage({ id: job.id, audio: null })
      // Electron does not accept memory that belongs to the engine, so the sound is copied.
      const r = await v.generateAsync({ text: '', enableExternalBuffer: false, generationConfig: { sid: job.sid, speed: job.speed, silenceScale: 0.2, phonemeCodepoints: [[...sounds].map((c) => c.codePointAt(0)!)] } })
      port.postMessage({ id: job.id, audio: new Float32Array(r.samples).buffer, rate: r.sampleRate })
    } catch (e) { voice = null; port.postMessage({ id: job.id, error: e instanceof Error ? e.message : String(e) }) }
  })
})
