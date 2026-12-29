import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { VoicePrefs } from '@shared/assistant'
import { nameIn } from '@shared/sounds'
import { afterName, bareWords, calledBy, enough, likeness, makePrint, overWords, phones, wakeWords } from '@shared/wake'
import { keepsScreenOn } from '../src/main/services/computer'
import { Ear } from '../src/main/services/ear'

const dir = mkdtempSync(join(tmpdir(), 'asistoo-ear-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
/** A voice as a direction, with a little change from sentence to sentence. */
const voice = (who: number, wobble = 0) => { const v = Array.from({ length: 8 }, (_, i) => (i === who ? 1 : i === 7 ? wobble : 0)), n = Math.hypot(...v); return v.map((x) => x / n) }

describe('the name', () => {
  it.each([['Hey Asistoo, what is next?', 'What is next?'], ['Hey assist two what is my day', 'What is my day'], ['Asistoo open the calendar', 'Open the calendar'], ['hey a sis too remind me to call Rahim', 'Remind me to call Rahim'], ['Remind me to call Rahim', 'Remind me to call Rahim'], ['What is next?', 'What is next?'], ['Hey Asistoo', '']])('%s', (t, rest) => expect(afterName(t, 'Asistoo')).toBe(rest))
  it('works for other names', () => { expect(afterName('Hey Buddy, add a task', 'Buddy')).toBe('Add a task'); expect(afterName('Hey Robin call Robert', 'Robin')).toBe('Call Robert') })
  it('writes sounds for the wake word', () => { expect(phones('bˈʌdi')).toEqual(['B', 'AH1', 'D', 'IY0']); expect(wakeWords('Buddy', 'bˈʌdi')).toBe('HH EY1 B AH1 D IY0 :1.5 #0.2 @WAKE\nHH EY1 B AH1 D IY1 :1.5 #0.2 @WAKE\n'); expect(() => wakeWords('Al', 'æl')).toThrow(/too short/) })
  it.each(['stop', 'never mind', "that's all, thanks", 'Goodbye.'])('%s ends the talk', (t) => expect(enough(t)).toBe(true))
  it.each(['stop the timer', 'nothing is due today', 'close the calendar'])('%s does not', (t) => expect(enough(t)).toBe(false))
})
describe('whose voice it is', () => {
  it('makes one print from several sentences', () => {
    const me = makePrint([voice(0, 0.1), voice(0, 0.2), voice(0, 0)])
    expect(likeness(voice(0, 0.1), me.print)).toBeGreaterThan(me.limit); expect(likeness(voice(1), me.print)).toBeLessThan(me.limit); expect(me.limit).toBeLessThanOrEqual(0.6)
    expect(() => makePrint([voice(0), voice(1), voice(2)])).toThrow(/one voice/); expect(() => makePrint([voice(0)])).toThrow(/three/)
  })
  it('lets only the owner through, and everyone when that is off', async () => {
    const saved: Record<string, string> = {}, prefs = { wake: true, mine: true, wakeName: 'Asistoo' } as VoicePrefs
    let who = 0, answer: (m: any) => void = () => {}
    writeFileSync(join(dir, 'x'), 'x')
    const ear = new Ear(dir, dir, () => prefs, { get: (k) => saved[k] ?? '', set: (k, v) => { saved[k] = v } }, () => ({ post: (m: any) => setTimeout(() => answer({ id: m.id, print: voice(who, 0.1) })), on: (f: any) => { answer = f }, kill: () => {} }), () => {}, [])
    const sound = new Float32Array(32_000).buffer
    expect(await ear.isMe(sound)).toBe(true) // nobody has been taught yet
    for (const first of [true, false, false]) await ear.teach(sound, first)
    ear.saveMe(); expect(ear.knowsMe()).toBe(true); expect(await ear.isMe(sound)).toBe(true)
    who = 3; expect(await ear.isMe(sound)).toBe(false); prefs.mine = false; expect(await ear.isMe(sound)).toBe(true); prefs.mine = true
    ear.forgetMe(); expect(ear.knowsMe()).toBe(false); expect(await ear.isMe(sound)).toBe(true)
    await expect(ear.teach(new Float32Array(3000).buffer, true)).rejects.toThrow(/too short/)
  })
})
describe('staying quiet during a video', () => {
  const line = (who: string, what: string) => `Assertion status system-wide:\n   PreventUserIdleDisplaySleep    1\nListed by owning process:\n   pid 812(${who}): [0x0001] 00:12:01 ${what} named: "Video"`
  it('knows a video from other programs', () => { expect(keepsScreenOn(line('Google Chrome', 'NoDisplaySleepAssertion'))).toBe(true); expect(keepsScreenOn(line('Asistoo Helper', 'PreventUserIdleDisplaySleep'))).toBe(false); expect(keepsScreenOn(line('backupd', 'PreventUserIdleSystemSleep'))).toBe(false) })
})

describe('the name alone', () => {
  it.each([['Maya, open my calendar.', 'Open my calendar.'], ['Maya give me this', 'Give me this'], ['Maia, open this one', 'Open this one'], ['Mya open WhatsApp', 'Open WhatsApp'], ['Hey Maya, what is next?', 'What is next?'], ['Maya.', ''], ['That is done. Maya, open Spotify', 'Open Spotify'], ['মায়া, ক্যালেন্ডার খোলো', 'ক্যালেন্ডার খোলো']])('%s', (s, want) => expect(calledBy(s, 'Maya')).toBe(want))
  it.each(['I told Maya about the form', 'Maya is coming tomorrow', "Maya's brother called", 'Maybe I will go', 'Make a list', 'My order arrived', 'Open my calendar', ''])('not meant: %s', (s) => expect(calledBy(s, 'Maya')).toBeNull())
  it('works for a long name', () => { expect(calledBy('Assist two, plan my day', 'Asistoo')).toBe('Plan my day'); expect(calledBy('Assistants need help', 'Asistoo')).toBeNull() })
  it('is listened for in every way it may be said', () => { const l = bareWords(wakeWords('Maya', 'mˈIə')).split('\n'); for (const w of ['M AY1 AH0', 'M AY1 Y AH0', 'M AY1 ER0', 'm ǎ y a']) expect(l).toContain(`${w} :1.5 #0.1 @NAME`); expect(l.length).toBeLessThan(700) })
  it('learns how one person says it', () => { const l = bareWords(wakeWords('Beta', 'bˈAɾə'), ['w èi zh ě']); expect(l.startsWith('w èi zh ě :1.5 #0.1 @NAME\n')).toBe(true); expect(l).toContain('B IY1 T AH0 :'); expect(nameIn('HH IY1 B IY1 T AA1 W AH1 T'.split(' '), 'B EY1 T AH0'.split(' '))).toBe('B IY1 T AA1'); expect(nameIn('h ēi b ī zh ǎng'.split(' '), 'B EY1 T AH0'.split(' '))).toBe('b ī zh ǎng'); expect(nameIn(['S', 'K', 'UW1', 'L'], 'B EY1 T AH0'.split(' '))).toBeNull() })
  it('needs "Hey" while it speaks itself', () => { const l = overWords(wakeWords('Beta', 'bˈAɾə')).trim().split('\n'); expect(l.every((x) => x.startsWith('HH EY1 ') && x.endsWith('@WAKE'))).toBe(true); expect(l.length).toBeGreaterThan(10) })
  it.each([['Beta. Beta.', 'Beta', ''], ['Be too.', 'Beta', ''], ['বেটা, ক্যালেন্ডার খোলো', 'Beta', 'ক্যালেন্ডার খোলো'], ['হেই বেটা', 'Beta', ''], ['बेटा, कैलेंडर खोलो', 'Beta', 'कैलेंडर खोलो'], ['Maya, please.', 'Maya', '']])('%s', (said, name, rest) => expect(calledBy(said, name)).toBe(rest))
  it.each([['Better call the bank before lunch', 'Beta'], ['But I had butter', 'Beta'], ['আমার ভাই আজ আসবে', 'Beta'], ['তুমি কোথায় যাচ্ছ', 'Maya'], ['That is a better idea', 'Beta']])('not meant: %s', (said, name) => expect(calledBy(said, name)).toBeNull())
})
it('takes the name off when it was misheard', () => { expect(afterName('Pei assistu, remind me to send the visa form', 'Asistoo')).toBe('Remind me to send the visa form'); expect(afterName('Hey assist two, what is next?', 'Asistoo')).toBe('What is next?'); expect(afterName('Please send the form to Nadia', 'Asistoo')).toBe('Please send the form to Nadia') })
