import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { open, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'
import { named, quick, readWhen, type Ref } from '@shared/assistant'
import { addDays, dayLabel, toDay } from '@shared/dates'
import { speaking } from '@shared/content'
import { partsIn, srt, type Cue, type ProjectDetail } from '@shared/more'
import { askFor, chatIn, listed, paperIn, samePaper } from '@shared/papers'
import { standing, weightIn, type Work } from '@shared/study'
import type { Parts, Plan } from './assistant'
import { material, planned } from './study'

type Args = Record<string, unknown>
const run = promisify(execFile)
const some = (what: string) => z.coerce.string().trim().min(1, what).max(20_000), text = z.coerce.string().trim().max(20_000)
const quoted = (s: string) => `"${s.length > 90 ? `${s.slice(0, 88)}…` : s}"`, cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const VIDEO = /\.(?:mp4|mov|m4v|m4a|mp3|wav|aac|aiff?)$/i

export interface ExtrasHost {
  one<T>(list: T[], label: (x: T) => string, what: string): T
  card(who: unknown): { person: { id: string; name: string; phone: string }; card: { id: string } }
  facts(r: Ref): string
  files(raw: Args): Promise<string[]>
  signal(): AbortSignal
  now(): Date
  tell(f: () => string | Promise<string>): Plan
  task(said: string): Promise<Plan>
}

/** Takes the sound out of a video and writes down what is said, with times. Everything stays on this computer. */
export async function subtitles(file: string, write: (pcm: ArrayBuffer, language?: string) => Promise<{ language: string; cues: Cue[] }>, signal: AbortSignal, wav?: string): Promise<Cue[]> {
  if (!wav && process.platform !== 'darwin') throw new Error('Subtitles work only on a Mac for now')
  if (!VIDEO.test(file)) throw new Error('I can make subtitles for MP4, MOV, M4A, MP3 and WAV files')
  const dir = mkdtempSync(join(tmpdir(), 'asistoo-sound-')), sound = wav ?? join(dir, 'a.wav')
  try {
    if (!wav) await run('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', '--', file, sound].filter((x) => x !== '--'), { timeout: 600_000, signal }).catch(() => { signal.throwIfAborted(); throw new Error('I found no sound in that file that I can read') })
    const f = await open(sound), size = (await stat(sound)).size, head = Buffer.alloc(65_536), out: Cue[] = []
    try {
      await f.read(head, 0, head.length, 0)
      const at = head.indexOf('data') + 8, step = 32_000 * 60
      if (at < 8) throw new Error('I found no sound in that file that I can read')
      if (size - at > 32_000 * 3 * 3600) throw new Error('That is longer than three hours. Cut it into parts first')
      let language: string | undefined
      for (let from = at; from < size - 3200;) {
        signal.throwIfAborted()
        const b = Buffer.alloc(Math.min(step, size - from) & ~1)
        await f.read(b, 0, b.length, from)
        let end = b.length
        // Cut where it is quietest near the end, so that no word is split.
        if (from + end < size) { let best = Infinity; for (let i = b.length - 32_000 * 12; i + 6400 <= b.length; i += 3200) { let n = 0; for (let k = i; k < i + 6400; k += 8) n += Math.abs(b.readInt16LE(k)); if (n < best) { best = n; end = i + 3200 } } }
        let loud = 0
        for (let k = 0; k < end; k += 64) loud += Math.abs(b.readInt16LE(k))
        if (loud / (end / 64) > 12) {
          const pcm = b.buffer.slice(b.byteOffset, b.byteOffset + end) as ArrayBuffer, r = await write(pcm, language), base = (from - at) / 32_000
          if (!language && r.cues.length) language = r.language || undefined
          out.push(...r.cues.map((c) => ({ from: base + c.from, to: base + Math.min(c.to, end / 32_000), text: c.text })))
        }
        from += end
      }
    } finally { await f.close() }
    if (!out.length) throw new Error('Nobody speaks in that file')
    return out
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
export async function saveSubtitles(file: string, cues: Cue[]): Promise<string> {
  const base = basename(file, extname(file)), dir = dirname(file)
  for (let i = 1; ; i++) { const to = join(dir, `${base}${i > 1 ? ` ${i}` : ''}.srt`); try { await writeFile(to, srt(cues), { flag: 'wx' }); return to } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST' || i > 50) throw new Error('The subtitles could not be saved beside the video') } }
}

/** Papers, WhatsApp, meetings, videos, projects and the phone. */
export class Extras {
  constructor(private p: Parts, private h: ExtrasHost) {}
  static TOOLS = ['papers', 'whatsapp_reply', 'whatsapp_save', 'meeting', 'video', 'project', 'phone', 'study']
  private tell(f: () => string | Promise<string>) { return this.h.tell(f) }
  async plan(tool: string, raw: Args): Promise<Plan> {
    switch (tool) {
      case 'papers': return this.papers(raw)
      case 'whatsapp_reply': return this.reply(raw)
      case 'whatsapp_save': return this.keepChat(raw)
      case 'meeting': return this.meeting(raw)
      case 'video': return this.video(raw)
      case 'project': return this.project(raw)
      case 'study': return this.study(raw)
      default: return this.phone(raw)
    }
  }

  // Papers
  private papers(raw: Args): Plan | Promise<Plan> {
    const { crm } = this.p, what = z.enum(['all', 'who', 'got', 'ask', 'check', 'tick']).catch('all').parse(raw.do)
    if (what === 'all') {
      const paper = text.parse(raw.paper ?? ''), all = crm.papers(), l = paper ? all.filter((x) => x.missing.some((m) => samePaper(paper, m.name))) : all
      return this.tell(() => {
        if (!l.length) return paper ? `Nobody in your pipelines is missing ${/s$/.test(paper) ? 'their' : 'a'} ${paper}.` : 'Everybody has given all their papers.'
        if (paper) return `${l.length === 1 ? 'One person is' : `${l.length} people are`} still missing ${/s$/.test(paper) ? 'their' : 'the'} ${paper}: ${listed(l.slice(0, 12).map((x) => x.name))}${l.length > 12 ? ` and ${l.length - 12} more` : ''}.`
        return `${l.length === 1 ? 'One person is' : `${l.length} people are`} still missing papers. ${l.slice(0, 5).map((x) => `${x.name}: ${x.missing.length > 3 ? `${x.missing.length} papers` : listed(x.missing.map((m) => m.name.toLowerCase()))}`).join('. ')}.${l.length > 5 ? ` And ${l.length - 5} more.` : ''}`
      })
    }
    const { person, card } = this.h.card(raw.person), c = crm.getCard(card.id)!, open = c.checks.filter((k) => !k.done), ref: Ref = { kind: 'card', id: c.id, title: person.name }
    if (what === 'who') return this.tell(() => (!c.checks.length ? `There is no checklist for ${person.name} yet. Open the card to add one.` : !open.length ? `${person.name} has given everything.` : `${person.name} still has to give: ${listed(open.map((k) => k.name.toLowerCase()))}.${c.checks.length > open.length ? ` Already here: ${listed(c.checks.filter((k) => k.done).map((k) => k.name.toLowerCase()))}.` : ''}`))
    if (what === 'ask') {
      if (!open.length) return this.tell(() => `${person.name} has given everything, so there is nothing to ask for.`)
      const body = askFor(person.name, open.map((k) => k.name)), url = crm.contactUrl(person.id, 'whatsapp')
      return { ask: `Open WhatsApp and ask ${person.name} for ${listed(open.map((k) => k.name.toLowerCase()))}`, said: `Opened WhatsApp with a message to ${person.name} about ${open.length === 1 ? 'one missing paper' : `${open.length} missing papers`}. Check it and press send yourself`, run: async () => { await this.p.computer.openUrl(`${url}?text=${encodeURIComponent(body)}`); return { ref } } }
    }
    if (what === 'check') return this.checkFiles(person, c.checks, ref)
    // What came in is ticked. The exact items are kept, so that a yes means what was shown.
    const ids = z.array(z.string().max(64)).max(50).catch([]).parse(raw.ids), says = z.array(z.string().max(200)).max(20).catch([]).parse(typeof raw.papers === 'string' ? [raw.papers] : raw.papers)
    const hits = ids.length ? c.checks.filter((k) => ids.includes(k.id)) : [...new Set(says.flatMap((s) => {
      if (/^(?:all )?(?:documents?|papers?)$/i.test(s)) throw new Error(`Which paper did ${person.name} send? Still missing: ${listed(open.map((k) => k.name.toLowerCase())) || 'nothing'}`)
      const l = c.checks.filter((k) => samePaper(s, k.name)), exact = l.filter((k) => k.name.toLowerCase() === s.toLowerCase())
      if (!l.length) throw new Error(`There is no ${quoted(s)} on the checklist of ${person.name}. On it: ${listed(c.checks.map((k) => k.name.toLowerCase())) || 'nothing yet'}`)
      return exact.length ? exact : [this.h.one(l, (k) => k.name, s)]
    }))]
    const now = hits.filter((k) => !k.done)
    if (!now.length) return this.tell(() => `${cap(listed(hits.map((k) => k.name.toLowerCase())) || 'That')} of ${person.name} was already ticked.`)
    const names = listed(now.map((k) => k.name.toLowerCase())), left = open.length - now.length
    return { args: { do: 'tick', person: person.name, ids: now.map((k) => k.id) }, ask: `Tick ${names} for ${person.name}`, said: `Ticked ${names} for ${person.name}. ${left ? `${left} still missing` : 'Now everything is here'}`, run: async () => { for (const k of now) crm.setCheck(k.id, true); return { ref, undo: { do: 'unchecks', args: [now.map((k) => k.id)] } } } }
  }
  /** Compares the files that are attached to somebody with the checklist. */
  private async checkFiles(person: { id: string; name: string }, checks: { id: string; name: string; done: boolean }[], ref: Ref): Promise<Plan> {
    const { files, computer, crm } = this.p, open = checks.filter((k) => !k.done), l = files ? [...files.attached('person', person.id), ...files.attached('card', ref.id)].filter((f) => !f.missing).slice(0, 15) : []
    if (!l.length) return this.tell(() => `No files are attached to ${person.name}. ${open.length ? `Still missing: ${listed(open.map((k) => k.name.toLowerCase()))}.` : 'The checklist is complete.'}`)
    const found = new Map<string, string>(), notes: string[] = [], soon = addDays(toDay(this.h.now()), 180)
    for (const f of l) {
      const read = await computer.read(f.path).catch(() => ''), k = paperIn(f.name, read, checks)
      this.h.signal().throwIfAborted()
      if (!k) { notes.push(`I cannot tell what ${f.name} is`); continue }
      if (!k.done) found.set(k.id, f.name)
      if (/passport/i.test(k.name)) { const d = lastDay(read); if (d && d < soon) notes.push(`the passport ${d < toDay(this.h.now()) ? 'has run out' : 'runs out'} on ${dayLabel(d, toDay(this.h.now()))}`) }
    }
    const say = notes.length ? ` Please look: ${notes.join('. ')}.` : ''
    if (!found.size) return { ...this.tell(() => `The files of ${person.name} match nothing that is still missing.${say} ${open.length ? `Still missing: ${listed(open.map((k) => k.name.toLowerCase()))}.` : 'The checklist is complete.'}`), outside: true }
    const now = open.filter((k) => found.has(k.id)), names = listed(now.map((k) => k.name.toLowerCase()))
    return { args: { do: 'tick', person: person.name, ids: now.map((k) => k.id) }, ask_first: true, ask: `Tick ${names} for ${person.name}`, said: `Ticked ${names} for ${person.name}`, before: `I looked at ${l.length === 1 ? 'the file' : `${l.length} files`} of ${person.name}: ${now.map((k) => `${found.get(k.id)} is the ${k.name.toLowerCase()}`).join(', ')}.${say}`, run: async () => { for (const k of now) crm.setCheck(k.id, true); return { ref, undo: { do: 'unchecks', args: [now.map((k) => k.id)] } } } }
  }

  // WhatsApp. Nothing is ever sent: the user reads the draft and presses send.
  private async chat(): Promise<{ name: string; chat: string }> {
    const { hands, computer } = this.p, front = await hands?.front(), marked = front && hands ? (await hands.selected().catch(() => '')).trim() : ''
    if (marked.length > 5) return { name: '', chat: `Them: ${marked}` }
    const inApp = !!front && (/whats ?app/i.test(front.app) || (/chrome|safari|firefox|edge|brave|arc|opera|vivaldi/i.test(front.app) && /web\.whatsapp\.com/.test((await computer.page().catch(() => ({ url: '' }))).url)))
    const copied = async () => { const t = (await computer.clipboard()).trim(); return t.length > 5 && t.length < 6000 && !/^https?:\S+$/.test(t) ? { name: '', chat: `Them: ${t}` } : null }
    if (inApp) {
      const s = await computer.look().catch(async (e) => { const c = await copied(); if (c) return c; throw e })
      if ('chat' in s) return s
      const { name, lines } = chatIn(s.words, s.area, front.window)
      if (lines.length) return { name, chat: lines.join('\n') }
    }
    const c = await copied()
    if (!c) throw new Error('Open the chat in WhatsApp first, or copy the message. Then ask me again')
    return c
  }
  private person(name: string) {
    const l = name ? named(name, this.p.crm.listPeople(), (x) => x.name) : []
    return l.length === 1 ? l[0]! : null
  }
  private async reply(raw: Args): Promise<Plan> {
    const { hands, computer } = this.p
    let body = text.parse(raw.text ?? ''), who = text.max(200).parse(raw.who ?? '')
    if (!body) {
      const { name, chat } = await this.chat(), x = this.person(name), c = x?.cards.find((k) => k.kind === 'open') ?? x?.cards[0]
      this.h.signal().throwIfAborted()
      body = await this.p.ai.chatReply({ chat, name: x?.name ?? '', facts: x ? this.h.facts(c ? { kind: 'card', id: c.id, title: x.name } : { kind: 'person', id: x.id, title: x.name }) : '', wish: text.max(1000).parse(raw.wish ?? ''), style: this.p.mailStore.accounts()[0]?.style || this.p.habits?.manner() || '' })
      if (!body) throw new Error('The AI gave no text back. Please try again')
      who = x?.name ?? ''
    }
    return { args: { text: body, who }, ask_first: true, outside: true, ask: `Put this reply${who ? ` to ${who}` : ''} into WhatsApp: ${body}`, said: 'Put the reply into WhatsApp. Read it and press send yourself', run: async () => {
      const f = await hands?.front()
      if (f && /whats ?app|chrome|safari|firefox|edge|brave|arc|opera|vivaldi/i.test(f.app)) { try { await hands!.type(body); return {} } catch { /* No text field: then it is copied. */ } }
      if (!computer.copy) throw new Error('That works only on a Mac for now')
      await computer.copy(body)
      return { say: 'Copied the reply. Click into the WhatsApp message box, paste it, and press send yourself' }
    } }
  }
  private async keepChat(raw: Args): Promise<Plan> {
    const { person, card } = this.h.card(raw.person), chat = text.parse(raw.chat ?? '') || (await this.chat()).chat, body = chat.replace(/^Them: /gm, `${person.name.split(' ')[0]}: `)
    return { args: { person: person.name, chat: body }, outside: true, ask_first: !raw.chat, ask: `Save this WhatsApp chat to the history of ${person.name}: ${quoted(body.replace(/\n/g, ' '))}`, said: `Saved the chat to the history of ${person.name}`, run: async () => { this.p.crm.addLog(card.id, 'whatsapp', body.slice(0, 8000)); const l = this.p.crm.getCard(card.id)!.log.find((x) => x.kind === 'whatsapp')!; return { ref: { kind: 'card', id: card.id, title: person.name }, undo: { do: 'deleteLog', args: [l.id] } } } }
  }

  // Meetings
  private meeting(raw: Args): Plan {
    const r = this.p.recorder, what = z.enum(['start', 'stop', 'last']).catch('last').parse(raw.do)
    if (!r) throw new Error('That is not available here')
    if (what === 'start') {
      if (r.on) return this.tell(() => 'I am already recording. Say "stop recording" to end it.')
      if (!this.p.canWrite?.()) throw new Error('Download a speech model first, in Settings under Voice')
      return { ask: 'Record this meeting', said: 'Recording', run: async () => { const t = r.start(text.max(200).parse(raw.title ?? '')); return { say: `Recording ${quoted(t)}. Please tell the others. Say "stop recording" when it is over` } } }
    }
    if (what === 'stop') return { ask: 'Stop recording', said: 'Stopped', run: async () => { if (!r.on) throw new Error('Nothing is being recorded'); void r.stop().catch(() => {}); return { say: 'Stopped recording. I write the summary now and tell you when it is ready' } } }
    const l = r.last()
    return { outside: true, ...this.tell(() => (r.on ? 'The meeting is still being recorded. Say "stop recording" first.' : r.state().writing ? 'I am still writing it. I tell you when it is ready.' : l ? `${l.title}. ${l.text || 'Nothing was said.'}` : 'There is no recorded meeting yet. Say "record this meeting" to start one.')) }
  }

  // Videos
  private async video(raw: Args): Promise<Plan> {
    const { content, files } = this.p, what = z.enum(['subtitles', 'script', 'outline', 'titles', 'hooks', 'post']).parse(raw.do)
    if (what === 'subtitles') {
      const path = z.string().max(4000).safeParse(raw.path).data ?? (await this.h.files({ file: raw.file }))[0]!, name = basename(path)
      if (!VIDEO.test(name)) throw new Error(`${name} is not a video or sound file that I can read. MP4, MOV, M4A, MP3 and WAV work`)
      if (!this.p.write || !this.p.canWrite?.()) throw new Error('Download a speech model first, in Settings under Voice')
      return { args: { do: what, path }, ask: `Make subtitles for ${quoted(name)}`, said: `Made subtitles for ${quoted(name)}`, run: async () => {
        const cues = await subtitles(path, this.p.write!, this.h.signal()), to = await saveSubtitles(path, cues)
        files?.remember([to])
        return { say: `Made subtitles for ${quoted(name)}. They are beside it as ${basename(to)}. Read them once before you upload them`, undo: { do: 'unfile', args: [to] } }
      } }
    }
    const about = some('What is it about?').max(300).parse(raw.about), setup = content.prefs(), said = text.max(60).parse(raw.platform ?? ''), platform = setup.platforms.find((x) => x.name.toLowerCase() === said.toLowerCase())?.name ?? (said ? cap(said) : 'YouTube')
    const old = named(about, content.list(), (c) => c.title), item = old.length === 1 && old[0]!.title.toLowerCase().includes(about.toLowerCase().slice(0, 12)) ? old[0]! : null, short = raw.short === true
    if (what === 'titles' || what === 'hooks' || what === 'post') return this.tell(async () => {
      const c = item ? content.detail(item.id) : null, l = await this.p.ai.write(what, { facts: `Title:\n${c?.title ?? cap(about)}${c?.notes ? `\n\nNotes:\n${c.notes.slice(0, 4000)}` : ''}${c?.script ? `\n\nScript:\n${c.script.slice(0, 5000)}` : ''}`, voice: setup.voice, wish: '', format: short ? 'short' : c?.format.toLowerCase() ?? 'video', platform, limit: setup.platforms.find((x) => x.name === platform)?.limit ?? null })
      if (!l.length) throw new Error('The AI gave no usable text. Please try again')
      return l.length > 1 ? l.map((x, i) => `${i + 1}. ${x}`).join('\n') : l[0]!
    })
    const label = `${what === 'script' ? 'a script' : 'an outline'} about ${quoted(about)}`
    return { ask: `Write ${label}`, said: `Wrote ${label}`, run: async () => {
      const id = item?.id ?? content.save({ title: cap(about), format: short ? setup.formats.find((f) => /short|reel/i.test(f)) ?? 'Short' : setup.formats[0] }), before = content.detail(id)![what]
      try {
        const out = (await content.write(id, { what }))[0]!
        this.h.signal().throwIfAborted()
        content.save({ id, [what]: out })
        return { ref: { kind: 'content', id, title: item?.title ?? cap(about) }, say: `Wrote ${label}${what === 'script' ? `. It takes about ${speaking(out).replace('min', 'minutes').replace('sec', 'seconds')} to say` : ''}. It is under Content. Check every fact before you record`, undo: item ? { do: 'contentText', args: [id, what, before] } : { do: 'deleteContent', args: [id] } }
      } catch (e) { if (!item) content.remove(id); throw e }
    } }
  }

  // Projects
  private project(raw: Args): Plan {
    const all = this.p.projects, what = z.enum(['new', 'part', 'have', 'need', 'log', 'report', 'status']).catch('status').parse(raw.do)
    if (!all) throw new Error('That is not available here')
    const name = text.max(200).parse(raw.name ?? '').replace(/^(?:the|my|our) /i, '').replace(/ project$/i, '')
    if (what === 'new') { const n = cap(some('What is the project called?').parse(name)); return { ask: `Start the project ${quoted(n)}`, said: `Started the project ${quoted(n)}. Say "add 4 motors to the parts list" or "log a test: …"`, run: async () => { const id = all.save({ name: n }); return { go: { page: 'projects' }, undo: { do: 'deleteProject', args: [id] } } } } }
    const l = all.list().filter((x) => !x.doneAt)
    if (!l.length) throw new Error('There is no project yet. Say "start a project called rescue drone"')
    // Without a name it is the one that was worked on last.
    const p = all.get(name && !/^(?:it|this|that)$/i.test(name) ? this.h.one(named(name, l, (x) => x.name), (x) => x.name, `a project called ${quoted(name)}`).id : l[0]!.id)!, of = l.length > 1 ? ` of ${p.name}` : ''
    if (what === 'need') return this.tell(() => { const m = p.list.filter((x) => x.have < x.need); return !p.list.length ? `The parts list of ${p.name} is empty.` : !m.length ? `All parts for ${p.name} are here.` : `Still missing for ${p.name}: ${listed(m.map(count))}.` })
    if (what === 'status') return this.tell(() => this.status(p))
    if (what === 'part') {
      const parts = partsIn(some('Which part?').max(1000).parse(raw.text))
      return { args: { ...raw, name: p.name }, ask: `Add ${listed(parts.map((x) => `${x.need} × ${x.name}`))} to the parts list${of}`, said: `Added ${listed(parts.map((x) => `${x.need} × ${x.name}`))} to the parts list${of}`, run: async () => { const ids = parts.map((x) => all.savePart({ projectId: p.id, name: cap(x.name), need: x.need })); return { undo: { do: 'deleteParts', args: [ids] } } } }
    }
    if (what === 'have') {
      const said = partsIn(some('Which part?').max(300).parse(raw.text))[0]!, x = this.h.one(named(said.name, p.list, (k) => k.name), (k) => k.name, `a part called ${quoted(said.name)} in ${p.name}`)
      return { args: { ...raw, name: p.name }, ask: `Mark ${quoted(x.name)} as here`, said: `${x.need > 1 ? `All ${x.need} of ${quoted(x.name)} are` : `${quoted(x.name)} is`} here now`, run: async () => { all.savePart({ id: x.id, projectId: p.id, have: x.need }); return { undo: { do: 'partHave', args: [p.id, x.id, x.have] } } } }
    }
    if (what === 'log') {
      const kind = raw.kind === 'problem' ? 'problem' : raw.kind === 'progress' ? 'progress' : 'test', body = some('What happened?').parse(raw.text)
      return { args: { ...raw, name: p.name, kind }, ask: `Write into the log${of}: ${quoted(cap(body))}`, said: `Wrote it into the log${of || ` of ${p.name}`} as a ${kind === 'progress' ? 'step' : kind}`, run: async () => { const id = all.addLog(p.id, kind, cap(body)); return { undo: { do: 'deleteProjectLog', args: [id] } } } }
    }
    if (!p.list.length && !p.log.length && !p.about) throw new Error(`Nothing is written down about ${p.name} yet, so there is nothing to report`)
    return { args: { do: 'report', name: p.name }, ask: `Write a report about ${quoted(p.name)}`, said: `Wrote a report about ${quoted(p.name)}`, run: async () => { const n = await writeReport(this.p, p, this.h.now()); return { ref: { kind: 'note', id: n.id, title: n.title }, say: `Wrote the report about ${p.name}. It is in Notes. Where something is missing, I wrote [add: …]`, undo: { do: 'deleteNote', args: [n.id] } } } }
  }
  private status(p: ProjectDetail) {
    const m = p.list.filter((x) => x.have < x.need), last = p.log[0], test = p.log.find((x) => x.kind === 'test'), today = toDay(this.h.now()), day = (iso: string) => dayLabel(toDay(new Date(iso)), today).replace(/^(Today|Yesterday)$/, (x) => x.toLowerCase())
    return `${p.name}: ${p.list.length ? (m.length ? `${m.length} of ${p.list.length} parts are missing` : 'all parts are here') : 'no parts are written down'}, ${p.tests === 1 ? 'one test' : `${p.tests || 'no'} tests`} so far.${test ? ` The last test, ${day(test.at)}: ${test.text.replace(/[.]?$/, '.')}` : ''}${last && last !== test ? ` Last in the log, ${day(last.at)}: ${last.text.replace(/[.]?$/, '.')}` : ''}`
  }

  // Courses
  private course(raw: unknown, said = ''): { id: string; name: string } | null {
    const l = this.p.learning.home().topics.filter((t) => t.status !== 'done'), name = text.max(200).parse(raw ?? '').replace(/^(?:the|my|our) /i, '').replace(/ (?:course|class|subject|module)$/i, '')
    if (name) { const hit = named(name, l, (t) => t.name); if (hit.length) return this.h.one(hit, (t) => t.name, '') }
    const inside = l.filter((t) => ` ${said.toLowerCase()} `.includes(` ${t.name.toLowerCase()} `)).sort((a, b) => b.name.length - a.name.length)
    return inside[0] ?? (!name && l.length === 1 ? l[0]! : null)
  }
  private needCourse(raw: unknown, said = '') {
    const c = this.course(raw, said), l = this.p.learning.home().topics.filter((t) => t.status !== 'done')
    if (!c) throw new Error(l.length ? `For which course? You have ${listed(l.slice(0, 8).map((t) => t.name))}` : 'Add a course first. Say "add a course called Databases"')
    return c
  }
  private work(raw: unknown, among: Work[], kind = ''): Work {
    const say = some('Which assignment or exam?').max(200).parse(raw).replace(/^(?:the|my|our|this|that|next) /i, ''), exam = kind === 'exam' || /\b(?:exam|mid-?term|final|quiz|test)\b/i.test(say), short = say.replace(/\b(?:assignment|home ?work|course ?work|exam|test|quiz)\b/gi, '').trim(), label = (w: Work) => `${w.title} (${w.topic})`
    const same = among.filter((w) => (w.kind === 'exam') === exam)
    for (const [q, l] of [[say, among], [short, same], [short, among]] as const) if (q) { const hit = named(q, l, label); if (hit.length) return this.h.one(hit, label, '') }
    if (short) throw new Error(`I could not find ${quoted(say)} under your courses`)
    return this.h.one(same, label, exam ? 'an open exam' : 'an open assignment')
  }
  private async study(raw: Args): Promise<Plan> {
    const { learning, study, store } = this.p, what = z.enum(['add', 'due', 'when', 'done', 'grade', 'target', 'standing', 'steps', 'cards', 'notes']).catch('due').parse(raw.do), now = this.h.now(), today = toDay(now)
    if (!study) throw new Error('That is not available here')
    const day = (d: string) => dayLabel(d, today).replace(/^(Today|Tomorrow|Yesterday)$/, (x) => x.toLowerCase()), when = (w: Pick<Work, 'dueDate' | 'dueTime'>) => (w.dueDate ? `${day(w.dueDate)}${w.dueTime ? ` at ${w.dueTime}` : ''}` : 'without a date'), all = study.list(), open = all.filter((w) => !w.doneAt), topic = (id: string, title: string): Ref => ({ kind: 'topic', id, title })
    if (what === 'due') {
      const kind = raw.kind === 'exam' || raw.kind === 'assignment' ? raw.kind : '', span = String(raw.when ?? ''), dow = (now.getDay() + 6) % 7, to = { today, tomorrow: addDays(today, 1), 'this week': addDays(today, 6 - dow), 'next week': addDays(today, 13 - dow), 'this month': addDays(today, 31) }[span] ?? '9999', from = span === 'tomorrow' ? to : span === 'next week' ? addDays(today, 7 - dow) : ''
      const l = open.filter((w) => (!kind || w.kind === kind) && (!span || (w.dueDate && w.dueDate <= to && w.dueDate >= from))), noun = kind === 'exam' ? 'exam' : kind ? 'assignment' : 'assignment or exam', words = span ? ` ${span}` : ''
      return this.tell(() => (l.length ? `${l.length === 1 ? `One ${kind || 'thing'}` : `${l.length} ${kind ? `${kind}s` : 'things'}`}${words}: ${listed(l.slice(0, 6).map((w) => `${w.title}, ${when(w)}`))}${l.length > 6 ? `, and ${l.length - 6} more` : ''}.` : `There is no open ${noun}${words}.`))
    }
    if (what === 'when') { const w = this.work(raw.name, open); return this.tell(() => { const left = w.steps.filter((s) => !s.done); return `${w.title} is ${w.dueDate ? `${w.kind === 'exam' ? '' : 'due '}${when(w)}` : 'still without a date'}.${left.length ? ` ${left.length} of ${w.steps.length} steps are left. Next: ${left[0]!.title.replace(` (${w.title})`, '')}.` : ''}` }) }
    if (what === 'add') {
      // The date is taken out of the sentence, and what is left is the title.
      const { rest, weight } = weightIn(some('What is it called?').max(400).parse(raw.text)), line = rest.replace(/\b(?:is |that is )?due(?: (?:on|by|at))?(?= )/i, 'on').replace(/\bon (?=today|tomorrow|tonight|next |in \d|this )/i, ''), c = quick(`remind me to ${line}`, now), read = c && typeof c === 'object' && c.tool === 'add_task' ? c.args : { title: line }, at = raw.when ? readWhen(String(raw.when), now) : read.when ? readWhen(String(read.when), now) : null
      const kind = raw.kind === 'exam' ? 'exam' : 'assignment', given = text.max(200).parse(raw.course ?? '').replace(/^(?:an?|the|my|some|big|small|new|final|important) /i, ''), old = this.course(given, rest), found = given || old ? old : null
      if (!found && !given) this.needCourse('', rest)
      const title = cap(String(read.title ?? line).replace(old ? new RegExp(` (?:for|in) (?:my |the )?${old.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: course)?$`, 'i') : /$^/, '').trim()), name = found?.name ?? cap(given), label = `the ${kind} ${quoted(title)}${title.toLowerCase().includes(name.toLowerCase()) ? '' : ` for ${name}`}, ${at ? `${kind === 'exam' ? '' : 'due '}${when({ dueDate: at.day, dueTime: at.time })}` : 'without a date'}${weight ? `, ${weight}% of the grade` : ''}`
      return { args: { ...raw, course: name }, ask: `Add ${label}`, said: `Added ${label}`, run: async () => {
        const cid = found?.id ?? learning.save({ name }), id = study.save({ topicId: cid, kind, title, dueDate: at?.day ?? null, dueTime: at?.time ?? null, weight })
        return { ref: topic(cid, name), say: `Added ${label}. Say "break the ${title.toLowerCase()} into steps" for a plan`, undo: { do: found ? 'deleteWork' : 'deleteTopic', args: [found ? id : cid] } }
      } }
    }
    if (what === 'done') { const w = this.work(raw.name, open); return { args: { ...raw, name: w.title }, ask: `Mark ${quoted(w.title)} as handed in`, said: `Well done. ${quoted(w.title)} is handed in`, run: async () => { study.save({ id: w.id, done: true }); return { ref: topic(w.topicId, w.topic), undo: { do: 'saveWork', args: [{ id: w.id, done: false }] } } } } }
    if (what === 'grade') {
      const of = z.coerce.number().min(1).max(10_000).catch(100).parse(raw.of), g = Math.round((z.coerce.number().min(0).parse(raw.grade) / of) * 1000) / 10, waiting = all.filter((w) => w.grade === null), w = this.work(raw.name, waiting.length ? waiting : all)
      if (g > 100) throw new Error('That is more than 100 percent. Say for example "I got 34 out of 40 in the database essay"')
      return { args: { ...raw, name: w.title }, ask: `Write down ${g}% for ${quoted(w.title)}`, said: `Wrote down ${g}% for ${quoted(w.title)}`, run: async () => { study.save({ id: w.id, grade: g }); return { ref: topic(w.topicId, w.topic), say: `Wrote down ${g}% for ${quoted(w.title)}. ${this.standing(w.topicId)}`, undo: { do: 'saveWork', args: [{ id: w.id, grade: w.grade, done: !!w.doneAt }] } } } }
    }
    if (what === 'standing') { const c = this.needCourse(raw.course); return this.tell(() => this.standing(c.id)) }
    if (what === 'target') { const c = this.needCourse(raw.course), n = z.coerce.number().min(0).max(100, 'A target is between 0 and 100 percent').parse(raw.grade), old = learning.get(c.id)!.target; return { ask: `Set ${n}% as the target for ${c.name}`, said: `Set ${n}% as the target for ${c.name}`, run: async () => { learning.save({ id: c.id, target: n }); return { ref: topic(c.id, c.name), say: `Your target for ${c.name} is ${n}%. ${this.standing(c.id)}`, undo: { do: 'saveTopic', args: [{ id: c.id, target: old }] } } } } }
    if (what === 'steps') {
      const w = this.work(raw.name, open)
      if (w.steps.some((s) => !s.done)) throw new Error(`${quoted(w.title)} already has steps. The next one is ${quoted(w.steps.find((s) => !s.done)!.title)}`)
      const label = `${quoted(w.title)} into steps with a day for each`
      return { args: { do: 'steps', name: w.title }, ask: `Break ${label}`, said: `Broke ${label}`, run: async () => {
        const l = await planned(this.p.ai, this.p.computer, w, this.p.files?.attached('work', w.id) ?? [], today)
        this.h.signal().throwIfAborted()
        const ids = study.addSteps(w.id, l)
        return { ref: topic(w.topicId, w.topic), say: `${ids.length} steps for ${quoted(w.title)}: ${l.map((s) => `${s.title}${s.dueDate ? `, ${day(s.dueDate)}` : ''}`).join('. ')}. They are in your tasks`, undo: { do: 'deleteSteps', args: [ids] } }
      } }
    }
    // Questions and notes from a file, a note or the notes of a course
    const from = some('From which file or notes?').max(200).parse(raw.from), plain = from.replace(/^(?:the|my) /i, '').replace(/ ?\bnotes?$/i, '').trim(), given = this.course(raw.course, from), own = !plain || (!!given && named(plain, [given], (c) => c.name).length > 0), note = own ? undefined : named(plain, store.listNotes(), (n) => n.title)[0], isFile = !own && (/\.\w{2,5}$|\b(?:file|pdf|slides?|document|it|this|that)\b/i.test(from) || !note)
    const c = given ?? this.needCourse(raw.course, from), path = isFile ? z.string().max(4000).safeParse(raw.path).data ?? (await this.h.files({ file: from }))[0]! : '', name = isFile ? basename(path) : own ? `your ${c.name} notes` : note!.title
    const read = async () => { const t = isFile ? await material(this.p.computer, path) : own ? learning.get(c.id)!.notes.trim() : note!.body.trim(); if (t.length < 40) throw new Error(`There is almost nothing in ${name} yet`); return t }
    if (what === 'cards') return { args: { ...raw, course: c.name, path }, ask: `Make practice questions for ${c.name} from ${quoted(name)}`, said: `Made practice questions for ${c.name}`, run: async () => {
      const have = new Set(learning.get(c.id)!.recall.map((x) => x.front.toLowerCase())), l = (await this.p.ai.questions(await read())).filter((x) => !have.has(x.front.toLowerCase()))
      this.h.signal().throwIfAborted()
      if (!l.length) throw new Error('The AI found no new questions in it')
      const ids = l.map((x) => learning.saveCard({ topicId: c.id, ...x }))
      return { ref: topic(c.id, c.name), say: `Made ${ids.length} practice ${ids.length === 1 ? 'question' : 'questions'} for ${c.name}. Look through them once, because an AI can be wrong. Then say "quiz me on ${c.name}"`, undo: { do: 'deleteCards', args: [ids] } }
    } }
    return { args: { ...raw, course: c.name, path }, ask: `Write study notes for ${c.name} from ${quoted(name)}`, said: `Wrote study notes for ${c.name}`, run: async () => {
      const body = await this.p.ai.studyNotes(await read())
      this.h.signal().throwIfAborted()
      const n = store.createNote({ title: `Study notes: ${name.replace(/\.\w{2,5}$/, '')}`, body: `${body}\n\nMade by the local AI from ${name}. Compare it with the original.`, tags: [c.name.toLowerCase().slice(0, 40)] })
      return { ref: { kind: 'note', id: n.id, title: n.title }, say: `Wrote study notes from ${quoted(name)}. They are in Notes and on the page of ${c.name}`, undo: { do: 'deleteNote', args: [n.id] } }
    } }
  }
  private standing(topicId: string): string {
    const c = this.p.learning.get(topicId)!, s = standing(this.p.study!.list(topicId), c.target), n = (x: number) => `${Math.round(x * 10) / 10}%`
    if (s.average === null) return `There are no marks for ${c.name} yet. Say "I got 80 percent in the ${c.name} exam".`
    const need = c.target === null ? ` Say "I want 80 percent in ${c.name}" and I tell you what you still need.` : s.need === null ? (s.graded ? '' : ' Enter how much each one counts, and I can tell you what you still need.') : s.need > 100 ? ` For ${n(c.target)} you would need ${n(s.need)} in the rest, so that is no longer possible.` : s.need === 0 ? ` You have already reached your target of ${n(c.target)}.` : ` For ${n(c.target)} you need ${n(s.need)} on average in the rest.`
    return `Your average in ${c.name} is ${n(s.average)}${s.graded ? `, with ${Math.round(s.graded)}% of the course marked` : ''}.${need}`
  }

  // The phone
  private phone(raw: Args): Plan | Promise<Plan> {
    const { phoneTasks: t } = this.p, what = z.enum(['pair', 'remind']).catch('pair').parse(raw.do)
    if (what === 'pair') return { ask: 'Open the phone settings', said: 'Opened the settings for your phone. Choose there how you want to connect it', run: async () => ({ go: { page: 'settings' } }) }
    if (!t?.on) throw new Error('First connect your phone: open Settings, Phone, and turn on Apple Reminders. Then your reminders ring on the phone too')
    return this.h.task(some('What should I remind you of?').parse(raw.text))
  }
}
const count = (x: { name: string; need: number; have: number }) => `${x.need - x.have > 1 ? `${x.need - x.have} × ` : ''}${x.name}`
/** Written by the local AI. Without it the facts themselves are the report. */
export async function writeReport(p: Pick<Parts, 'projects' | 'store' | 'ai'>, x: ProjectDetail, now: Date) {
  const facts = p.projects!.facts(x), body = await p.ai.report(facts).catch(() => ''), title = `Report: ${x.name}, ${now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`
  return { ...p.store.createNote({ title, body: `${body || 'The local AI was not there, so this is only the list of facts.'}\n\nThe facts it is based on\n\n${facts}`, tags: ['report'] }), title }
}
const MONTH = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** The day a passport runs out: the last date on its page. */
export function lastDay(text: string): string {
  const out: string[] = [], put = (y: number, m: number, d: number) => { if (y > 1900 && y < 2100 && m > 0 && m < 13 && d > 0 && d < 32) out.push(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`) }
  for (const m of text.matchAll(/\b(\d{1,2})[ ./-]([A-Za-z]{3})[A-Za-z]*(?:\s?\/\s?\S+)?[ ./-](\d{4})\b/g)) put(Number(m[3]), MONTH.indexOf(m[2]!.toLowerCase()) + 1, Number(m[1]))
  for (const m of text.matchAll(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/g)) put(Number(m[3]), Number(m[2]), Number(m[1]))
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) put(Number(m[1]), Number(m[2]), Number(m[3]))
  return out.length > 1 || /expir|valid until/i.test(text) ? out.sort().at(-1) ?? '' : ''
}
