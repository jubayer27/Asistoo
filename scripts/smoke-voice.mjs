// Checks hearing, the wake word and the voice profile in the real app. Nothing is shown, heard or recorded: a file with generated speech takes the place of the microphone.
// SMOKE_VOICE=/path/to/speech (the folder with the speech, listening and natural voice models) node scripts/smoke-voice.mjs [folder for pictures]
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'

const out = process.argv[2], data = mkdtempSync(join(tmpdir(), 'asistoo-voice-')), models = process.env.SMOKE_VOICE, errors = []
if (!models) throw new Error('Set SMOKE_VOICE to the folder with the models')
mkdirSync(join(data, 'speech')); for (const f of ['ggml-base-q5_1.bin', 'ggml-large-v3-turbo-q5_0.bin', 'kokoro', 'listen']) symlinkSync(join(models, f), join(data, 'speech', f))
const app = await _electron.launch({ args: ['.', '--use-mock-keychain', '--mute-audio', '--use-fake-device-for-media-stream'], env: { ...process.env, ASISTOO_UNSEEN: '1', ASISTOO_COMPUTER: 'stand-in', ASISTOO_OLLAMA_URL: 'http://127.0.0.1:9', ASISTOO_DATA_DIR: data } })
const page = await app.firstWindow(); page.setDefaultTimeout(20_000); page.on('pageerror', (e) => errors.push(e.message))
await page.waitForFunction(() => window.asistoo)
/** Every microphone that is opened in this window from now on plays this sound once. */
const microphone = (w, b64) => w.evaluate((b64) => {
  navigator.mediaDevices.getUserMedia = async () => {
    const ctx = new AudioContext(), src = ctx.createBufferSource(), to = ctx.createMediaStreamDestination()
    src.buffer = await ctx.decodeAudioData(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer); src.connect(to); src.start(ctx.currentTime + 0.3); window.began = Date.now()
    return to.stream
  }
}, b64)
const RATE = 16_000, quiet = (s) => new Float32Array(RATE * s)
/** 24 kHz to 16 kHz. */
const slower = (a) => Float32Array.from({ length: Math.floor(a.length / 1.5) }, (_, i) => { const p = i * 1.5, j = Math.floor(p); return a[j] * (1 - p + j) + (a[j + 1] ?? 0) * (p - j) })
const wav = (parts, level = 0.08, noise = 0.001) => {
  const all = Float32Array.from(parts.flatMap((p) => [...p])), said = all.filter((x) => Math.abs(x) > 0.01), size = Math.sqrt(said.reduce((n, x) => n + x * x, 0) / said.length), pcm = Int16Array.from(all, (x) => Math.max(-1, Math.min(1, (x * level) / size + (Math.random() * 2 - 1) * noise * 1.73)) * 32767), h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.byteLength, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.byteLength, 40)
  return Buffer.concat([h, Buffer.from(pcm.buffer)]).toString('base64')
}
try {
  const say = async (voice, text) => slower(Float32Array.from(await page.evaluate(async ([voice, text]) => { await window.asistoo.setVoice({ voice }); const r = await window.asistoo.saySentence(text); return [...new Float32Array(r.audio)] }, [voice, text])))
  const teach = async (a, first) => page.evaluate(async ([a, first]) => window.asistoo.teachVoice(Int16Array.from(a, (x) => x * 32767).buffer, first), [[...a], first])
  await page.evaluate(async () => { const a = window.asistoo; await a.setVoice({ shortcut: '', speak: false, follow: false, ready: false, wake: false }); await a.addSample() })
  // Learn one voice.
  for (const [i, t] of ['Hey Asistoo, what should I do now?', 'Hey Asistoo, plan my day.', 'Most of my work is answering students and preparing their documents.', 'Show me everything that is late or urgent today.'].entries()) await teach(await say('heart', t), i === 0)
  await page.evaluate(() => window.asistoo.saveVoice())
  const ask = await say('heart', "Hey Asistoo, what's next?"), other = await say('michael', "Hey Asistoo, what's next?"), name = await say('heart', 'Hey Asistoo.'), task = await say('heart', 'Remind me to call the printer tomorrow at four.'), chat = await say('heart', 'The students sent their documents, and I assist two of them today.')
  const long = await say('heart', 'Please add a task to send the visa form and the passport copy to the university before lunch tomorrow at eleven.')
  const slow1 = await say('heart', 'Remind me to send the visa form to'), slow2 = await say('heart', 'the university on Friday.')
  /** When the last word ends, in seconds. */
  const ends = (b64) => { const b = Buffer.from(b64, 'base64'), s = new Int16Array(b.buffer.slice(b.byteOffset + 44, b.byteOffset + b.length)); let i = s.length - 1; while (i > 0 && Math.abs(s[i]) < 900) i--; return i / RATE + 0.3 }
  const scenes = [
    ['in one breath', wav([quiet(2), ask, quiet(6)]), /next|Next/],
    ['name first, then a pause', wav([quiet(2), name, quiet(2), task, quiet(6)]), /call the printer/i],
    ['softly, in a noisy room', wav([quiet(2), name, quiet(1.5), task, quiet(6)], 0.03, 0.004), /call the printer/i],
    ['with a long pause in the sentence', wav([quiet(2), name, quiet(1), slow1, quiet(1.4), slow2, quiet(6)]), /university/i],
    ['one long sentence', wav([quiet(2), name, quiet(1.2), long, quiet(6)]), /passport/i],
    ['in one breath, with the models loaded', wav([quiet(2), ask, quiet(6)]), /next|Next/],
    ['another voice', wav([quiet(2), other, quiet(5)]), null],
    ['ordinary talk', wav([quiet(1), chat, quiet(1), chat, quiet(3)]), null]
  ]
  const opened = app.waitForEvent('window'); await page.evaluate(() => window.asistoo.setVoice({ wake: true })); const talk = await opened; talk.on('pageerror', (e) => errors.push(e.message)); await talk.waitForFunction(() => window.asistoo)
  await talk.waitForTimeout(500); await page.evaluate(() => window.asistoo.setVoice({ wake: false }))
  const shown = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.webContents.getURL().endsWith('#talk') && w.isVisible()))
  const last = () => page.evaluate(async () => (await window.asistoo.assistant()).messages.at(-2)?.text ?? '')
  for (const [what, sound, want] of process.env.SMOKE_ONLY === 'name' ? [] : scenes) {
    await talk.evaluate(() => { window.began = 0 }); await microphone(talk, sound); await page.evaluate(() => window.asistoo.clearAssistant())
    // Two languages: the one that is spoken has to be found first.
    await page.evaluate((languages) => window.asistoo.setVoice({ wake: true, languages }), /long/.test(what) ? ['en', 'bn'] : ['en']); assert.equal((await page.evaluate(() => window.asistoo.voiceSetup())).listening, 'on'); await talk.waitForFunction(() => window.began)
    const from = await talk.evaluate(() => window.began); let text = '', seen = false, live = ''
    while (Date.now() - from < (want ? 20_000 : 11_000)) { await page.waitForTimeout(60); seen ||= await shown(); live ||= await talk.evaluate(() => document.querySelector('.body p:not(.soft)')?.textContent ? 'x' : '').then((t) => t && `first words on the screen ${(ends(sound) - (Date.now() - from) / 1000).toFixed(1)} s before it`); text = await last(); if (text) break }
    console.log(`${what}: ${text ? `heard "${text}" ${((Date.now() - from) / 1000 - ends(sound)).toFixed(1)} s after the last word; ${live || 'no words on the screen before'}` : seen ? 'woke up, but no request' : 'stayed asleep'}`)
    if (want) assert.match(text, want, what); else { assert.equal(text, '', what); assert.equal(seen, false, what) }
    await page.evaluate(async () => { await window.asistoo.setVoice({ wake: false }); await window.asistoo.closeTalk() }); await page.waitForTimeout(300)
  }
  // Another name, also without "Hey".
  await page.evaluate(() => window.asistoo.setVoice({ wakeName: 'Maya', languages: ['en'] }))
  const gap = quiet(6), said = {}
  for (const [k, v, t] of [['hey', 'heart', "Hey Maya, what's next?"], ['plain', 'heart', 'Maya, open my calendar.'], ['give', 'heart', 'Maya, give me my tasks for today.'], ['alone', 'heart', 'Maya.'], ['her', 'heart', 'I told Maya about the visa form yesterday.'], ['about', 'heart', 'Maya is coming to the office tomorrow.'], ['like', 'heart', 'My order arrived, and maybe I will return it.'], ['man', 'michael', 'Maya, open my calendar.']]) said[k] = await say(v, t)
  for (const [what, sound, want] of [['Hey Maya', [said.hey], /next/i], ['Maya, open ...', [said.plain], /calendar/i], ['Maya, give me ...', [said.give], /tasks/i], ['Maya, then a pause', [said.alone, quiet(1.5), task], /printer/i], ['softly, in a noisy room', [said.plain], /calendar/i], ['talking about a Maya', [said.her, quiet(1), said.about], null], ['words like it', [said.like, quiet(1), chat], null], ['another voice says Maya', [said.man], null]]) {
    await talk.evaluate(() => { window.began = 0 }); await microphone(talk, /softly/.test(what) ? wav([quiet(2), ...sound, gap], 0.03, 0.004) : wav([quiet(2), ...sound, gap])); await page.evaluate(() => window.asistoo.clearAssistant()); await page.evaluate(() => window.asistoo.setVoice({ wake: true })); await talk.waitForFunction(() => window.began)
    const from = Date.now(); let text = '', seen = false
    while (Date.now() - from < (want ? 16_000 : 11_000)) { await page.waitForTimeout(60); seen ||= await shown(); text = await last(); if (text) break }
    console.log(`${what}: ${text ? `heard "${text}"` : seen ? 'woke up, but no request' : 'stayed asleep'}`)
    if (want) assert.match(text, want, what); else { assert.equal(text, '', what); assert.equal(seen, false, what) }
    await page.evaluate(async () => { await window.asistoo.setVoice({ wake: false }); await window.asistoo.closeTalk() }); await page.waitForTimeout(300)
  }
  await page.evaluate(() => window.asistoo.setVoice({ wakeName: 'Asistoo' }))
  // The settings page.
  await microphone(page, wav([quiet(0.5), task, quiet(6)]))
  await page.locator('.side').getByText('Assistant', { exact: true }).first().click(); await page.getByRole('button', { name: 'Voice', exact: true }).click()
  await page.getByRole('button', { name: 'Test my microphone' }).click(); await page.getByText(/I heard: .*printer/i).waitFor(); await page.getByText(/It sounded like you/).waitFor()
  if (out) await page.screenshot({ path: join(out, 'voice.png'), fullPage: true })
  await page.getByRole('button', { name: 'Teach it again' }).click(); await page.getByText('Sentence 1 of 5').waitFor(); if (out) await page.screenshot({ path: join(out, 'teach.png') })
  assert.deepEqual(errors, [])
  console.log('Voice test passed')
} catch (e) { console.log(errors); throw e } finally { await app.close(); rmSync(data, { recursive: true, force: true }) }
