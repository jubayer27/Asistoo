// Checks in the real app that it can always be stopped and interrupted while it speaks, and that other voices start nothing. Nothing is shown, heard or recorded: generated speech takes the place of the microphone.
// SMOKE_VOICE=/path/to/speech node scripts/smoke-stop.mjs
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'

// On a computer in Low Power Mode, SLOW=3 waits longer for answers. How fast it stops is measured all the same.
const SLOW = Number(process.env.SLOW ?? 1)
const data = mkdtempSync(join(tmpdir(), 'asistoo-stop-')), models = process.env.SMOKE_VOICE, errors = [], RATE = 16_000
if (!models) throw new Error('Set SMOKE_VOICE to the folder with the models')
mkdirSync(join(data, 'speech')); for (const f of ['ggml-base-q5_1.bin', 'ggml-large-v3-turbo-q5_0.bin', 'kokoro', 'listen']) symlinkSync(join(models, f), join(data, 'speech', f))
const app = await _electron.launch({ args: ['.', '--use-mock-keychain', '--mute-audio', '--use-fake-device-for-media-stream'], env: { ...process.env, ASISTOO_UNSEEN: '1', ASISTOO_COMPUTER: 'stand-in', ASISTOO_OLLAMA_URL: 'http://127.0.0.1:9', ASISTOO_DATA_DIR: data } })
const page = await app.firstWindow(); page.setDefaultTimeout(20_000); page.on('pageerror', (e) => errors.push(e.message)); await page.waitForFunction(() => window.asistoo)
const slower = (a) => Array.from({ length: Math.floor(a.length / 1.5) }, (_, i) => { const p = i * 1.5, j = Math.floor(p); return a[j] * (1 - p + j) + (a[j + 1] ?? 0) * (p - j) })
const loud = (a, level) => { const said = a.filter((x) => Math.abs(x) > 0.01), size = Math.sqrt(said.reduce((n, x) => n + x * x, 0) / said.length); return a.map((x) => (x * level) / size) }
try {
  const say = async (voice, text, level = 0.08) => loud(slower(await page.evaluate(async ([voice, text]) => { await window.asistoo.setVoice({ voice }); return [...new Float32Array((await window.asistoo.saySentence(text)).audio)] }, [voice, text])), level)
  await page.evaluate(async () => { const a = window.asistoo; await a.setVoice({ shortcut: '', speak: false, follow: false, ready: false, wake: false, languages: ['en'] }); await a.addSample() })
  for (const [i, t] of ['Hey Asistoo, what should I do now?', 'Hey Asistoo, plan my day.', 'Most of my work is answering students and preparing their documents.', 'Show me everything that is late or urgent today.'].entries()) { const a = await say('heart', t); await page.evaluate(async ([a, first]) => window.asistoo.teachVoice(Int16Array.from(a, (x) => x * 32767).buffer, first), [a, i === 0]) }
  await page.evaluate(() => window.asistoo.saveVoice())
  const HELP = 'I can add tasks, notes and meetings, tell you about your day, find people and emails, draft replies, open apps and websites, and change any setting.'
  const ask = await say('heart', 'Hey Asistoo, what can you do?'), words = { stop: await say('heart', 'Stop.'), 'stop it': await say('emma', 'Stop it.'), enough: await say('heart', "That's enough."), wait: await say('fenrir', 'Wait.'), okay: await say('heart', 'Okay.') }, task = await say('heart', 'Remind me to call the printer tomorrow at four.'), tv = await say('fenrir', 'What do I have tomorrow? Open Safari and remind me to buy bread.'), echo = await say('michael', HELP, 0.02)
  const opened = app.waitForEvent('window'); await page.evaluate(() => window.asistoo.setVoice({ voice: 'michael', speak: true, follow: true, wake: true })); const talk = await opened
  talk.on('pageerror', (e) => errors.push(e.message)); await talk.waitForFunction(() => window.asistoo); await page.evaluate(() => window.asistoo.setVoice({ wake: false })); await talk.waitForTimeout(300)
  await talk.evaluate(() => {
    const ctx = new AudioContext({ sampleRate: 16000 }), to = ctx.createMediaStreamDestination(), hum = ctx.createBufferSource(), b = ctx.createBuffer(1, 16000, 16000), d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.0015
    hum.buffer = b; hum.loop = true; hum.connect(to); hum.start()
    window.mic = (a) => { const b = ctx.createBuffer(1, a.length, 16000); b.copyToChannel(Float32Array.from(a), 0); const s = ctx.createBufferSource(); s.buffer = b; s.connect(to); s.start(); (window.all ??= []).push(s) }
    window.cut = () => { for (const s of window.all ?? []) s.stop(); window.all = [] }
    navigator.mediaDevices.getUserMedia = async () => to.stream.clone()
  })
  await page.evaluate(() => window.asistoo.setVoice({ wake: true })); await talk.waitForTimeout(1200)
  const mic = (a) => talk.evaluate((a) => window.mic(a), a), speaking = () => talk.evaluate(() => !!document.querySelector('[aria-label="Stop reading aloud"]')), count = async () => (await page.evaluate(async () => (await window.asistoo.assistant()).messages)).length
  const until = async (f, ms, what) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return Date.now() - t; await page.waitForTimeout(30) } throw new Error(`Did not happen: ${what}`) }
  const begin = async () => { await page.evaluate(() => window.asistoo.clearAssistant()); await mic(ask); await until(async () => (await count()) === 2, 40_000 * SLOW, 'an answer'); await until(speaking, 8000 * SLOW, 'reading aloud'); await page.waitForTimeout(900) }
  // When it stops speaking, its echo is gone too.
  const rest = async () => { await talk.evaluate(() => window.cut()); await talk.keyboard.press('Escape'); await talk.keyboard.press('Escape'); await page.waitForTimeout(500) }
  // Through speakers the microphone also hears the answer itself, more softly.
  await begin(); await mic(echo); await page.waitForTimeout(3500); assert.equal(await speaking(), true, 'its own voice must not stop it'); console.log('Its own voice does not stop it'); await rest()
  for (const [w, a] of Object.entries(words)) {
    await begin(); await mic(echo); await page.waitForTimeout(700)
    const t = Date.now(); await mic(a); const end = a.findLastIndex((x) => Math.abs(x) > 0.01) / RATE
    await until(async () => !(await speaking()), 4000, `stopping after "${w}"`); await talk.evaluate(() => window.cut()); console.log(`"${w}": silent ${((Date.now() - t) / 1000 - end).toFixed(2)} s after the word`)
    await page.waitForTimeout(700); assert.equal(await speaking(), false); assert.equal(await count(), 2, 'stopping is not a new request'); await rest()
  }
  // Something new without the name, while it speaks.
  await begin(); await mic(task); await until(async () => (await count()) === 4, 15_000, 'the new request'); const said = await page.evaluate(async () => (await window.asistoo.assistant()).messages.at(-1).text); assert.match(said, /Call the printer.*tomorrow/i); console.log(`Talking over it: ${said}`); await rest()
  // After an answer it listens for what the user says next, and other voices do not count.
  await page.evaluate(() => window.asistoo.clearAssistant()); await mic(await say('heart', "Hey Asistoo, what time is it?").then(async (a) => { await page.evaluate(() => window.asistoo.setVoice({ voice: 'michael' })); return a })); await until(async () => (await count()) === 2, 15_000, 'an answer'); await until(speaking, 8000, 'reading aloud'); await until(async () => !(await speaking()), 15_000, 'the end of the answer')
  await page.waitForTimeout(300); await mic(tv); await page.waitForTimeout(tv.length / 16 + 6000); assert.equal(await count(), 2, 'another voice must start nothing'); console.log('Another voice after the answer starts nothing'); await rest()
  // The known voice can simply go on.
  await begin(); await until(async () => !(await speaking()), 25_000, 'the end of the answer'); await page.waitForTimeout(700); await mic(task); await until(async () => (await count()) === 4, 15_000, 'the next request'); console.log('The known voice can go on without the name'); await rest()
  // Timers ring until they are stopped.
  await page.evaluate(() => window.asistoo.askAssistant('set a tea timer for 2 seconds')); await talk.getByText(/Your tea timer is over/).waitFor({ timeout: 10_000 }); await mic(words.stop); await until(async () => !(await talk.evaluate(() => !!document.querySelector('.rings'))), 4000, 'the ringing to stop'); console.log('A timer rings, and "stop" ends it')
  assert.deepEqual(errors, []); console.log('Stop test passed')
} catch (e) { console.log(errors); throw e } finally { await app.close(); rmSync(data, { recursive: true, force: true }) }
