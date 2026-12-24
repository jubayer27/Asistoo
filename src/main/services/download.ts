import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

export interface Remote { url: string; to: string; bytes: number; sha: string }
/** Makes sure there is room, and removes what an earlier download left behind. */
export function prepare(dir: string, bytes: number) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  for (const f of readdirSync(dir)) if (f.endsWith('.part')) rmSync(`${dir}/${f}`, { force: true })
  const space = statfsSync(dir)
  if (space.bavail * space.bsize < bytes + 500_000_000) throw new Error(`There is not enough free space. This needs ${Math.round(bytes / 1e6)} MB.`)
}
/** Downloads one file and keeps it only when its size and checksum are the expected ones. */
export async function getFile(f: Remote, signal: AbortSignal, progress: (bytes: number) => void) {
  const part = `${f.to}.part`
  mkdirSync(dirname(f.to), { recursive: true, mode: 0o700 })
  try {
    const r = await fetch(f.url, { signal, headers: { 'User-Agent': 'Mozilla/5.0' } })
    if (!r.ok || !r.body) throw new Error(`The download did not start (${r.status})`)
    const out = createWriteStream(part, { mode: 0o600 }), hash = createHash('sha256')
    let got = 0
    const broken = new Promise<never>((_, no) => out.on('error', no))
    broken.catch(() => {})
    try {
      for await (const chunk of r.body) {
        got += chunk.length
        if (got > f.bytes) throw new Error('The downloaded file is not the expected one')
        hash.update(chunk)
        if (!out.write(chunk)) await Promise.race([new Promise((ok) => out.once('drain', ok)), broken])
        progress(chunk.length)
      }
      // Windows does not let go of a file that is still open, so it has to be closed before it is renamed or removed.
    } finally { if (!out.closed) await new Promise<void>((ok) => { out.once('close', ok); out.end() }) }
    if (out.errored) throw out.errored
    if (got !== f.bytes || hash.digest('hex') !== f.sha) throw new Error('The downloaded file is damaged or not the expected one. Try again.')
    renameSync(part, f.to)
  } catch (e) { rmSync(part, { force: true }); throw e }
}
export const reason = (e: unknown) => /fetch failed|terminated|network/i.test((e as Error).message) ? 'The download stopped. Check your internet connection and try again.' : (e as Error).message

export interface PackFile { name: string; bytes: number; sha: string; url?: string }
/** A set of files that belong together, with the state of their download. */
export class Pack {
  private job: { percent: number; stop: AbortController } | null = null
  private error = ''
  constructor(readonly dir: string, private source: string, private files: PackFile[], private changed: () => void) {}
  private has(f: PackFile) { const p = join(this.dir, f.name); return existsSync(p) && statSync(p).size === f.bytes }
  ready() { return this.files.every((f) => this.has(f)) }
  state() { return { mb: Math.round(this.files.reduce((n, f) => n + f.bytes, 0) / 1e6), ready: this.ready(), percent: this.job ? this.job.percent : null, error: this.error } }
  async download() {
    if (this.job) throw new Error('A download is already running')
    if (this.ready()) return
    const left = this.files.filter((f) => !this.has(f)), size = left.reduce((n, f) => n + f.bytes, 0)
    prepare(this.dir, size)
    const job = this.job = { percent: 0, stop: new AbortController() }
    let got = 0
    this.error = ''
    this.changed()
    try {
      for (const f of left) await getFile({ url: f.url ?? `${this.source}/${f.name}`, to: join(this.dir, f.name), bytes: f.bytes, sha: f.sha }, job.stop.signal, (n) => { got += n; const p = Math.floor((got / size) * 100); if (p > job.percent) { job.percent = p; this.changed() } })
    } catch (e) { if (!job.stop.signal.aborted) this.error = reason(e) } finally { this.job = null; this.changed() }
  }
  cancel() { this.job?.stop.abort() }
  remove() { this.cancel(); rmSync(this.dir, { recursive: true, force: true }) }
}
