import { mkdtempSync, rmSync, statSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openApp, type Db } from '../src/main/db/open'
import type { Incoming } from '../src/main/services/mail-client'
import { MailStore } from '../src/main/services/mail-store'
import { Store } from '../src/main/services/store'
import { parseEnquiry } from '../src/shared/enquiry'
import { splitQuoted } from '../src/shared/mail'

// A large mailbox must not slow the app down. MAILS=5000 measures with more.
const N = Number(process.env.MAILS ?? 800), now = new Date(2026, 11, 21, 9)
const WORDS = 'application university offer passport tuition deadline intake student document visa meeting invoice campaign schedule partner agency scholarship transcript interview semester payment receipt newsletter discount update account travel report video channel'.split(' ')
let seed = 7
const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }, text = (n: number) => Array.from({ length: n }, () => WORDS[rnd(WORDS.length)]! + (rnd(9) ? '' : rnd(9999))).join(' ')
export const mail = (i: number): Incoming => { const auto = i % 3 > 0, thread = i % 5 ? i : Math.max(0, i - 5); return { uid: i + 1, messageId: `<m${i}@x>`, refs: thread === i ? [] : [`<m${thread}@x>`], threadKey: `t${thread}`, from: { name: `Person ${i % 200}`, email: `p${i % 200}@example.com` }, replyTo: '', to: ['me@example.com'], cc: [], subject: text(6), date: new Date(now.getTime() - i * 600_000), text: text(auto ? 900 : 200), seen: i > 60, auto, invite: false, files: [] } }
// One newsletter with a long run of invisible spaces once kept the whole app busy for hours.
describe('text that is slow to read', () => {
  const many = (s: string, n = 20_000) => s.repeat(Math.ceil(n / s.length)).slice(0, n)
  const nasty: Record<string, string> = {}
  for (const p of [' ', '\u00a0', '\u00a0\u200c', '\t', 'a', 'aB3', '1', '1 ', '12.', '-', '- ', '*', '* ', '•', '>', '> ', ':', ': ', 'a:', '@', 'a@', 'a.', 'a@b.', '<', 'word ', 'word  ', 'On ', 'wrote:', "I'm A", 'A ', '=\u200b', '__', '\n', '\n ', '\n> ', '17/12/26, ']) for (const [a, b] of [['', ''], ['', 'x'], ['Name: ', 'x'], ['Hello', ':'], ['17/12/26, 10:30', 'x'], ['On ', 'x'], ['x@', ' ']] as const) nasty[`${a}|${JSON.stringify(p)}|${b}`] = a + many(p) + b
  it.each([['an enquiry', (t: string) => parseEnquiry(t, [])], ['a quoted reply', splitQuoted]] as const)('never takes long to look for %s', (_, read) => {
    const slow: string[] = []
    for (const [k, t] of Object.entries(nasty)) { let ms = 1e9; for (let i = 0; i < 3 && ms > 250; i++) { const at = performance.now(); read(t); ms = Math.min(ms, performance.now() - at) } // another program may get in between
      if (ms > 250) slow.push(`${k}: ${Math.round(ms)} ms`) }
    expect(slow).toEqual([])
  }, 60_000)
})
describe('speed with a large mailbox', () => {
  let dir: string, db: Db, m: MailStore, s: Store, account: string
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }); s = new Store(db, () => now); m = new MailStore(db, () => now); account = m.addAccount({ email: 'me@example.com', name: 'Me', imapHost: 'x', imapPort: 1, smtpHost: 'x', smtpPort: 1 }, Buffer.from('x')) })
  afterAll(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
  it('takes in new mail as fast at the end as at the start', () => {
    const times: number[] = []
    for (let i = 0; i < N; i++) { const at = performance.now(); m.add(account, 'inbox', mail(i), true); times.push(performance.now() - at) }
    const avg = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1]!, q = Math.floor(N / 8), first = avg(times.slice(0, q)), last = avg(times.slice(-q)), t = (f: () => unknown) => { const at = performance.now(); f(); return +(performance.now() - at).toFixed(1) }
    const say = { mails: N, total: Math.round(times.reduce((a, b) => a + b, 0)), first: +first.toFixed(2), last: +last.toFixed(2), longest: Math.round(Math.max(...times)), file: `${Math.round(statSync(join(dir, 'a.db')).size / 1e6)} MB`, attention: t(() => m.attention()), list: t(() => m.list({ box: 'inbox' })), counts: t(() => m.counts()), search: t(() => s.search('scholarship')), fill: t(() => { while (m.indexSome(3)); }), found: s.search('scholarship').length, newTask: t(() => s.createTask({ title: 'Call Rahim' })) }
    writeSync(2, `${JSON.stringify(say)}\n`)
    expect(last).toBeLessThan(first * 3 + 2)
  }, 300_000)
})
