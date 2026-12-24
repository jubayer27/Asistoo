import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { VoicePrefs } from '@shared/assistant'
import { afterName, bareWords, calledBy, enough, likeness, makePrint, phones, wakeWords } from '@shared/wake'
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
  it('is listened for next to the one with Hey', () => expect(bareWords(wakeWords('Maya', 'mˈIə'))).toBe('M AY1 AH0 :1.5 #0.2 @NAME\nM AY1 Y AH0 :1.5 #0.2 @NAME\nM AY1 AH1 :1.5 #0.2 @NAME\nM AY1 Y AH1 :1.5 #0.2 @NAME\n'))
})
it('takes the name off when it was misheard', () => { expect(afterName('Pei assistu, remind me to send the visa form', 'Asistoo')).toBe('Remind me to send the visa form'); expect(afterName('Hey assist two, what is next?', 'Asistoo')).toBe('What is next?'); expect(afterName('Please send the form to Nadia', 'Asistoo')).toBe('Please send the form to Nadia') })
