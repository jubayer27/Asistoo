import { spawn } from 'node:child_process'
import { existsSync, statfsSync } from 'node:fs'
import { homedir, totalmem } from 'node:os'
import { join } from 'node:path'
import type { LocalAi } from '@shared/setup'
import { fits, OLLAMA, type Ai } from './ai'

/** Models this app has been tried with. Sizes are what Ollama downloads. */
export const CHOICES = [
  { name: 'qwen3.5:0.8b', bytes: 1_322_069_277, about: 'For computers with little memory. Sorts email, but writes poorly.' },
  { name: 'qwen3.5:2b', bytes: 2_683_396_812, about: 'For 8 GB of memory. Fine for sorting and short replies.' },
  { name: 'qwen3.5:4b', bytes: 3_324_173_934, about: 'For 16 GB of memory. Good replies and commands.' },
  { name: 'qwen3.5:9b', bytes: 6_594_474_711, about: 'For 24 GB of memory or more. Better writing, but slower.' }
]
export interface Host { find(): string | null; start(path: string): void; free(): number }

/** Ollama as installed on this computer. Programs are only looked for in their usual places. */
export const thisHost = (open: (app: string) => unknown): Host => ({
  find() {
    const local = process.env.LOCALAPPDATA ?? ''
    const places = process.platform === 'darwin' ? ['/Applications/Ollama.app', join(homedir(), 'Applications/Ollama.app'), '/opt/homebrew/bin/ollama', '/usr/local/bin/ollama']
      : process.platform === 'win32' ? (local ? [join(local, 'Programs', 'Ollama', 'ollama app.exe')] : []) : ['/usr/local/bin/ollama', '/usr/bin/ollama']
    return places.find((p) => existsSync(p)) ?? null
  },
  start(path) { if (/\.(app|exe)$/.test(path)) open(path); else spawn(path, ['serve'], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref() },
  free() { const s = statfsSync(homedir()); return s.bavail * s.bsize }
})

/** Finds Ollama, starts it and downloads a model through it, each only when the user asks. */
export class LocalModels {
  private job: { name: string; percent: number; note: string; stop: AbortController } | null = null
  private error = ''
  constructor(private ai: Ai, private host: Host, private pick: (setting: string) => void, private changed: () => void, private url = OLLAMA, private memory = totalmem()) {}

  async state(): Promise<LocalAi> {
    const s = await this.ai.status(), best = CHOICES.filter((m) => fits(m.bytes, this.memory)).at(-1) ?? CHOICES[0]!
    return {
      running: s.running, installed: s.running || !!this.host.find(), model: s.model, off: s.setting === 'off', error: this.error,
      models: CHOICES.map((m) => ({ name: m.name, about: m.about, mb: Math.round(m.bytes / 1e6), ready: s.models.includes(m.name), recommended: m === best })),
      download: this.job && { name: this.job.name, percent: this.job.percent, note: this.job.note }
    }
  }
  start() {
    const path = this.host.find()
    if (!path) throw new Error('Ollama was not found on this computer. Install it first.')
    this.host.start(path)
  }
  async download(name: string) {
    const m = CHOICES.find((x) => x.name === name)
    if (!m) throw new Error('Choose a model from the list')
    if (this.job) throw new Error('A download is already running')
    if (this.host.free() < m.bytes + 2_000_000_000) throw new Error(`There is not enough free space. This model needs ${(m.bytes / 1e9).toFixed(1)} GB, and some room to spare.`)
    const job = this.job = { name, percent: 0, note: 'Starting', stop: new AbortController() }, parts = new Map<string, number>()
    this.error = ''
    this.changed()
    let done = false
    const line = (text: string) => {
      if (!text.trim()) return
      const j = JSON.parse(text) as { status?: string; error?: string; digest?: string; completed?: number }
      if (j.error) throw new Error(j.error)
      if (j.status === 'success') done = true
      if (j.digest && j.completed) parts.set(j.digest, j.completed)
      const percent = Math.min(99, Math.floor(([...parts.values()].reduce((a, b) => a + b, 0) / m.bytes) * 100)), note = j.digest ? 'Downloading' : j.status?.startsWith('verifying') ? 'Checking the files' : job.note
      if (percent > job.percent || note !== job.note) { job.percent = Math.max(percent, job.percent); job.note = note; this.changed() }
    }
    try {
      const r = await fetch(`${this.url}/api/pull`, { method: 'POST', signal: job.stop.signal, body: JSON.stringify({ model: name, stream: true }) })
      if (!r.ok || !r.body) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `Ollama answered with ${r.status}`)
      const text = new TextDecoder()
      let rest = ''
      for await (const chunk of r.body) { const lines = (rest + text.decode(chunk, { stream: true })).split('\n'); rest = lines.pop()!; lines.forEach(line) }
      line(rest)
      if (!done) throw new Error('terminated')
      // Use what was just chosen, unless the automatic choice already does.
      if ((await this.ai.status()).model !== name) this.pick(name)
    } catch (e) {
      const why = (e as Error).message
      if (!job.stop.signal.aborted) this.error = /fetch failed|terminated/i.test(why) ? 'The download stopped. Check that Ollama is running and that you are online, then try again. It continues where it stopped.'
        : /no such host|dial tcp|timeout|lookup/i.test(why) ? 'Ollama could not reach the internet. Check your connection and try again.' : /newer version/i.test(why) ? 'This model needs a newer version of Ollama. Update Ollama and try again.' : `Ollama reported: ${why}`
    } finally { this.job = null; this.changed() }
  }
  cancel() { this.job?.stop.abort() }
}
