import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { quick } from '@shared/assistant'
import { core, corrected, misheard, smooth } from '@shared/spoken'

const now = new Date(2026, 11, 17, 10, 0)
describe('the way people really speak', () => {
  it.each([
    ['open uh the calendar', 'open the calendar'], ['Set a timer, um, for five minutes', 'Set a timer for five minutes'], ['Add milk, uh, eggs and bread', 'Add milk, eggs and bread'], ['open open the calendar', 'open the calendar'], ['Open the open the calendar', 'Open the calendar'], ['Remind me to to call Rahim', 'Remind me to call Rahim'],
    ['Uh, um, what is next?', 'What is next?'], ['I I need the the report', 'I need the report'], ['Add, um, milk to my list', 'Add milk to my list']
  ])('%s', (said, clean) => expect(smooth(said)).toBe(clean))
  it.each(['Play Bang Bang', 'That is very very good', 'bye bye', 'Call 555 555 123', 'Umbrella for tomorrow', 'Hummus and eggs', 'আমার কাজ কী কী আছে?', 'He went to the ER', 'no no'])('stays as it is: %s', (s) => expect(smooth(s)).toBe(s))
  it.each([
    ['Listen, can you like open my calendar, okay?', 'open my calendar'], ['Yeah, actually, I need you to play some music, bro', 'play some music'], ["Let's start a timer", 'start a timer'], ['Great, now show my tasks', 'show my tasks'], ['Would you mind to read my emails', 'read my emails']
  ])('%s', (said, wish) => expect(core(said)).toBe(wish))
  it.each(['listen to music', 'maybe tomorrow', 'I like the new website', 'look for my passport', 'good morning', 'thank you', 'yes', 'help me answer this message'])('keeps the meaning of: %s', (s) => expect(core(s)).toBe(s))
})
describe('corrections', () => {
  const does = (s: string) => quick(s, now)
  it('does what was said last', () => {
    expect(does('Open WhatsApp, no wait, Telegram')).toEqual(does('Open Telegram'))
    expect(does('Open WhatsApp, I mean, open Telegram')).toEqual(does('Open Telegram'))
    expect(does('Set a timer for five minutes, no sorry, ten minutes')).toEqual(does('Set a timer for ten minutes'))
    expect(does('Set a timer for five minutes, sorry I meant for ten minutes')).toEqual(does('Set a timer for ten minutes'))
  })
  it('is not one when nothing was corrected', () => { expect(corrected('Remind me to tell Sara sorry')).toEqual([]); expect(corrected('open the calendar')).toEqual([]) })
})
describe('misheard first words', () => {
  it.each([['Opened YouTube', 'Open YouTube'], ['Said a timer for five minutes', 'Set a timer for five minutes'], ['Plate some music', 'Play some music'], ['Reminds me to call Rahim at 4 pm', 'Remind me to call Rahim at 4 pm']])('%s', (heard, meant) => { expect(quick(meant, now)).toBeTruthy(); expect(quick(heard, now)).toEqual(quick(meant, now)) })
  it('leaves other sentences alone', () => { expect(misheard('Open the calendar')).toBeNull(); expect(quick('Said', now)).toBeNull(); expect(quick('At the university it was cold', now)).toBeNull(); expect(quick('Red is my favourite colour', now)).toBeNull() })
})
describe('words that sound the same', () => {
  it.each([['sent a remainder to call the bank tomorrow at ten', 'set a reminder to call the bank tomorrow at ten'], ["open what's up", 'open WhatsApp'], ['check my males', 'check my emails'], ['said a five minute timer', 'set a five minute timer'], ['put it on my to do least', 'put it on my to-do list']])('%s', (said, meant) => { expect(smooth(said)).toBe(meant); expect(quick(said, now)).toEqual(quick(meant, now)); if (!/^(?:put|check)/.test(said)) expect(quick(said, now)).toBeTruthy() })
  it.each(["Hey, what's up?", 'I sent the form to Nadia', 'The remainder of the money', 'He said a lot', 'send a reminder to Rahim'])('stays: %s', (s) => expect(smooth(s)).toBe(s))
})
/** Every request the app knows, said the way people say it. Before this was looked at, only half of them were understood. */
it('understands what it knows when it is said untidily', () => {
  const low = (s: string) => (/^(?:I |I'|[A-Z]{2})/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1)), end = (s: string) => s.replace(/[.?!]+$/, ''), flat = (x: unknown) => JSON.stringify(x).toLowerCase().replace(/[^a-z0-9]/g, '')
  const ways: ((s: string, w: string[]) => string)[] = [(s) => `Uh, ${low(s)}`, (s, w) => (w.length < 3 ? s : `${w[0]} uh ${w.slice(1).join(' ')}`), (s, w) => (w.length < 3 ? s : `${w[0]}, um, ${w.slice(1).join(' ')}`), (s, w) => `${w[0]} ${s}`, (s) => `Can you ${low(s)}?`, (s) => `Can you like ${low(s)}`, (s) => `Okay, ${low(s)}, okay?`, (s) => `Actually, ${low(s)}`, (s) => `Yeah, ${low(s)}`, (s) => `Listen, ${low(s)}`, (s) => `Would you mind to ${low(s)}`, (s) => `${end(s)}, bro`, (s) => `Quickly ${low(s)}`, (s) => `You have to ${low(s)}`, (s) => `Wait, ${low(s)}`]
  const l = readFileSync(join(__dirname, 'requests.txt'), 'utf8').split('\n').filter((x) => /^[A-Za-z]/.test(x)).map((x) => x.split(' => ')[0]!).filter((x) => !/^(?:okay|so|hey|please|can|could|I |i |I'|u+[hm]+|what|how|when|where|who|which|is|are|do|does|will|did|am|my|the|any|should|why|yes|no|more|next|that|this|there|a|an|and|now|ok|good|hi|hello|thank|thanks|it|listen)\b/i.test(x))
  let all = 0, right = 0
  for (const s of l) { const c = quick(s, now); if (!c) continue; for (const f of ways) { all++; if (flat(quick(f(s, s.split(' ')), now)) === flat(c)) right++ } }
  expect(all).toBeGreaterThan(4000); expect(right / all).toBeGreaterThan(0.95)
})
