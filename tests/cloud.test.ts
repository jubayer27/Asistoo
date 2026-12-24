import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { chatModels, general, goesOn, worthTrying } from '@shared/cloud'
import { openApp, type Db } from '../src/main/db/open'
import { Ai } from '../src/main/services/ai'
import { Cloud } from '../src/main/services/cloud'
import { MailStore } from '../src/main/services/mail-store'
import { Store } from '../src/main/services/store'
import { Crm } from '../src/main/services/crm'
// @ts-expect-error plain JavaScript helper
import { startCloud } from './cloud-server.mjs'

let dir: string, db: Db, server: any, cloud: Cloud, store: MailStore, time: number
const box = { available: () => true, seal: (t: string) => Buffer.from(t).reverse(), open: (b: Buffer) => Buffer.from(b).reverse().toString() }
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }); server = await startCloud(); store = new MailStore(db, () => new Date()); time = 1e12
  const crm = new Crm(db, new Store(db, () => new Date()), () => new Date()), line = crm.createPipeline('students')
  crm.createCard({ pipelineId: line, person: { name: 'Rahim Sample', organisation: 'Blue Harbour College' } })
  cloud = new Cloud(db, { get: (k) => store.setting(k), set: (k, v) => store.setSetting(k, v) }, box, () => {}, server.url, () => time)
})
afterEach(async () => { await server.stop(); db.close(); rmSync(dir, { recursive: true, force: true }) })
const connect = () => cloud.connect({ provider: 'nvidia', key: server.key })
const ask = (q: string) => cloud.ask('questions', q, [{ role: 'user', content: q }])

it.each(['Why is the sky blue?', 'What is the capital of Japan?', 'Explain quantum computing to me in simple words', 'Can you explain how a jet engine works?', 'How do I boil an egg?', 'Tell me about the history of Malaysia', 'Compare Python and Rust', 'What is the difference between a virus and a bacterium?', 'Write a short poem about the sea', 'Give me five ideas for a healthy breakfast', 'how do you say thank you in Malay'])('may leave the computer: %s', (q) => expect(general(q)).toBe(true))
it.each(['What are my tasks today?', 'Who is waiting for a reply?' + ' Check the inbox', 'What did he say about the offer?', 'Explain this to me', 'What does this mean?', 'Tell me about my students', 'What did I tell you about the loan?', 'Summarise the last email', 'What is on the calendar on Friday?', 'What is my passport number?', 'Write an email to the university', 'Why did we lose the client?', 'Explain the file on my desktop', 'What is john@example.com about?', 'Who called from +60 12 345 6789?', 'What does the key sk-abc123def456ghi789 open?', 'Open Safari', 'Call the bank', 'How does it work?', 'What do you know about me?', 'What should I do now?', 'How much did I spend on food?', 'Remind me to drink water', 'What is in the notes about the visa?', 'What can you do?'])('stays here: %s', (q) => expect(general(q)).toBe(false))
it('knows a question that goes on with the answer before', () => {
  expect(['Explain it more simply', 'Why is that?', 'Tell me more', 'Give me an example', 'can you explain that again'].map(goesOn)).toEqual([true, true, true, true, true])
  expect(['Explain it to Rahim', 'Tell me more about my students', 'Why did he say that?'].map(goesOn)).toEqual([false, false, false])
})
it('tries only models that can talk, and the good ones first', () => {
  expect(chatModels(server.models)).toEqual(['z-ai/glm-5.3-flash', 'qwen/qwen4-35b-a3b', 'slow/model-70b'])
  expect(worthTrying(['a/tiny', 'qwen/qwen4-35b-a3b', 'z-ai/glm-5.3-flash'])[0]).toBe('z-ai/glm-5.3-flash')
})
it('is off until it is connected, and keeps a key only when it works', async () => {
  expect([cloud.isOn(), await ask('Why is the sky blue at noon?')]).toEqual([false, null])
  await expect(cloud.connect({ provider: 'nvidia', key: 'wrong-key-123' })).rejects.toThrow('did not accept this key')
  expect(cloud.connected()).toBe(false)
  await connect()
  expect(cloud.state()).toMatchObject({ on: true, provider: 'nvidia', model: 'z-ai/glm-5.3-flash', uses: { questions: true, web: true, writing: false } })
  // The key is in neither what the screen gets nor what is stored.
  expect(JSON.stringify(cloud.state()) + store.setting('cloud')).not.toContain(server.key)
  cloud.forget(); expect([cloud.connected(), store.setting('cloud'), store.setting('cloud_sent')]).toEqual([false, '', ''])
})
it('answers a general question and writes down what was sent', async () => {
  await connect(); server.reply = 'Light is scattered.'; const seen: string[] = []
  expect(await cloud.ask('questions', 'Why is the sky blue at noon?', [{ role: 'user', content: 'Why is the sky blue at noon?' }], { onText: (t) => seen.push(t) })).toBe('Light is scattered.')
  expect(seen.at(-1)).toBe('Light is scattered.'); expect(seen.join()).not.toContain('secret')
  expect(cloud.state().sent).toMatchObject([{ text: 'Why is the sky blue at noon?', use: 'questions', ok: true }])
})
it('never sends anything about somebody the user knows', async () => {
  await connect()
  for (const q of ['What is the best university for Rahim?', "Explain Rahim's visa rules", 'Tell me about Blue Harbour College']) expect(await ask(q), q).toBeNull()
  for (const use of ['web', 'writing'] as const) { await cloud.set({ uses: { questions: true, web: true, writing: true } }); expect(cloud.may(use, 'A story about Rahim')).toBe(false); expect(cloud.may(use, 'Write to a@b.com')).toBe(false); expect(cloud.may(use, 'Study in Malaysia')).toBe(true) }
  // Also not as a follow-up.
  expect(await cloud.ask('questions', 'Tell Rahim', [{ role: 'user', content: 'x' }], { follows: true })).toBeNull()
  expect(server.asked).toEqual([])
})
it('uses only what is switched on', async () => {
  await connect(); await cloud.set({ uses: { questions: false, web: true, writing: false } })
  expect([cloud.may('questions', 'Why is the sky blue?'), cloud.may('web', 'Study in Malaysia'), cloud.may('writing', 'Study in Malaysia')]).toEqual([false, true, false])
  await cloud.set({ on: false }); expect(cloud.may('web', 'Study in Malaysia')).toBe(false)
})
it('leaves the work to the local AI for a minute when the service fails', async () => {
  await connect(); server.status = 429
  expect(await ask('Why is the sky blue at noon?')).toBeNull(); expect(cloud.state().problem).toMatch(/free limit/)
  server.status = 200; expect(await ask('Why is the sky blue at noon?')).toBeNull(); expect(server.asked).toEqual([])
  time += 61_000; expect(await ask('Why is the sky blue at noon?')).toContain('stand-in'); expect(cloud.state().problem).toBe('')
  server.cut = true; expect(await ask('Why is the sky blue at noon?')).toBeNull()
})
it('works with services that do not know the switch for thinking', async () => { server.plainOnly = true; await connect(); expect(cloud.isOn()).toBe(true) })
it('does not carry the key to another address', async () => { server.redirect = 'http://127.0.0.1:1/v1/models'; await expect(connect()).rejects.toThrow('could not be reached') })
it('takes only encrypted addresses', async () => { for (const url of ['http://example.com/v1', 'ftp://x', '', 'https://u:p@example.com/v1']) await expect(cloud.connect({ provider: 'other', key: server.key, url })).rejects.toThrow('starting with https') })
it('sends public pages, and never the page the user has open or an email', async () => {
  await connect(); server.reply = 'Here: {"found":true,"answer":"The fee is 80.","used":[1],"differ":false}'
  const ai = new Ai(() => 'auto', 'http://127.0.0.1:1', undefined, cloud), pages = [{ n: 1, title: 'Fees', text: 'The fee is 80.' }]
  expect(await ai.fromPages('What does the visa cost', pages, false, true)).toMatchObject({ found: true, answer: 'The fee is 80.' })
  const sent = server.asked.length
  await expect(ai.fromPages('What does this page say', pages)).rejects.toThrow('Ollama')
  await expect(ai.summarise('Hello')).rejects.toThrow('Ollama'); await expect(ai.steps('Call the bank')).rejects.toThrow('Ollama'); await expect(ai.document('Letter')).rejects.toThrow('Ollama')
  await expect(ai.chat([{ role: 'user', content: 'Hello' }], [])).rejects.toThrow('Ollama')
  // An answer that does not fit the form is done again by the local AI.
  server.reply = 'I cannot do that'; await expect(ai.fromPages('What does the visa cost', pages, false, true)).rejects.toThrow('Ollama')
  expect(server.asked.length).toBe(sent + 1)
})
it('goes through the assistant: general questions out, private and changing ones not', async () => {
  const { Assistant } = await import('../src/main/services/assistant'), { Agent } = await import('../src/main/services/agent'), { CalendarStore } = await import('../src/main/services/calendar-store'), { Learning } = await import('../src/main/services/learning'), { Content } = await import('../src/main/services/content'), { Web } = await import('../src/main/services/web')
  const now = () => new Date(2026, 11, 24, 10), nothing = () => {}, s = new Store(db, now), crm = new Crm(db, s, now), calStore = new CalendarStore(db, now), learning = new Learning(db, now), local: string[] = []
  const ai = { chat: async (m: { content: string }[]) => { local.push(m.at(-1)!.content); return { role: 'assistant', content: 'From this computer.' } }, status: async () => ({ model: 'x' }), prepare: async () => {}, pick: async () => [] } as any
  const content = new Content(db, new Web(), ai, nothing, now), today = () => ({}) as any, agent = new Agent(db, { store: s, crm, mailStore: store, calStore, content, today }, now)
  const a = new Assistant(db, { cloud, agent, store: s, crm, mailStore: store, calStore, calendar: {}, learning, content, ai, computer: { apps: () => [] }, mail: {}, search: () => [], today } as any, nothing, now, async () => {})
  await connect(); server.reply = 'Because the sun lights one half of it.'
  const say = async (q: string) => (await a.ask(q)).message
  expect(await say('Why does the moon change its shape?')).toMatchObject({ text: 'Because the sun lights one half of it.', cloud: 'z-ai/glm-5.3-flash' })
  // Only the question goes out, without anything about the user.
  expect(server.asked[0].messages).toHaveLength(2)
  expect(await say('Explain it more simply')).toMatchObject({ cloud: 'z-ai/glm-5.3-flash' }); expect(server.asked[1].messages).toHaveLength(4)
  for (const q of ['What did Rahim say about the moon?', 'Which of my friends like the moon?', 'What are the latest fees for a visa?']) { const m = await say(q); expect(m.cloud, q).toBeUndefined() }
  expect(server.asked).toHaveLength(2)
  // Then the local AI answered, so there is nothing to go on with.
  await say('Explain it more simply'); expect(server.asked).toHaveLength(2)
  // What the user told is answered from there.
  server.status = 500; expect((await say('How does a jet engine work?')).text).toBe('From this computer.')
}, 20_000)
