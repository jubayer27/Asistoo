import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { copyFile, cp, mkdir, readdir, realpath, rename, stat, writeFile, constants } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'
import { freeName, KINDS, SORTED, type AttachTo, type Attachment, type Query } from '@shared/files'
import type { Db } from '../db/open'

const run = promisify(execFile)
export type Moved = [from: string, to: string][]
interface Found { path: string; size: number; at: number; made: number }
/** What a name cannot have. Windows is stricter. */
const BAD = process.platform === 'win32' ? /[/:\\\0<>"|?*]/g : /[/:\\\0]/g
const HALF = /\.(?:crdownload|download|part|partial|tmp)$/i
/** Folders that are one thing, such as an app or a project of a video editor. */
const WHOLE = /\.(?:app|photoslibrary|bundle|fcpbundle|imovielibrary|logicx|band|xcodeproj|framework|pages|numbers|key)$/i

/** The user's own files. It never looks into system folders, never replaces a file and never deletes one for good. */
export class Files {
  /** What was talked about last, for "move it to the desktop". */
  last: string[] = []
  constructor(private db: Db, private bin: (paths: string[]) => Promise<{ from: string; to: string; problem?: string }[]>, private home = homedir(), private now: () => Date = () => new Date(), private spotlight = process.platform === 'darwin') {}
  remember(l: string[]) { this.last = l.slice(0, 200) }
  folder(name: string): string { return name === 'home' ? this.home : join(this.home, name.charAt(0).toUpperCase() + name.slice(1)) }
  short(path: string) { const r = relative(this.home, dirname(path)); return r ? r.split(sep).slice(0, 3).join(', ') : 'your home folder' }

  /** Only what is really inside the user's folder, whatever a link says. */
  private async own(path: string): Promise<string> {
    const real = await realpath(path).catch(() => { throw new Error(`${basename(path)} is no longer there`) }), home = await realpath(this.home), r = relative(home, real), first = r.split(sep)[0]!
    if (!r || r.startsWith('..') || first === 'Library' || first.startsWith('.') || r.split(sep).length === 1 && /^(?:Desktop|Documents|Downloads|Movies|Music|Pictures|Public|Applications|Sites)$/.test(r)) throw new Error('I only change files in your own folders')
    return real
  }
  private async look(dir: string, deep: number, room = { left: 20_000 }): Promise<Found[]> {
    const out: Found[] = []
    for (const f of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (f.name.startsWith('.') || room.left-- <= 0) continue
      const path = join(dir, f.name)
      if (f.isDirectory() && !WHOLE.test(f.name)) { if (deep > 0 && !/^(?:node_modules|Library)$/.test(f.name)) out.push(...await this.look(path, deep - 1, room)) }
      else if (f.isFile()) { const s = await stat(path).catch(() => null); if (s) out.push({ path, size: s.size, at: s.mtimeMs, made: s.birthtimeMs || s.mtimeMs }) }
    }
    return out
  }
  private async stats(paths: string[]): Promise<Found[]> { return (await Promise.all(paths.map(async (path) => { const s = await stat(path).catch(() => null); return s && { path, size: s.size, at: s.mtimeMs, made: s.birthtimeMs || s.mtimeMs } }))).filter((x) => !!x) }
  /** Newest first. */
  async find(q: Query): Promise<string[]> {
    const words = q.name.toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => w && !/^(?:the|my|a|an|of|for|and|file|files)$/.test(w)).slice(0, 6), ends = KINDS[q.kind], since = q.days ? this.now().getTime() - q.days * 86_400_000 : 0, root = q.folder ? this.folder(q.folder) : this.home
    if (!words.length && !ends && !q.days && !q.folder) return []
    const fits = (f: Found) => (!ends || ends.includes(extname(f.path).slice(1).toLowerCase())) && (!since || Math.max(f.at, f.made) >= since)
    let hits: Found[] = []
    if (this.spotlight && words.length) {
      // The words are letters and digits only, so they cannot change the search itself.
      const name = words.map((w) => `kMDItemFSName == "*${w}*"cd`).join(' && '), text = words.map((w) => `kMDItemTextContent == "${w}*"cd`).join(' && ')
      const raw = await run('/usr/bin/mdfind', ['-onlyin', root, q.inside ? `(${name}) || (${text})` : name], { timeout: 10_000, maxBuffer: 16e6 }).then((r) => r.stdout, () => '')
      hits = (await this.stats(raw.split('\n').filter((f) => f && !f.startsWith(join(this.home, 'Library')) && !/\/(?:node_modules|\.[^/]+)\//.test(f)).slice(0, 2000))).filter(fits)
    }
    // Where the search of the system knows nothing, the usual folders are looked through.
    if (!hits.length) {
      const all = (await Promise.all((q.folder ? [root] : ['desktop', 'documents', 'downloads', 'pictures', 'movies', 'music'].map((n) => this.folder(n))).map((d) => this.look(d, q.folder ? 3 : 5)))).flat()
      hits = all.filter((f) => fits(f) && words.every((w) => basename(f.path).toLowerCase().includes(w)))
    }
    return hits.sort((a, b) => Math.max(b.at, b.made) - Math.max(a.at, a.made)).slice(0, 200).map((f) => f.path)
  }

  /** Moves without ever replacing something, also from one disk to another. */
  private async put(from: string, to: string, known = from) {
    if (existsSync(to)) throw new Error(`There is already something called ${basename(to)}`)
    try { await rename(from, to) } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e; await cp(from, to, { recursive: true, errorOnExist: true, force: false }); await this.bin([from]) }
    // The same file can have been attached through a link or a short Windows name.
    this.db.prepare('UPDATE attachments SET path = ?, name = ? WHERE path IN (?, ?)').run(to, basename(to), from, known)
  }
  async place(to: string): Promise<string> {
    if (/^(?:downloads|documents|desktop|pictures|movies|music|home)$/.test(to)) return this.folder(to)
    const l: string[] = []
    const dirs = async (d: string, deep: number) => { for (const f of await readdir(d, { withFileTypes: true }).catch(() => [])) if (f.isDirectory() && !f.name.startsWith('.') && !WHOLE.test(f.name) && !/^(?:node_modules|Library)$/.test(f.name)) { const p = join(d, f.name); if (f.name.toLowerCase() === to.toLowerCase()) l.push(p); if (deep) await dirs(p, deep - 1) } }
    await dirs(this.home, 3)
    if (!l.length) throw new Error(`I could not find a folder called ${to}. Say "make a folder called ${to}"`)
    return l.sort((a, b) => a.length - b.length)[0]!
  }
  async move(files: string[], dir: string): Promise<Moved> {
    const done: Moved = []
    for (const f of files) { const from = await this.own(f), to = join(dir, freeName(basename(from), (n) => existsSync(join(dir, n)))); if (dirname(from) === dir) continue; await this.put(from, to, f); done.push([from, to]) }
    this.remember(done.map((x) => x[1])); return done
  }
  async copy(files: string[], dir: string): Promise<string[]> {
    const out: string[] = []
    for (const f of files) { const from = await this.own(f), to = join(dir, freeName(basename(from), (n) => existsSync(join(dir, n)))); await cp(from, to, { recursive: true, errorOnExist: true, force: false }); out.push(to) }
    this.remember(out); return out
  }
  async rename(file: string, name: string): Promise<Moved> {
    const from = await this.own(file), end = extname(from), clean = name.trim().replace(BAD, '-').replace(/^\.+/, '').slice(0, 200)
    if (!clean) throw new Error('What should the new name be?')
    // The ending says what kind of file it is, so it stays.
    const to = join(dirname(from), end && extname(clean).toLowerCase() !== end.toLowerCase() ? clean + end : clean)
    if (to === from) throw new Error('It already has that name')
    // Only big and small letters change: for the disk that is the same name.
    if (to.toLowerCase() === from.toLowerCase()) { await rename(from, to); this.db.prepare('UPDATE attachments SET path = ?, name = ? WHERE path IN (?, ?)').run(to, basename(to), from, file) } else await this.put(from, to, file)
    this.remember([to]); return [[from, to]]
  }
  async make(name: string, where: string): Promise<string> {
    const clean = name.trim().replace(BAD, '-').replace(/^\.+/, '').slice(0, 200), dir = join(await this.place(where), clean)
    if (!clean) throw new Error('What should the folder be called?')
    if (existsSync(dir)) throw new Error(`There is already something called ${clean}`)
    await mkdir(dir); this.remember([dir]); return dir
  }
  async toBin(files: string[]): Promise<Moved> {
    const own = await Promise.all(files.map((f) => this.own(f))), r = await this.bin(own), bad = r.filter((x) => !x.to)
    if (bad.length === r.length) throw new Error(bad[0]?.problem || 'That could not be moved to the bin')
    this.remember([])
    return r.filter((x) => x.to).map((x) => [x.from, x.to])
  }
  /** Puts everything back where it was. What cannot go back stays where it is. */
  async back(l: Moved): Promise<string> {
    let left = 0
    for (const [from, to] of [...l].reverse()) { try { if (!existsSync(to)) throw new Error(); await mkdir(dirname(from), { recursive: true }); await this.put(to, join(dirname(from), freeName(basename(from), (n) => existsSync(join(dirname(from), n))))) } catch { left++ } }
    return left ? `${left} ${left === 1 ? 'file' : 'files'} could not be put back` : ''
  }

  /** Where loose files would go, by kind. */
  async sorting(folder: string): Promise<{ groups: [string, string[]][]; count: number }> {
    const dir = this.folder(folder), l = (await this.look(dir, 0)).filter((f) => !HALF.test(f.path)), groups = new Map<string, string[]>()
    for (const f of l) { const kind = SORTED.find(([, ends]) => ends.includes(extname(f.path).slice(1).toLowerCase()))?.[0]; if (kind) groups.set(kind, [...groups.get(kind) ?? [], f.path]) }
    return { groups: [...groups].sort((a, b) => b[1].length - a[1].length), count: [...groups.values()].reduce((n, x) => n + x.length, 0) }
  }
  async sort(folder: string, groups: [string, string[]][]): Promise<Moved> {
    const done: Moved = []
    for (const [kind, files] of groups) { const dir = join(this.folder(folder), kind); await mkdir(dir, { recursive: true }); for (const f of files) if (existsSync(f)) done.push(...await this.move([f], dir)) }
    this.remember([]); return done
  }
  private async mark(path: string): Promise<string> { const h = createHash('sha256'); for await (const c of createReadStream(path)) h.update(c as Buffer); return h.digest('hex') }
  /** What nobody is likely to miss: exact copies, installers that did their work, and old screenshots. */
  async junk(folder: string): Promise<{ copies: Found[]; installers: Found[]; screenshots: Found[]; all: Found[]; bytes: number }> {
    const dirs = folder ? [this.folder(folder)] : [this.folder('downloads'), this.folder('desktop')], l = (await Promise.all(dirs.map((d) => this.look(d, folder ? 1 : 0)))).flat().filter((f) => !HALF.test(f.path)), old = (f: Found, days: number) => this.now().getTime() - Math.max(f.at, f.made) > days * 86_400_000
    const same = new Map<number, Found[]>(), copies: Found[] = []
    for (const f of l) if (f.size > 0) same.set(f.size, [...same.get(f.size) ?? [], f])
    let read = 0
    for (const group of same.values()) {
      if (group.length < 2 || (read += group.reduce((n, f) => n + f.size, 0)) > 6e9) continue
      const by = new Map<string, Found[]>()
      for (const f of group) { const k = await this.mark(f.path).catch(() => f.path); by.set(k, [...by.get(k) ?? [], f]) }
      // The oldest stays, or the one with the plain name.
      for (const x of by.values()) copies.push(...x.sort((a, b) => +/(?: \(\d+\)| \d+| copy)\.[^.]+$/i.test(a.path) - +/(?: \(\d+\)| \d+| copy)\.[^.]+$/i.test(b.path) || a.made - b.made).slice(1))
    }
    const gone = new Set(copies.map((f) => f.path)), rest = l.filter((f) => !gone.has(f.path))
    const installers = rest.filter((f) => /\.(?:dmg|pkg)$/i.test(f.path) && old(f, 7)), screenshots = rest.filter((f) => /^(?:screenshot|screen shot|bildschirmfoto)\b.*\.(?:png|jpe?g)$/i.test(basename(f.path)) && old(f, 30)), all = [...copies, ...installers, ...screenshots]
    return { copies, installers, screenshots, all, bytes: all.reduce((n, f) => n + f.size, 0) }
  }
  async big(folder: string): Promise<Found[]> {
    return (await Promise.all((folder ? [folder] : ['downloads', 'desktop', 'documents', 'movies', 'pictures', 'music']).map((d) => this.look(this.folder(d), 6)))).flat().sort((a, b) => b.size - a.size).slice(0, 8)
  }
  /** A new file beside the old one, which stays as it is. */
  async beside(file: string, text: string): Promise<string> {
    const from = await this.own(file), end = extname(from).toLowerCase(), base = basename(from, extname(from)), word = /^\.(?:docx?|rtf|odt|pages|pdf)$/.test(end) && process.platform === 'darwin', dir = dirname(from)
    const name = freeName(`${base} rewritten${word ? '.docx' : /^\.(?:md|txt)$/.test(end) ? end : '.txt'}`, (n) => existsSync(join(dir, n))), to = join(dir, name)
    if (word) { const p = run('/usr/bin/textutil', ['-convert', 'docx', '-stdin', '-format', 'txt', '-inputencoding', 'UTF-8', '-output', to], { timeout: 30_000 }); p.child.stdin!.end(text); await p } else await writeFile(to, text, { flag: 'wx' })
    this.remember([to]); return to
  }
  /** For a file that another part of the app hands over. */
  async keep(path: string, dir: string) { const to = join(dir, freeName(basename(path), (n) => existsSync(join(dir, n)))); await copyFile(path, to, constants.COPYFILE_EXCL); return to }

  // Files that belong to a task, a meeting, a note or a person. Only where they are is kept, not what is in them.
  private row(id: unknown) { const r = this.db.prepare('SELECT * FROM attachments WHERE id = ?').get(z.string().min(1).max(64).parse(id)) as { id: string; name: string; path: string } | undefined; if (!r) throw new Error('That file is no longer attached'); return r }
  attached(kind: AttachTo, ref: string): (Attachment & { path: string })[] { return (this.db.prepare('SELECT id, name, path FROM attachments WHERE kind = ? AND ref = ? ORDER BY created_at, rowid').all(kind, ref) as { id: string; name: string; path: string }[]).map((r) => ({ ...r, missing: !existsSync(r.path) })) }
  attach(kind: AttachTo, ref: string, paths: string[]): string[] {
    const have = new Set(this.attached(kind, ref).map((a) => a.path))
    return paths.filter((p) => !have.has(p)).map((p) => { const id = randomUUID(); this.db.prepare('INSERT INTO attachments (id, kind, ref, name, path, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, kind, ref, basename(p), p, this.now().toISOString()); return id })
  }
  detach(ids: string[]) { for (const id of ids) this.db.prepare('DELETE FROM attachments WHERE id = ?').run(id) }
  path(id: unknown): string { const r = this.row(id); if (!existsSync(r.path)) throw new Error(`${r.name} was moved or deleted`); return r.path }
}
