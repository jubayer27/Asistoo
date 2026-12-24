import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { complete } from '../src/shared/assistant'
import { carryOn, easy, unbroken } from '../src/shared/speaking'
import { plain, pronouncer, sound } from '../src/main/services/pronounce'
import { Speaker } from '../src/main/services/speaker'
import { phrases, reader, sentences, spokenIn } from '../src/shared/speaking'

describe('text for speaking', () => {
  it('cuts answers into sentences', () => {
    expect(sentences('Good morning. Dr. Rahman called at 4 p.m. Call back?\n- **Visa** check\n2. [Open](https://x.y) it')).toEqual(['Good morning.', 'Dr. Rahman called at 4 p.m.', 'Call back?', 'Visa check.', 'Open it.'])
    expect(sentences('  \n--\n')).toEqual([])
    const long = sentences(`${'one two three, '.repeat(60)}end.`)
    expect(long.every((s) => s.length <= 240)).toBe(true); expect(long.join(' ').match(/three/g)).toHaveLength(60)
  })
  it('gives the same pieces while the text grows', () => {
    const text = 'To write a strong statement, focus on your own story and clear goals. Keep it short. Dr. Rahman can help, e.g. with examples.', said: string[] = []
    for (let i = 1; i <= text.length; i++) { const now = phrases(text.slice(0, i), false); expect(now.slice(0, said.length)).toEqual(said); said.push(...now.slice(said.length)) }
    expect(phrases(text)[0]).toBe('To write a strong statement,'); expect(phrases(text).slice(0, said.length)).toEqual(said); expect(phrases(text).join(' ')).toBe(text)
  })
  it('reads every piece once, also with lists, and only the main part of a long answer', () => {
    const list = 'To write a strong statement, focus on these points:\n\n1. Start with a story: say why. Use one.\n2. Be clear.\n\nShall I draft it?'
    for (const [step, max] of [[1, 20], [3, 20], [7, 20], [1, 3]] as const) {
      const r = reader(max), said: string[] = []
      for (let i = step; i <= list.length; i += step) said.push(...r.more(list.slice(0, i).trim()))
      said.push(...r.end(list))
      expect(said).toEqual(max === 3 ? [...phrases(list).slice(0, 3), 'The rest is on the screen.'] : phrases(list))
    }
    const r = reader(); expect(r.more('I will look. Then')).toEqual(['I will look.']); expect(r.more('You have')).toEqual([]); expect(r.more('You have two. And')).toEqual(['You have two.']); expect(r.end('Added the task.')).toEqual(['Added the task.'])
  })
  it('knows the language by its letters', () => { expect(spokenIn('Hello')).toBe('en'); expect(spokenIn('আগামীকাল')).toBe('bn'); expect(spokenIn('It costs ৳500')).toBe('en') })
  it.each([
    ['Call at 4:00 PM.', 'Call at four PM.'], ['at 9:05 am', 'at nine oh five AM'], ['at 10:30pm, then', 'at ten thirty PM, then'], ['I am here', 'I am here'],
    ['It costs $1,250.50', 'It costs one thousand two hundred fifty dollars fifty'], ['৳500', 'five hundred taka'], ['GPA 3.75/4', 'GPA three point seven five out of four'], ['80% of 12', 'eighty percent of twelve'],
    ['on 17 Dec 2026', 'on seventeen December twenty twenty-six'], ['Dec 3rd', 'December third'], ['in 2005', 'in two thousand five'], ['3-5 days', 'three to five days'], ['Mail ali@x.com', 'Mail ali at x dot com'], ['See https://a.b/c?d=1 now', 'See a link now'],
    ['Call 01712345678', 'Call zero one seven, one two three, four five six, seven eight'], ['“Café” — today', 'Cafe, today'], ['I may come', 'I may come'], ['Moved to 4 pm. Then rest', 'Moved to four PM. Then rest'], ['by 4 p.m.', 'by four PM.'], ['3.5-4.5 hours', 'three point five to four point five hours']
  ])('writes out %s', (from, to) => expect(plain(from)).toBe(to.replace(/-/g, ' ')))
})

describe('pronunciation', () => {
  const lex = ['student s t ˈ u d ᵊ n t', 'open ˈ O p ᵊ n', 'reply ɹ ə p l ˈ I', 'call k ˈ ɔ l', 'stop s t ˈ ɑ p', 'add ˈ æ d', 'make m ˈ A k', 'check ʧ ˈ ɛ k', 'list l ˈ ɪ s t', 'b b ˈ i', 'c s ˈ i', 'i ˈ I', 'four f ˈ ɔ ɹ'].join('\n'), say = pronouncer(lex, "abcdefhijklmnopqrstuvwxyzæɑɔəɛɡɪŋɹʃʊʌʒʤʧˈˌᵊᵻAIOWYuðɐ .,!?")
  it.each([['students', 'stˈudᵊnts'], ['opened', 'ˈOpᵊnd'], ['replies', 'ɹəplˈIz'], ['stopped', 'stˈɑpt'], ['added', 'ˈædᵻd'], ['making', 'mˈAkɪŋ'], ['checklist', 'ʧˈɛklˌɪst'], ['BBC', 'bˈi bˈi sˈi'], ['Call 4.', 'kˈɔl fˈɔɹ.']])('says %s', (w, p) => expect(say(w)).toBe(p))
  it('never leaves a word out', () => { for (const w of ['Rahim', 'Tania', 'Nusrat', 'Chowdhury', 'Mymensingh', 'Xyz', "Rahim's", 'Uniapply']) expect(say(w), w).toMatch(/[a-zɑ]/) })
  it('sounds out names', () => { expect(sound('Rahim')).toBe('ɹəhˈim'); expect(sound('Tania')).toBe('tˈɑniə'); expect(sound('Nusrat')).toBe('nusɹˈɑt') })
})

describe('natural voice', () => {
  it('downloads its files, reads English only, and can be removed', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'asistoo-speak-')), data: Record<string, Buffer> = { 'a.txt': Buffer.from('one'), 'b.bin': Buffer.alloc(200_000, 3) }, sent: any[] = [], prefs = { voice: 'heart', speed: 1 }
    let bad = true, asked: string[] = []
    const s = createServer((q, r) => { const n = q.url!.slice(1); asked.push(n); r.end(bad && n === 'b.bin' ? Buffer.alloc(200_000, 4) : data[n]) }); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
    const files = Object.entries(data).map(([name, b]) => ({ name, bytes: b.length, sha: createHash('sha256').update(b).digest('hex') }))
    const v = new Speaker(join(dir, 'k'), () => prefs, () => { let hear = (_: any) => {}; return { post: (m: any) => { sent.push(m); queueMicrotask(() => hear({ id: m.id, audio: new ArrayBuffer(8), rate: 24000 })) }, on: (f) => { hear = f }, kill: () => {} } }, () => {}, `http://127.0.0.1:${(s.address() as any).port}`, files)
    expect(await v.say('Hello.')).toBeNull()
    await v.download(); expect(v.state()).toMatchObject({ ready: false, percent: null, error: expect.stringContaining('damaged') })
    bad = false; asked = []; await v.download()
    expect(asked).toEqual(['b.bin']); expect(v.state()).toMatchObject({ ready: true, error: '' })
    expect(await v.say('Hello.')).toMatchObject({ rate: 24000 }); expect(sent[0]).toMatchObject({ sid: 3, british: false, text: 'Hello.' })
    expect(await v.say('আজ')).toBeNull()
    prefs.voice = 'system'; expect(await v.say('Hello.')).toBeNull(); expect(sent).toHaveLength(1)
    await expect(v.say('x'.repeat(500))).rejects.toThrow()
    v.remove(); expect(v.ready()).toBe(false)
    v.stop(); s.close(); rmSync(dir, { recursive: true, force: true })
  })
})

describe('writing along while the user speaks', () => {
  it('adds the last words of the quick model where both agree', () => {
    expect(carryOn('Remind me to call Rahim.', 'remind me to call raheem tomorrow at 4.')).toEqual({ text: 'Remind me to call raheem tomorrow at 4.', rest: ['raheem', 'tomorrow', 'at', '4.'] })
    expect(carryOn('Remind me to call Rahim about the visa.', 'remind me to call raheem about the visa tomorrow at 4.')).toEqual({ text: 'Remind me to call Rahim about the visa tomorrow at 4.', rest: ['tomorrow', 'at', '4.'] })
    expect(carryOn('Please send the visa fo', 'please send the visa form today')).toEqual({ text: 'Please send the visa form today', rest: ['form', 'today'] })
    expect(carryOn('What do I have tomorrow?', 'what do I have tomorrow?')!.text).toBe('What do I have tomorrow?'); expect(carryOn('', 'hello there')).toBe(null); expect(carryOn('Please send the visa form', 'he said the pizza for him today')).toBe(null)
  })
  it('leaves names, big numbers and long ends to the accurate model', () => {
    const near = (w: string) => w === 'raheem'
    expect(easy(['tomorrow', 'at', '4.'], near)).toBe(true); expect(easy(['on', 'Friday'], near)).toBe(true); expect(easy(['and', 'Nadia'], near)).toBe(false); expect(easy(['raheem'], near)).toBe(false); expect(easy(['to', '50'], near)).toBe(false); expect(easy('a b c d e f g h i'.split(' '), near)).toBe(false)
    expect(unbroken('Hey, assistu. Remind me to send the form on Friday.')).toBe(true); expect(unbroken('Remind me to send the visa form too. The university on Friday.')).toBe(false)
  })
  it.each([['What do I have tomorrow?', true], ['Remind me to call Rahim tomorrow at 4', true], ['Yes', true], ['Speak slower', true], ['Remind me to call Rahim', false], ['Take a note that the fee is due', false], ['Set my signature to best regards', false], ['I was thinking about', false]])('%s: complete %s', (t, yes) => expect(complete(t)).toBe(yes))
})
