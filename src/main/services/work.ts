import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { dayLabel, timeLabel, toDay } from '@shared/dates'
import { named, readWhen, saidTime, type Command, type Go, type Ref } from '@shared/assistant'
import { stepKey } from '@shared/habits'
import { dateIn, inDays, END, NEXT, SEND, startOf, type Round } from '@shared/work'
import { unsigned, type Draft } from '@shared/mail'
import type { CardDetail } from '@shared/crm'
import type { Db } from '../db/open'
import type { Parts, SavedAct } from './assistant'

type Args = Record<string, unknown>
type Row = Record<string, any>
export interface Reply { text: string; acts?: SavedAct[]; go?: Go | null; sources?: Ref[]; /** Holds text by others. */ outside?: boolean; /** Has to be heard to the end. */ full?: boolean }
export interface Host {
  /** Carries something out like a spoken request, or only prepares it when ask is set. Gives a sentence when it cannot be done. */
  act(tool: string, args: Args, o?: { ask?: boolean; said?: string }): Promise<{ act: SavedAct; go: Go | null } | string>
  doing(what: string): void
  signal(): AbortSignal
}
interface Letter { to: string; draft: Draft; threadId: string | null; count: number; shown: string; cardId: string | null }
interface Step { key: string; what: string; how: string; /** The answer is written down. */ ask?: boolean; answer?: string; done?: boolean; skipped?: boolean }
interface Guide { id: string; title: string; kind: string; steps: Step[]; step: number }
interface Job {
  kind: Round; at: number; left: string[]; step: string; n: number; total: number
  /** Also emails that need no answer. */
  any?: boolean; letter?: Letter; card?: string; message?: string; person?: string; ideas?: { title: string; angle: string }[]; item?: string; titles?: string[]; about?: string; open?: string[]; platform?: string; guide?: string
}
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s), cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1), dot = (s: string) => { const t = s.trim().replace(/[.:,;\s]+$/, ''); return /[?!…]$/.test(t) ? t : `${t}.` }
const ORDER = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'], NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six']
/** "The second one", "number 2", "take two". */
export const which = (s: string, n: number): number | null => {
  const m = s.toLowerCase().match(/^(?:i )?(?:take |use |choose |like |pick |want |save )?(?:the )?(?:(first|second|third|fourth|fifth|sixth|last)(?: one| idea| title)?|(?:number |idea |title |option )?(one|two|three|four|five|six|[1-6]))(?: please)?[.!]*$/)
  if (!m) return null
  const i = m[1] === 'last' ? n - 1 : m[1] ? ORDER.indexOf(m[1]) : /\d/.test(m[2]!) ? +m[2]! - 1 : NUMBERS.indexOf(m[2]!)
  return i >= 0 && i < n ? i : null
}
const same = (a: Draft, b: Draft) => a.body === b.body && a.to === b.to && a.cc === b.cc && a.subject === b.subject && a.accountId === b.accountId

/** The daily work, done together in a conversation. Nothing leaves the computer before the user has heard the exact text and said "send it". */
export class Work {
  private job: Job | null = null
  constructor(private p: Parts, private host: Host, private now: () => Date, private db: Db) {}
  private one(sql: string, ...a: unknown[]) { return this.db.prepare(sql).get(...a) as Row | undefined }
  private all(sql: string, ...a: unknown[]) { return this.db.prepare(sql).all(...a) as Row[] }
  private run(sql: string, ...a: unknown[]) { this.db.prepare(sql).run(...a) }
  active() { return this.job?.kind ?? null }
  drop() { this.job = null }
  private begin(kind: Round, left: string[], step: string): Job { return (this.job = { kind, left, step, n: 0, total: left.length, at: this.now().getTime() }) }

  async take(said: string, c: Command | null): Promise<Reply | null> {
    const start = startOf(said), cmd = c && typeof c === 'object' ? c : null
    if (start) return this.start(start.round, start.about, start.more)
    const j = this.job
    if (!j) return SEND.test(said) ? { text: 'There is no message ready. Say who it is for and what it should say.' } : null
    if (this.now().getTime() - j.at > 30 * 60_000 || (cmd && ['briefing', 'think_along', 'guide'].includes(cmd.tool))) { this.job = null; return null }
    const r = await this.go(j, said.trim(), c, cmd)
    if (r && this.job) this.job.at = this.now().getTime()
    return r
  }
  private start(kind: Round, about: string, more: string): Promise<Reply> | Reply {
    switch (kind) {
      case 'mail': return about === 'latest' || about.startsWith('from ') ? this.latest(about) : about ? this.replyTo(about, more) : this.mails()
      case 'write': return this.letterTo(about, more)
      case 'follow': return this.follow()
      case 'call': return this.call(about, more)
      case 'ideas': return this.ideas(about)
      case 'evening': return this.evening()
      case 'document': return this.find(about)
      case 'lead': return more === 'continue' ? this.resume(about) : this.lead(about)
    }
  }
  private go(j: Job, said: string, c: Command | null, cmd: Exclude<Command, string> | null): Promise<Reply | null> | Reply | null {
    if (c === 'undo') return null
    // Something clearly different is done first. The round waits.
    const other = !!cmd && !['answer', 'steer', 'search', 'draft_reply', 'write_whatsapp'].includes(cmd.tool)
    if (END.test(said)) return this.end(j)
    if (j.letter && j.step === 'letter') return this.letter(j, j.letter, said, c, other)
    switch (j.kind) {
      case 'mail': return this.mailStep(j, said, c, other)
      case 'follow': return this.followStep(j, said, c, other)
      case 'call': return other ? null : this.told(j, said)
      case 'ideas': return this.ideaStep(j, said, cmd)
      case 'evening': return this.eveningStep(j, said, c, other)
      case 'lead': return this.leadStep(j, said, c, cmd, other)
      default: return null
    }
  }
  private end(j: Job): Reply {
    if (j.kind === 'lead') { this.job = null; const g = this.guide(j.guide!); return { text: g ? `OK. We stop at step ${g.step + 1} of ${g.steps.length}. Say "continue the preparation" to go on.` : 'OK, we stop here.' } }
    const left = j.kind === 'mail' || j.kind === 'follow' ? j.left.length : 0
    this.job = null
    return { text: left > 0 ? `OK. ${left === 1 ? `One ${j.kind === 'mail' ? 'email' : 'person'} is` : `${left} ${j.kind === 'mail' ? 'emails' : 'people'} are`} left for later.` : 'OK, we stop here.' }
  }

  // Emails, one by one
  private mails(): Reply {
    const l = this.p.mailStore.list({ box: 'reply' }).slice(0, 30)
    if (!this.p.mailStore.accounts().length && !l.length) return { text: 'No email account is connected yet. Open Settings to connect one.' }
    if (!l.length) { this.job = null; const n = this.p.mailStore.list({ box: 'inbox' }).filter((t) => t.unread).length; return { text: `No email is waiting for your answer.${n ? ` ${n === 1 ? 'One email is' : `${n} emails are`} unread. Say "read the latest email" to hear the newest.` : ''}` } }
    const j = this.begin('mail', l.map((t) => t.id), 'choose')
    return { ...this.showMail(j), }
  }
  /** The newest email, also when it needs no answer, or the newest from somebody. */
  private latest(about: string): Reply {
    const who = about.startsWith('from ') ? about.slice(5) : '', all = this.p.mailStore.list({ box: 'inbox' }), l = who ? named(who, all, (t) => `${t.name} ${t.email}`) : all, t = l[0]
    if (!t) return { text: who ? `There is no email from ${who} in the inbox.` : 'The inbox is empty.' }
    const j = this.begin('mail', [t.id], 'choose')
    j.any = true
    return this.showMail(j)
  }
  private showMail(j: Job): Reply {
    j.letter = undefined; j.step = 'choose'
    for (; j.left.length; j.left.shift(), j.n++) {
      const t = this.p.mailStore.thread(j.left[0]!)
      if (!t || (t.state !== 'reply' && !j.any)) continue
      const about = t.summary || [...t.messages].reverse().find((m) => !m.mine)?.text.replace(/\s+/g, ' ') || t.snippet
      const head = j.total > 1 ? `${j.n + 1} of ${j.total}. ` : ''
      return { outside: true, full: true, sources: [{ kind: 'email', id: t.id, title: t.subject }], text: `${head}${t.name} writes about ${dot(short(t.subject, 90))} ${dot(short(about, 260))}${t.draft ? ' A reply is already written. Say "read the reply".' : ''}${j.n === 0 ? ' You can say "reply" with your answer, "read it all", "done", "task" or "next".' : ' What shall I answer?'}` }
    }
    this.job = null
    return { text: j.total > 1 ? 'Those were all your emails.' : 'That is done.' }
  }
  private async mailStep(j: Job, said: string, c: Command | null, other: boolean): Promise<Reply | null> {
    const tid = j.left[0]!, t = this.p.mailStore.thread(tid), low = said.toLowerCase().replace(/[.!?]+$/, '')
    if (!t) return this.next(j, 'That email is no longer here.')
    if (NEXT.test(said)) return this.next(j)
    if (/^(?:read (?:it|that|the (?:e-?mail|message))(?: all| out| to me)?|(?:the )?whole (?:e-?mail|message|thing)|what does it say|read (?:it )?all)$/.test(low)) return { outside: true, full: true, text: `${short([...t.messages].reverse().find((m) => !m.mine)?.text.trim() ?? t.snippet, 1800)}\n\nWhat shall I answer?` }
    if (/^(?:read|show|check) (?:me )?(?:the |my )?(?:reply|draft|answer)$/.test(low) && t.draft) return this.show(j, this.own(t.id, t.draft))
    if (/^(?:done|it'?s done|no (?:reply|answer)(?: needed)?|(?:mark|set) (?:it )?(?:as )?done|nothing to (?:do|answer))$/.test(low)) { this.p.mailStore.setHandled(tid, true); return this.next(j, 'Marked as done.', [this.made('Marked the email from ' + t.name + ' as done', { kind: 'email', id: tid, title: t.subject }, { do: 'handled', args: [tid] })]) }
    if (/^archive(?: it| that| this)?$/.test(low)) { await this.p.mail.archive(tid); return this.next(j, 'Archived.') }
    if (/^(?:(?:make|add) (?:it |that |this )?(?:a |into a |as a )?)?task(?: (?:for|on) .+| tomorrow| today)?$/.test(low)) {
      const r = await this.host.act('add_task', { title: `Reply to ${t.name} about ${short(t.subject, 80)}`, when: low.match(/(?:for|on)? ?((?:to\w+|next|monday|tuesday|wednesday|thursday|friday|saturday|sunday).*)$/)?.[1]?.replace(/^task ?/, '') ?? 'tomorrow' }, { said })
      return typeof r === 'string' ? { text: r } : this.next(j, dot(r.act.text), [r.act])
    }
    const exact = said.match(/^(?:write|reply|answer)(?: with)? exactly[:,]? (.+)$/i)?.[1]
    if (exact) return this.show(j, this.prepared(t.id, exact))
    const wish = said.match(/^(?:(?:please )?(?:reply|answer|respond|write(?: back)?|say|tell (?:him|her|them|\p{L}+))(?: that| with| saying)?[:,]? ?)(.*)$/iu)
    if (wish && !wish[1]!.trim()) return { text: 'What shall I answer?' }
    if (wish) return this.show(j, await this.written(t.id, wish[1]!))
    if (c === 'yes' || c === 'no' || /^(?:reply|answer)$/.test(low)) return c === 'no' ? this.next(j) : { text: 'What shall I answer?' }
    if (other) return null
    // "Yes, Tuesday works" is an answer. A question to the assistant is not.
    return /\?$|^(?:who|what|when|where|why|how|is|are|do|does|did|can|could|should)\b/i.test(said) ? null : this.show(j, await this.written(t.id, said))
  }
  private next(j: Job, before = '', acts: SavedAct[] = []): Reply {
    j.left.shift(); j.n++
    const r = j.kind === 'follow' ? this.showPerson(j) : this.showMail(j)
    return { ...r, acts, text: [before, r.text].filter(Boolean).join(' ') }
  }
  private made(text: string, ref: Ref | null, undo: SavedAct['undo'] = null): SavedAct { return { tool: 'work', args: {}, text, state: 'done', ref, undo } }

  // A letter that is read aloud and only then sent
  private own(tid: string, d: Draft): Letter { const t = this.p.mailStore.thread(tid)!; return { to: t.name, draft: d, threadId: tid, count: t.count, shown: '', cardId: t.cards.find((x) => x.kind === 'open')?.id ?? null } }
  private prepared(tid: string, body: string): Letter { this.p.mailStore.prepareReply(tid, cap(body.trim())); return this.own(tid, this.p.mailStore.thread(tid)!.draft!) }
  private async written(tid: string, wish: string, old = ''): Promise<Letter> {
    this.host.doing('Writing the reply')
    const t = this.p.mailStore.thread(tid)!
    let body: string
    try { body = await this.p.mail.draft(tid, old ? `Keep this reply and change only what is asked.\nReply: ${old.slice(0, 1400)}\nChange: ${wish.slice(0, 400)}` : wish.slice(0, 1900)) } catch (e) {
      this.host.signal().throwIfAborted()
      if (old || !/Ollama|Local AI|No suitable/.test((e as Error).message)) throw e
      // Without the AI the own words are used as they are.
      body = `Hi ${t.name.split(/\s+/)[0]},\n\n${dot(cap(wish.replace(/\band that\b/gi, 'and')))}`
    }
    this.host.signal().throwIfAborted()
    return this.prepared(tid, body)
  }
  private signature(d: Draft) { const a = this.p.mailStore.accounts().find((x) => x.id === d.accountId); return a?.signature ?? '' }
  private show(j: Job, l: Letter): Reply {
    j.step = 'letter'; j.letter = { ...l, shown: JSON.stringify(l.draft) }
    const sign = this.signature(l.draft), body = sign && l.draft.body.endsWith(sign) ? l.draft.body.slice(0, -sign.length).trim() : l.draft.body, others = l.draft.cc.split(/[,;]/).filter((x) => x.trim()).length
    const gap = body.match(/\[check:?\s*([^\]]*)\]/i)
    return { outside: true, full: true, sources: l.threadId ? [{ kind: 'email', id: l.threadId, title: l.draft.subject }] : [], text: `To ${l.to}, ${l.draft.to}${others ? `, with ${others === 1 ? 'one other' : `${others} others`} in copy` : ''}:\n\n${body}\n\n${gap ? `Something is still missing: ${gap[1] || 'a detail'}. What should it say there?` : 'Say "send it", or tell me what to change.'}` }
  }
  private async letter(j: Job, l: Letter, said: string, c: Command | null, other: boolean): Promise<Reply | null> {
    const low = said.toLowerCase().replace(/[.!?]+$/, ''), many = j.kind === 'mail' || j.kind === 'follow'
    if (SEND.test(said)) {
      if (/\[check/i.test(l.draft.body)) return { text: 'Something is still missing in it. Tell me what it should say there first.' }
      const t = l.threadId ? this.p.mailStore.thread(l.threadId) : null
      // It goes out only as it was read aloud. A change on the screen or a new message means reading it again.
      if (l.threadId && (!t?.draft || !same(t.draft, JSON.parse(l.shown) as Draft) || t.count !== l.count)) { if (!t?.draft) { j.letter = undefined; j.step = 'choose'; return { text: 'That reply is no longer there. What shall I answer?' } } const r = this.show(j, this.own(l.threadId, t.draft)); return { ...r, text: `${t.count !== l.count ? 'A new message has arrived in between.' : 'The reply was changed in between.'} ${r.text}` } }
      this.host.doing('Sending')
      await this.p.mail.send(l.draft, [])
      const acts = [this.made(`Sent your ${l.threadId ? 'reply' : 'email'} to ${l.to}`, l.threadId ? { kind: 'email', id: l.threadId, title: l.draft.subject } : null)]
      if (many && j.kind === 'follow') { if (j.card) acts.push(...await this.later(j)) }
      if (many) return this.next(j, 'Sent.', acts)
      this.job = null
      return { text: `Sent to ${l.to}.`, acts }
    }
    if (NEXT.test(said) && many) return this.next(j, l.threadId ? 'The reply is kept as a draft.' : '')
    if (/^(?:read (?:it|that)(?: again)?|repeat(?: it| that)?|again)$/.test(low)) return this.show(j, l)
    if (/^(?:delete|discard|throw away|forget)(?: it| that| this| the (?:draft|reply|e-?mail))?$/.test(low)) { if (l.threadId) this.p.mailStore.deleteDraft(l.threadId); j.letter = undefined; if (many && j.kind === 'mail') { j.step = 'choose'; return { text: 'Deleted. What shall I answer instead?' } } if (j.kind === 'follow') return this.showPerson(j); this.job = null; return { text: 'Deleted.' } }
    if (c === 'yes') return { text: 'Say "send it" when it may go out.' }
    if (c === 'no') return { text: 'It stays here. What shall I change?' }
    if (other) return null
    const exact = said.match(/^(?:write|say|change it to)(?: exactly)[:,]? (.+)$/i)?.[1]
    if (l.threadId) return this.show(j, exact ? this.prepared(l.threadId, exact) : await this.written(l.threadId, said, l.draft.body))
    const body = exact ?? await this.p.ai.followUp({ name: l.to, facts: '', wish: `Keep this message and change only what is asked.\nMessage: ${l.draft.body}\nChange: ${said}`, style: '' })
    return this.show(j, { ...l, draft: { ...l.draft, body: this.signed(l.draft.accountId, body) } })
  }
  private signed(accountId: string, body: string) { const s = this.p.mailStore.accounts().find((x) => x.id === accountId)?.signature; return s && !body.trim().endsWith(s) ? `${unsigned(body, s)}\n\n${s}` : body.trim() }
  private async replyTo(who: string, wish: string): Promise<Reply> {
    const nth = who.toLowerCase().match(/^(?:the |my )?(first|second|third|fourth|fifth|last|latest|newest)(?: (?:new |unread )?(?:e-?mail|message|one))?$/)?.[1], waiting = this.p.mailStore.list({ box: 'reply' }), at = nth ? Math.max(0, ORDER.indexOf(nth)) : -1
    if (nth && !waiting[at]) return { text: waiting.length ? `Only ${waiting.length} ${waiting.length === 1 ? 'email waits' : 'emails wait'} for your answer.` : 'No email is waiting for your answer.' }
    const find = (box: 'reply' | 'all') => named(who, this.p.mailStore.list({ box }), (t) => `${t.name} ${t.email}`), l = nth ? [waiting[at]!] : find('reply').length ? find('reply') : find('all'), t = l[0]
    if (!t) return this.letterTo(who, wish)
    if (new Set(l.map((x) => x.email)).size > 1) return { text: `Which one do you mean: ${[...new Set(l.map((x) => x.name))].slice(0, 4).join(', ')}? Say the whole request again with the full name.` }
    const j = this.begin('write', [t.id], 'letter')
    return this.show(j, await this.written(t.id, wish))
  }
  private async letterTo(who: string, wish: string): Promise<Reply> {
    const l = named(who, this.p.crm.listPeople(), (x) => `${x.name} ${x.organisation}`)
    if (l.length !== 1) return { text: l.length ? `Which one do you mean: ${l.slice(0, 4).map((x) => x.name).join(', ')}? Say the whole request again with the full name.` : `I do not know ${who}. Add the person with an email address first.` }
    if (!l[0]!.email) return { text: `${l[0]!.name} has no email address yet.` }
    const body = await this.message(l[0]!.name, '', wish)
    return this.newLetter(this.begin('write', [], 'letter'), l[0]!, body, null)
  }
  private newLetter(j: Job, who: { name: string; email: string }, body: string, cardId: string | null): Reply {
    const accountId = this.p.mail.sender(null), line = body.match(/^Subject: (.+)\n+/i)
    return this.show(j, { to: who.name, threadId: null, count: 0, shown: '', cardId, draft: { accountId, threadId: null, to: who.email, cc: '', subject: line?.[1]?.trim() ?? 'Following up', body: this.signed(accountId, line ? body.slice(line[0].length) : body), remindDays: 3 } })
  }
  private async message(name: string, facts: string, wish = ''): Promise<string> {
    this.host.doing('Writing the message')
    try { const t = await this.p.ai.followUp({ name, facts, wish, style: this.p.mailStore.accounts()[0]?.style || this.p.habits?.manner() || '' }); if (t) return t } catch (e) { this.host.signal().throwIfAborted(); if (!/Ollama|Local AI|No suitable/.test((e as Error).message)) throw e }
    const missing = facts.match(/Not received yet: (.+)/)?.[1]
    return `Hi ${name.split(/\s+/)[0]}, ${wish ? dot(wish) : missing ? `I wanted to ask how it is going with your ${missing.split(', ')[0]!.toLowerCase()}. Can I help you with it?` : 'I wanted to ask how things are going. Is there anything I can help you with?'}`
  }

  // People without a next step
  private follow(): Promise<Reply> | Reply {
    const l = this.p.crm.listPipelines().flatMap((x) => this.p.crm.listCards(x.id).filter((c) => !c.next && x.stages.find((s) => s.id === c.stageId)?.kind === 'open')).sort((a, b) => a.stageSince.localeCompare(b.stageSince))
    const people = [...new Map(l.map((c) => [c.person.id, c])).values()].slice(0, 25)
    if (!people.length) { this.job = null; return { text: 'Everybody in your pipelines has a next step. Nobody needs a follow-up now.' } }
    return this.showPerson(this.begin('follow', people.map((c) => c.id), 'choose'))
  }
  private facts(c: CardDetail) {
    const line = this.p.crm.listPipelines().find((x) => x.id === c.pipelineId), stage = line?.stages.find((s) => s.id === c.stageId)?.name ?? '', days = Math.max(0, Math.round((this.now().getTime() - Date.parse(c.stageSince)) / 86_400_000)), missing = c.checks.filter((x) => !x.done).map((x) => x.name), last = c.log.find((x) => x.kind !== 'stage')
    return { stage, days, missing, last, text: [`In ${line?.name}, at stage: ${stage}`, missing.length ? `Not received yet: ${missing.join(', ')}` : '', last ? `Last note, ${dayLabel(toDay(new Date(last.at)), toDay(this.now()))}: ${short(last.text, 400)}` : ''].filter(Boolean).join('\n') }
  }
  private showPerson(j: Job): Reply {
    j.letter = undefined; j.message = undefined; j.step = 'choose'
    for (; j.left.length; j.left.shift(), j.n++) {
      const c = this.p.crm.getCard(j.left[0]!)
      if (!c || c.next) continue
      const f = this.facts(c), ways = [c.person.phone && '"WhatsApp"', c.person.email && '"email"', '"remind me tomorrow"', '"next"'].filter(Boolean) as string[]
      j.card = c.id
      return { outside: true, sources: [{ kind: 'card', id: c.id, title: c.person.name }], full: true, text: `${j.total > 1 ? `${j.n + 1} of ${j.total}. ` : ''}${c.person.name}, in ${f.stage} ${f.days ? `for ${f.days === 1 ? 'one day' : `${f.days} days`}` : 'since today'}.${f.missing.length ? ` Still missing: ${f.missing.slice(0, 3).join(', ')}.` : ''}${f.last ? ` Last contact: ${dot(short(f.last.text.replace(/\s+/g, ' '), 120))}` : ''}${j.n === 0 ? ` Say ${ways.slice(0, -1).join(', ')} or ${ways.at(-1)}.` : ' What shall I do?'}` }
    }
    this.job = null
    return { text: 'That was everybody who needs a follow-up.' }
  }
  /** After a message: look again in three days. */
  private async later(j: Job): Promise<SavedAct[]> {
    const c = this.p.crm.getCard(j.card ?? '')
    if (!c) return []
    const r = await this.host.act('add_task', { title: `Check if ${c.person.name} has answered`, when: 'in 3 days', cardId: c.id })
    return typeof r === 'string' ? [] : [r.act]
  }
  private async followStep(j: Job, said: string, c: Command | null, other: boolean): Promise<Reply | null> {
    const card = this.p.crm.getCard(j.card ?? ''), low = said.toLowerCase().replace(/[.!?]+$/, '')
    if (!card) return this.next(j)
    if (NEXT.test(said)) return this.next(j)
    const f = this.facts(card), wish = said.match(/^(?:(?:write|send)(?: (?:him|her|them))?(?: an?)? )?(whats ?app|e-?mail|message)(?: (?:him|her|them))?(?:(?: that| saying| and say|[:,]) ?(.+))?$/i)
    if (j.step === 'whatsapp') {
      if (/^(?:sent|i (?:have |'ve )?sent it|yes|done|it'?s sent)$/.test(low) || c === 'yes') {
        const acts: SavedAct[] = [], log = await this.host.act('log_contact', { person: card.person.name, kind: 'whatsapp', text: j.message ?? 'WhatsApp message' })
        if (typeof log !== 'string') acts.push(log.act)
        return this.next(j, '', [...acts, ...await this.later(j)])
      }
      if (c === 'no') return this.next(j)
      if (!other) { j.message = await this.message(card.person.name, f.text, `Keep this message and change only what is asked. Message: ${j.message}. Change: ${said}`); return this.whatsapp(j, card) }
      return null
    }
    if (wish) {
      const body = await this.message(card.person.name, f.text, wish[2] ?? '')
      if (/^e/i.test(wish[1]!)) { if (!card.person.email) return { text: `${card.person.name} has no email address. Say "WhatsApp" or "next".` }
        const t = this.p.mailStore.list({ box: 'all', email: card.person.email })[0]
        return t ? this.show(j, this.prepared(t.id, body)) : this.newLetter(j, card.person, body, card.id) }
      if (!card.person.phone) return { text: `${card.person.name} has no phone number. Say "email" or "next".` }
      j.message = body
      return this.whatsapp(j, card)
    }
    if (/^call(?: (?:him|her|them))?(?: later| tomorrow)?$|^remind me\b/.test(low)) {
      const when = low.replace(/^call(?: (?:him|her|them))?|^remind me/, '').replace(/^ (?:to .*?)(?= (?:to|next|on|in|mon|tue|wed|thu|fri|sat|sun))/, '').replace('later', '').trim() || 'tomorrow'
      const r = await this.host.act('add_task', { title: `Call ${card.person.name}`, when, cardId: card.id })
      return typeof r === 'string' ? { text: r } : this.next(j, dot(r.act.text), [r.act])
    }
    if (other) return null
    return c === 'yes' ? { text: 'By WhatsApp or by email?' } : c === 'no' ? this.next(j) : null
  }
  private async whatsapp(j: Job, card: CardDetail): Promise<Reply> {
    j.step = 'whatsapp'
    await this.p.computer.openUrl(`${this.p.crm.contactUrl(card.person.id, 'whatsapp')}?text=${encodeURIComponent(j.message!)}`)
    return { full: true, text: `I opened WhatsApp with this message to ${card.person.name}:\n\n${j.message}\n\nPress send there. Then say "sent", or tell me what to change.` }
  }

  // After a call
  private call(who: string, told: string): Promise<Reply> | Reply {
    const people = this.p.crm.listPeople().filter((x) => x.cards.length), l = named(who, people, (x) => x.name)
    if (l.length !== 1) return { text: l.length ? `Which one do you mean: ${l.slice(0, 4).map((x) => x.name).join(', ')}? Say it again with the full name.` : `${cap(who)} is not in a pipeline. Add the person first, then tell me about the call.` }
    const j = this.begin('call', [], 'tell')
    j.person = l[0]!.name; j.card = (l[0]!.cards.find((c) => c.kind === 'open') ?? l[0]!.cards[0]!).id
    return told ? this.told(j, told) : { text: `What did you agree with ${l[0]!.name}?` }
  }
  private async told(j: Job, said: string): Promise<Reply> {
    const card = this.p.crm.getCard(j.card!)!, line = this.p.crm.listPipelines().find((x) => x.id === card.pipelineId)!, acts: SavedAct[] = [], bad: string[] = []
    const keep = async (tool: string, args: Args, o: { ask?: boolean; said?: string } = {}) => { const r = await this.host.act(tool, args, o); if (typeof r === 'string') bad.push(r); else acts.push(r.act) }
    this.job = null
    // The own words are kept as they were said. The AI only finds what follows from them.
    await keep('log_contact', { person: j.person!, kind: 'call', text: cap(said.trim()) })
    this.host.doing('Writing down what follows')
    const open = line.stages.filter((s) => s.id !== card.stageId).map((s) => s.name), r = await this.p.ai.afterCall({ name: j.person!, told: said, stages: open, missing: card.checks.filter((x) => !x.done).map((x) => x.name) }).catch((e: Error) => { this.host.signal().throwIfAborted(); bad.push(/Ollama|Local AI|No suitable/.test(e.message) ? 'The local AI is not running, so I only wrote it down.' : e.message); return null })
    const low = said.toLowerCase()
    for (const t of r?.tasks.slice(0, 4) ?? []) await keep('add_task', { title: t.title, when: t.when && low.includes(t.when.toLowerCase()) && readWhen(t.when, this.now()) ? t.when : '', cardId: card.id }, { said })
    for (const name of r?.received ?? []) { const x = card.checks.find((y) => !y.done && y.name === name); if (x && name.toLowerCase().split(/\s+/).some((w) => w.length > 3 && low.includes(w.slice(0, 5)))) { this.p.crm.setCheck(x.id, true); acts.push(this.made(`Ticked ${x.name} for ${j.person}`, { kind: 'card', id: card.id, title: j.person! }, { do: 'uncheck', args: [x.id] })) } }
    // Moving a person was only told when the stage was named.
    if (r?.stage) { const named = low.includes(r.stage.toLowerCase()); await keep('move_person', { person: j.person!, stage: r.stage }, { ask: !named }) }
    const wait = acts.filter((a) => a.state === 'waiting')
    return { acts, text: [acts.filter((a) => a.state !== 'waiting').map((a) => dot(a.text)).join(' '), bad.join(' '), wait.length ? `Shall I do this? ${wait.map((a) => a.text).join('. ')}` : ''].filter(Boolean).join(' ') }
  }

  // Ideas, from a subject to a planned post
  private async ideas(about: string): Promise<Reply> {
    this.host.doing('Thinking of ideas')
    const l = (await this.p.content.brainstorm(about)).slice(0, 5)
    if (!l.length) return { text: 'I found no good ideas for that. Say a little more about it.' }
    const j = this.begin('ideas', [], 'pick'); j.ideas = l; j.about = about
    return { full: true, text: `${l.map((x, i) => `${cap(NUMBERS[i]!)}: ${dot(x.title)}`).join('\n')}\nWhich one shall I keep? Or say "more ideas".` }
  }
  private async ideaStep(j: Job, said: string, cmd: Exclude<Command, string> | null): Promise<Reply | null> {
    const low = said.toLowerCase().replace(/[.!?]+$/, '')
    if (j.step === 'pick') {
      if (/^(?:more(?: ideas)?|other ideas|give me more(?: ideas)?|none(?: of them)?)$/.test(low)) return this.ideas(`${j.about}. Not these: ${j.ideas!.map((x) => x.title).join('; ')}`.slice(0, 1500)).then((r) => { if (this.job) this.job.about = j.about; return r })
      const i = which(said, j.ideas!.length)
      if (i === null) return null
      const x = j.ideas![i]!, r = await this.host.act('add_idea', { title: x.title, notes: x.angle })
      if (typeof r === 'string') return { text: r }
      j.item = r.act.ref!.id; j.step = 'work'
      return { acts: [r.act], text: `${dot(r.act.text)} Shall I write titles, an outline, the script or a post? You can also say when it should go out.` }
    }
    const item = this.p.content.detail(j.item!)
    if (!item) { this.job = null; return { text: 'That content is no longer there.' } }
    const ref: Ref = { kind: 'content', id: item.id, title: item.title }
    if (j.titles) { const i = which(said, j.titles.length); if (i !== null) { const t = j.titles[i]!; j.titles = undefined; this.p.content.save({ id: item.id, title: t }); return { acts: [this.made(`Changed the title to "${short(t, 80)}"`, { ...ref, title: t }, { do: 'contentText', args: [item.id, 'title', item.title] })], text: 'What next? A script, a post or a date?' } } }
    const on = this.p.content.prefs().platforms, platform = on.find((x) => low.includes(x.name.toLowerCase()))?.name, what = /\btitles?\b/.test(low) ? 'titles' : /\boutline\b/.test(low) ? 'outline' : /\bscript\b/.test(low) ? 'script' : /\bposts?\b|\bcaption\b|\bdescription\b/.test(low) && !/\b(?:on|at|tomorrow|today)\b (?!linked|face|you)/.test(low) ? 'post' : null
    const bare = on.reduce((t, x) => t.replace(new RegExp(`\\b(?:on|to|for) ${x.name.toLowerCase()}\\b ?`), ''), low).trim()
    const when = bare.match(/^(?:(?:and )?(?:film|record|publish|post|release|schedule|put|plan)\b.*?|it goes out |on |for )?\s*((?:on |next |this )?(?:today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}(?:st|nd|rd|th)?(?: of)? \w+).*)$/)?.[1]?.trim(), w = when ? readWhen(when, this.now()) : null
    if (w && !what) {
      if (/\b(?:film|record|shoot)\b/.test(low)) { const r = await this.host.act('add_task', { title: `Record "${item.title}"`, when }, { said }); return typeof r === 'string' ? { text: r } : { acts: [r.act], text: dot(r.act.text) } }
      const to = platform ?? j.platform ?? on[0]?.name ?? 'YouTube', time = saidTime(when!) ? w.time : null, old = item.out.find((x) => x.platform === to && !x.publishedAt), pid = this.p.content.savePost({ ...(old ? { id: old.id } : { itemId: item.id }), platform: to, day: w.day, time }), text = `Planned it for ${to}, ${dayLabel(w.day, toDay(this.now())).toLowerCase()}${time ? ` at ${timeLabel(time)}` : ''}`
      return { acts: [this.made(text, ref, old ? { do: 'postDate', args: [old.id, old.day, old.time] } : { do: 'deletePost', args: [pid] })], text: `${dot(text)} You publish it yourself when it is time.` }
    }
    if (!what) return cmd ? null : /^(?:yes|ok|sure)$/.test(low) ? { text: 'Titles, an outline, the script or a post?' } : null
    const to = platform ?? (what === 'post' ? on.find((x) => /linkedin/i.test(x.name))?.name ?? on[0]?.name : undefined)
    this.host.doing(`Writing the ${what}`)
    const out = await this.p.content.write(item.id, { what, ...(to && { platform: to }), wish: short(said, 300) })
    this.host.signal().throwIfAborted()
    if (what === 'titles') { j.titles = out.slice(0, 5); return { full: true, text: `${j.titles.map((x, i) => `${cap(NUMBERS[i]!)}: ${dot(x)}`).join('\n')}\nWhich one?` } }
    const check = 'Check the facts in it, because the local AI can be wrong.'
    if (what === 'post') {
      j.platform = to
      const old = item.out.find((x) => x.platform === to && !x.publishedAt), pid = this.p.content.savePost({ ...(old ? { id: old.id } : { itemId: item.id }), platform: to!, text: out[0]! })
      return { acts: [this.made(`Saved a ${to} post for "${short(item.title, 70)}"`, ref, old ? { do: 'postText', args: [old.id, old.text] } : { do: 'deletePost', args: [pid] })], text: `${out[0]}\n\nIt is saved with the idea. ${check} When should it go out?` }
    }
    this.p.content.save({ id: item.id, [what]: out[0]! })
    return { acts: [this.made(`Wrote the ${what} for "${short(item.title, 70)}"`, ref, { do: 'contentText', args: [item.id, what, item[what as 'script']] })], text: `${short(out[0]!, 500)}\n\nThe whole ${what} is saved with the idea. ${check} What next?` }
  }

  // Documents
  private async find(name: string): Promise<Reply> {
    const list = await this.p.computer.files(name ? 'find' : 'last', name), l = name ? named(name, list, (f) => basename(f)) : list, path = l[0] ?? list[0]
    return path ? this.document(path) : { text: name ? `I could not find a document called "${name}".` : 'There is nothing in your downloads.' }
  }
  /** Reads a file that the user chose. What it says is by others, so everything that follows from it is only suggested. */
  async document(path: string): Promise<Reply> {
    this.job = null
    this.host.doing('Reading the document')
    const text = (await this.p.computer.read(path)).replace(/[ \t]+/g, ' ').trim(), file = basename(path), now = this.now(), today = toDay(now)
    if (text.length < 20) return { text: `I could not find any text in "${file}".` }
    const r = await this.p.ai.document(text.slice(0, 12_000))
    this.host.signal().throwIfAborted()
    const flat = text.replace(/\s+/g, ' ').toLowerCase(), people = this.p.crm.listPeople().filter((x) => x.name.includes(' ') && flat.includes(x.name.toLowerCase())), card = people.length === 1 ? (people[0]!.cards.find((c) => c.kind === 'open') ?? null) : null
    // Only dates that really stand in the document count, read by the app and not by the AI.
    const dates = r.dates.filter((d) => d.date && flat.includes(d.date.replace(/\s+/g, ' ').toLowerCase())).flatMap((d) => { const x = dateIn(d.date, now); return x && d.what.trim() ? [{ what: cap(d.what.trim().replace(/[.]$/, '')), ...x }] : [] }).filter((d, i, l) => l.findIndex((y) => y.day === d.day && y.what === d.what) === i).slice(0, 6)
    const acts: SavedAct[] = [], put = async (tool: string, args: Args) => { const a = await this.host.act(tool, args, { ask: true }); if (typeof a !== 'string') acts.push(a.act) }
    for (const d of dates.filter((x) => x.day >= today)) await put('add_task', { title: `${short(d.what, 120)}${card ? ` (${people[0]!.name})` : ''}`, when: d.day, ...(card && { cardId: card.id }) })
    if (card) await put('log_contact', { person: people[0]!.name, kind: 'note', text: `Read "${file}": ${r.summary}` })
    else await put('add_note', { title: file.replace(/\.[a-z\d]+$/i, ''), text: `${r.summary}\n\n${dates.map((d) => `${d.what}: ${d.day}`).join('\n')}` })
    const unsure = dates.filter((d) => !d.sure), past = dates.filter((d) => d.day < today)
    return { outside: true, full: true, acts, text: `${dot(r.summary || `I read "${file}"`)}${past.length ? ` Already over: ${past.map((d) => `${d.what}, ${dayLabel(d.day, today)}`).join('; ')}.` : ''}${unsure.length ? ` Check ${unsure.length === 1 ? 'this date' : 'these dates'}, because the day and month or the year are not clear: ${unsure.map((d) => `${d.what}, ${d.day}`).join('; ')}.` : ''}${acts.length ? ` Shall I do this? ${acts.map((a) => a.text).join('. ')}` : ''}` }
  }

  // Preparing something step by step
  private guide(gid: string): Guide | null { const r = this.one('SELECT * FROM guides WHERE id = ?', gid); return r ? { id: r.id, title: r.title, kind: r.kind, steps: JSON.parse(r.steps), step: r.step } : null }
  private store(g: Guide, done = false) { const at = this.now().toISOString(); this.run('INSERT INTO guides VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET steps = excluded.steps, step = excluded.step, done_at = excluded.done_at, updated_at = excluded.updated_at', g.id, g.title, g.kind, JSON.stringify(g.steps), g.step, done ? at : null, at) }
  private meeting(about: string) {
    const now = this.now(), l = this.p.calStore.list(toDay(now), toDay(new Date(now.getTime() + 21 * 86_400_000))).filter((e) => !e.allDay && Date.parse(e.start) > now.getTime()), bare = about.replace(/\b(?:next|upcoming|meeting|call|appointment|with)\b/gi, ' ').replace(/\s+/g, ' ').trim()
    const hit = named(about, l, (e) => e.title)[0] ?? (bare ? named(bare, l, (e) => `${e.title} ${e.people.map((x) => x.name).join(' ')}`)[0] : l[0])
    return hit ? this.p.calStore.detail(hit.id) : null
  }
  private async lead(about: string): Promise<Reply> {
    const old = this.one("SELECT * FROM guides WHERE done_at IS NULL AND lower(title) = ? AND updated_at >= ?", about.toLowerCase(), new Date(this.now().getTime() - 14 * 86_400_000).toISOString())
    if (old) return this.resume(about)
    const isMeeting = /\b(?:meeting|call|appointment|visit|conversation)\b/i.test(about), d = isMeeting ? this.meeting(about) : null, kind = isMeeting ? 'meeting' : stepKey(about) || about.toLowerCase()
    let steps: Step[] = []
    if (isMeeting) {
      const who = d?.people ?? [], missing = who.flatMap((x) => x.cards.flatMap((c) => c.missing)), last = who.find((x) => x.lastLog)?.lastLog, what = d ? d.event.title : about
      steps = [
        ...(d ? [{ key: 'facts', what: `Look at what we know. ${d.event.title} is ${dayLabel(toDay(new Date(d.event.start)), toDay(this.now())).toLowerCase()} at ${timeLabel(new Date(d.event.start).toTimeString().slice(0, 5))}${who.length ? ` with ${who.map((x) => x.name).join(' and ')}` : ''}.${last ? ` Last contact: ${dot(short(last.text, 160))}` : ''}${missing.length ? ` Still missing: ${missing.slice(0, 4).join(', ')}.` : ''}`, how: '' }] : []),
        { key: 'aim', ask: true, what: `What do you want to have reached when ${short(what, 60)} is over? Tell me in one sentence`, how: 'For example an agreed commission, or a date for the next intake.' },
        { key: 'points', ask: true, what: 'Which points do you want to talk about? Say them one after the other', how: 'Two or three are enough. Begin with the most important one.' },
        { key: 'doubt', ask: true, what: 'What could they ask or object to, and what would you answer', how: 'Think of money, time and who does what.' },
        { key: 'papers', what: `Get the papers and numbers ready${missing.length ? `, above all: ${missing.slice(0, 3).join(', ')}` : ''}`, how: 'Open them now, so that you do not have to search during the meeting.' },
        ...(d ? [{ key: 'place', what: d.event.videoUrl ? 'Try the video link and your microphone' : d.event.location ? `Check how to get to ${short(d.event.location, 80)}` : 'Check where it takes place, because no place or link is written down', how: '' }] : [])
      ]
    } else {
      const last = this.one('SELECT * FROM guides WHERE kind = ? AND done_at IS NOT NULL ORDER BY done_at DESC LIMIT 1', kind)
      if (last) steps = (JSON.parse(last.steps) as Step[]).map(({ key, what, how, ask }) => ({ key, what, how, ask }))
      else {
        this.host.doing('Thinking of the steps')
        try { steps = (await this.p.ai.guide(about, this.p.search(about).slice(0, 4).map((h) => `${h.title}: ${short(h.snippet, 200)}`).join('\n'))).map((s, i) => ({ key: `s${i}`, what: s.what, how: s.how })) } catch (e) { this.host.signal().throwIfAborted(); if (!/Ollama|Local AI|No suitable/.test((e as Error).message)) throw e }
        if (!steps.length) steps = [{ key: 'aim', ask: true, what: 'What should the result be? Tell me in one sentence', how: '' }, { key: 'have', ask: true, what: 'What do you have already, and what is missing', how: '' }, { key: 'who', ask: true, what: 'Who has to help or agree, and by when', how: '' }, { key: 'first', what: 'Do the most important missing part now', how: 'Take the one that others wait for.' }, { key: 'check', what: 'Go through it once from the beginning to the end', how: '' }]
      }
    }
    // What was skipped last time is left out, and that is said.
    const before = this.one('SELECT steps FROM guides WHERE kind = ? AND done_at IS NOT NULL ORDER BY done_at DESC LIMIT 1', kind), skipped = before ? (JSON.parse(before.steps) as Step[]).filter((s) => s.skipped).map((s) => s.key) : [], keep = steps.filter((s) => !skipped.includes(s.key))
    const g: Guide = { id: randomUUID(), title: d?.event.title ?? about, kind, steps: keep.length ? keep : steps, step: 0 }
    this.store(g); const j = this.begin('lead', [], 'go'); j.guide = g.id
    return { full: true, ...(d && { outside: true, sources: [{ kind: 'event', id: d.event.id, title: d.event.title }] }), text: `${isMeeting && !d ? 'I found no such meeting in your calendar, so we prepare it without its details. ' : ''}Let us do it in ${g.steps.length} steps.${skipped.length && keep.length ? ' I left out what you skipped last time.' : ''} ${this.showStep(g)} Say "done", "skip", "how", "later" for a task, or "stop".` }
  }
  private showStep(g: Guide) { return `${cap(['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'][g.step] ?? `step ${g.step + 1}`)}: ${/[?]$/.test(g.steps[g.step]!.what) ? g.steps[g.step]!.what : `${g.steps[g.step]!.what.replace(/[.]$/, '')}${/^(?:what|which|who)\b/i.test(g.steps[g.step]!.what) && g.steps[g.step]!.ask && !/[?]/.test(g.steps[g.step]!.what) ? '?' : '.'}`}` }
  private resume(about: string): Reply {
    const l = this.all('SELECT * FROM guides WHERE done_at IS NULL ORDER BY updated_at DESC LIMIT 10'), r = about ? named(about, l, (x) => x.title as string)[0] : l[0]
    if (!r) return { text: about ? `There is no open preparation for ${about}. Say "help me prepare" and what it is.` : 'No preparation is open. Say "help me prepare" and what it is.' }
    const g = this.guide(r.id)!, j = this.begin('lead', [], 'go'); j.guide = g.id
    return { full: true, text: `We stopped at step ${g.step + 1} of ${g.steps.length} for ${dot(g.title)} ${this.showStep(g)}` }
  }
  private async leadStep(j: Job, said: string, c: Command | null, cmd: Exclude<Command, string> | null, other: boolean): Promise<Reply | null> {
    const g = this.guide(j.guide!), low = said.toLowerCase().replace(/[.!?]+$/, '')
    if (!g) { this.job = null; return null }
    const s = g.steps[g.step]!, on = (say: string, acts: SavedAct[] = []): Reply => {
      g.step++
      if (g.step < g.steps.length) { this.store(g); return { full: true, acts, text: `${say} ${this.showStep(g)}` } }
      g.step = g.steps.length - 1; this.store(g, true); this.job = null
      const said = g.steps.filter((x) => x.answer), skip = g.steps.filter((x) => x.skipped).length
      if (said.length) { const n = this.p.store.createNote({ title: `Preparation: ${short(g.title, 80)}`, body: said.map((x) => `${x.what.replace(/[.]$/, '')}\n${x.answer}`).join('\n\n') }); acts.push(this.made(`Saved your answers in the note "Preparation: ${short(g.title, 60)}"`, { kind: 'note', id: n.id, title: n.title }, { do: 'deleteNote', args: [n.id] })) }
      return { acts, text: `${say} That was the last step. ${cap(g.title)} is prepared${skip ? `, except for ${skip === 1 ? 'one step' : `${skip} steps`} that you skipped` : ''}.${said.length ? ' Your answers are in a note.' : ''}` }
    }
    if (/^(?:back|go back|previous(?: step)?|the (?:last|previous) (?:one|step))$/.test(low)) { g.step = Math.max(0, g.step - 1); this.store(g); return { text: this.showStep(g) } }
    if (/^(?:again|repeat(?: that| it)?|what was (?:it|that)|say (?:it|that) again|which step)$/.test(low)) return { text: this.showStep(g) }
    if (/^(?:how(?: do i do (?:that|it|this))?|why|explain(?: it| that)?|what do you mean|help)$/.test(low)) return { text: s.how ? `${dot(s.how)} Say "done" when you have it.` : 'Take the time you need, and say "done" when you have it.' }
    if (/^(?:what(?:'s| is) (?:left|next|still open)|how many(?: steps)?(?: are)?(?: left)?|the rest)$/.test(low)) { const l = g.steps.slice(g.step); return { text: `${l.length === 1 ? 'Only this one is left' : `${l.length} steps are left`}: ${l.map((x) => short(x.what.split(/[.?]/)[0]!, 70)).join('; ')}.` } }
    if (/^(?:skip|next|not needed|leave it out|i don'?t need (?:that|it))(?: (?:it|this|that|step|one))*$/.test(low)) { s.skipped = /^next/.test(low) ? undefined : true; return on('OK.') }
    if (/^(?:done|ok|okay|ready|finished|got it|i have it|yes|that'?s done|it'?s done|did it|i did)$/.test(low) || c === 'yes') { if (s.ask && !s.answer) return { text: 'Tell me in a few words, or say "skip".' }; s.done = true; return on('Good.') }
    const later = low.match(/^(?:(?:do (?:it|that|this) )?later|(?:make|add) (?:it |that |this )?(?:as )?a task|task|remind me(?: (?:of|about) (?:it|that))?)(?: (?:for |on |at )?(.+))?$/)
    if (later) { const when = later[1] ? readWhen(later[1], this.now()) : null, r = await this.host.act('add_task', { title: short(s.what.split(/[.?]/)[0]!, 200), when: when ? `${when.day}${when.time ? ` ${when.time}` : ''}` : inDays(this.now(), 1) }); if (typeof r === 'string') return { text: r }; return on(dot(r.act.text), [r.act]) }
    if (!s.ask || (other && cmd?.tool !== 'add_note') || /^(?:what|when|where|who|how|is|are|can|could|do|does|did)\b.*\?$/i.test(said)) return null
    s.answer = [s.answer, cap(said.trim())].filter(Boolean).join('\n'); s.done = true
    return on('Noted.')
  }

  // The evening
  private evening(): Reply {
    const d = this.p.day?.get()
    if (!d) return { text: 'That is not available here.' }
    const done = this.p.today().doneToday, j = this.begin('evening', [], 'open'); j.open = d.unfinished.map((t) => t.id)
    const first = done.length ? `You finished ${done.length === 1 ? 'one task' : `${done.length} tasks`} today: ${done.slice(0, 4).map((t) => short(t.title, 60)).join(', ')}${done.length > 4 ? ` and ${done.length - 4} more` : ''}.` : 'No task was finished today. That happens.'
    if (!d.unfinished.length) { const r = this.unclear(j); return { ...r, text: `${first} Nothing is left open. ${r.text}` } }
    return { full: true, sources: d.unfinished.slice(0, 8).map((t) => ({ kind: 'task', id: t.id, title: t.title })), text: `${first} ${d.unfinished.length === 1 ? `"${short(d.unfinished[0]!.title, 70)}" is` : `${d.unfinished.length} are`} still open${d.unfinished.length > 1 ? `: ${d.unfinished.slice(0, 5).map((t) => short(t.title, 60)).join(', ')}` : ''}. Shall I move ${d.unfinished.length === 1 ? 'it' : 'them'} to tomorrow?` }
  }
  private async eveningStep(j: Job, said: string, c: Command | null, other: boolean): Promise<Reply | null> {
    if (j.step === 'open') {
      const only = said.match(/^(?:only|just) (.+)$/i)?.[1], tasks = j.open!.map((x) => this.p.store.getTask(x)).filter((t) => t && !t.completedAt).map((t) => t!), l = only ? named(only, tasks, (t) => t.title) : tasks, w = readWhen(said.replace(/^(?:no,? |yes,? |move (?:them|it|all) )*(?:to |on )?/i, ''), this.now())
      if (c !== 'yes' && c !== 'no' && !only && !NEXT.test(said) && !w) return other ? null : { text: 'Shall I move what is open to tomorrow? Say yes, no, or a day.' }
      if (only && !l.length) return { text: 'Which of the open tasks?' }
      const acts: SavedAct[] = []
      if ((c === 'yes' || only || w) && l.length) {
        const day = w?.day ?? (() => { const x = this.now(); return toDay(new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1)) })(), was = l.map((t) => [t.id, t.dueDate, t.dueTime])
        for (const t of l) this.p.store.updateTask(t.id, { dueDate: day, dueTime: t.dueTime })
        acts.push(this.made(`Moved ${l.length === 1 ? `"${short(l[0]!.title, 60)}"` : `${l.length} tasks`} to ${dayLabel(day, toDay(this.now())).toLowerCase()}`, null, { do: 'moveTasks', args: [was] }))
      }
      const r = this.unclear(j)
      return { ...r, acts, text: `${acts.length ? dot(acts[0]!.text) : 'They stay where they are.'} ${r.text}` }
    }
    if (other && j.step !== 'about') return null
    const day = toDay(this.now()), old = this.p.day!.get().note, skip = c === 'no' || NEXT.test(said) || /^(?:nothing|no,? nothing|not really)[.!]*$/i.test(said)
    if (j.step === 'about') {
      const e = this.p.calStore.detail(j.item!)
      if (e && !skip) { this.p.calStore.saveNotes(e.event.id, cap(said)); const c2 = e.people[0]?.cards[0]; if (c2) this.p.crm.addLog(c2.id, 'meeting', cap(said)) }
      j.step = 'note'
      return { text: `${skip ? 'OK.' : 'Noted.'} Anything else to remember about today?` }
    }
    if (c === 'yes') return { text: 'What is it?' }
    if (!skip) this.p.day!.save(day, { note: [old, cap(said)].filter(Boolean).join('\n') })
    this.p.day!.save(day, { reviewed: true }); this.job = null
    const d = this.p.day!.get(), first = d.tomorrow.filter((e) => !e.allDay)[0], n = d.tomorrowTasks.length
    return { text: `${skip ? '' : 'Noted. '}Tomorrow you have ${n ? (n === 1 ? 'one task' : `${n} tasks`) : 'no task yet'}${first ? `, and the first appointment is ${short(first.title, 60)} at ${timeLabel(new Date(first.start).toTimeString().slice(0, 5))}` : ''}. Have a good evening.` }
  }
  /** One question about a meeting of today that has no notes. */
  private unclear(j: Job): Reply {
    const d = toDay(this.now()), e = this.p.calStore.list(d, d).filter((x) => !x.allDay && x.people.length && Date.parse(x.end) < this.now().getTime() && !this.p.calStore.detail(x.id)?.notes.trim())[0]
    if (e) { j.step = 'about'; j.item = e.id; return { text: `What came out of ${short(e.title, 60)}?` } }
    j.step = 'note'
    return { text: 'Anything to remember about today?' }
  }
}
