// Speech recognition runs in its own process, so that a problem in it can never stop the app.
import { initWhisper, type WhisperContext } from '@fugood/whisper.node'

interface Job { id: number; file: string; pcm?: ArrayBuffer; language?: string; prompt?: string; times?: boolean }
/** The accurate model and the quick one stay loaded next to each other. */
const models = new Map<string, Promise<WhisperContext>>()
let line: Promise<void> = Promise.resolve()
const port = process.parentPort

/** The first use of a model is much slower than the next ones, so that happens here, with silence. */
const load = async (file: string) => { const w = await initWhisper({ filePath: file, useGpu: true, useFlashAttn: true }); await w.transcribeData(new ArrayBuffer(32_000), { language: 'en', temperature: 0 }).promise; return w }
port.on('message', ({ data: job }: { data: Job }) => {
  line = line.then(async () => {
    try {
      if (!models.has(job.file)) models.set(job.file, load(job.file))
      const w = await models.get(job.file)!
      const r = job.pcm ? await w.transcribeData(job.pcm, { language: job.language, prompt: job.prompt, temperature: 0 }).promise : null
      port.postMessage({ id: job.id, text: r?.result ?? '', language: r?.language ?? '', ...(job.times && { cues: (r?.segments ?? []).map((s) => ({ from: s.t0 / 1000, to: s.t1 / 1000, text: s.text })) }) })
    } catch (e) { models.delete(job.file); port.postMessage({ id: job.id, error: e instanceof Error ? e.message : String(e) }) }
  })
})
