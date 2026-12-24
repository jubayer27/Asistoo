// Checks voice control and voice typing in the real app, with the voice alone. Nothing is shown, heard or recorded: a file with generated speech takes the place of the microphone.
// SMOKE_VOICE=/path/to/speech (the folder with the speech, listening and natural voice models) node scripts/smoke-hands.mjs [folder for pictures]
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'

const out = process.argv[2], data = mkdtempSync(join(tmpdir(), 'asistoo-hands-')), models = process.env.SMOKE_VOICE, errors = []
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
  const said = {}
  for (const [k, t] of Object.entries({ keep: 'Hey Asistoo, keep listening.', click: 'Click send.', scroll: 'Scroll down.', task: 'Add a task to call the printer tomorrow.', type: 'Start typing.', one: 'Thank you for your message.', two: 'I will send the papers on Monday.', scratch: 'Scratch that.', stop: 'Stop typing.', rest: 'Stop listening.', next: "Hey Asistoo, what's next?" })) said[k] = await say('heart', t)
  said.other = await say('michael', 'Press command w.')
  const did = () => app.evaluate(() => globalThis.did), last = () => page.evaluate(async () => (await window.asistoo.assistant()).messages.at(-2)?.text ?? '')
  const small = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.webContents.getURL().endsWith("#talk") && w.getSize()[0] === 280 && w.isVisible()))
  const until = async (what, fn, ms = 60_000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return; if (Date.now() > end) throw new Error(`${what}: ${JSON.stringify({ did: await did(), last: await last(), talk: await talk.evaluate(() => document.body.innerText) })}`); await page.waitForTimeout(100) } }
  const opened = app.waitForEvent('window'); await page.evaluate(() => window.asistoo.setVoice({ wake: true })); const talk = await opened; talk.on('pageerror', (e) => errors.push(e.message)); await talk.waitForFunction(() => window.asistoo)
  await talk.waitForTimeout(500); await page.evaluate(() => window.asistoo.setVoice({ wake: false })); await page.waitForTimeout(300)
  // One recording from beginning to end. The sentences follow each other the way people speak.
  await microphone(talk, wav([quiet(2), said.keep, quiet(9), said.click, quiet(3), said.scroll, quiet(3), said.other, quiet(3), said.task, quiet(9), said.type, quiet(3), said.one, quiet(1.2), said.two, quiet(3.5), said.scratch, quiet(3), said.stop, quiet(4), said.rest, quiet(9)]))
  await page.evaluate(() => window.asistoo.setVoice({ wake: true, languages: ['en'] }))
  await until('It keeps listening', small); if (out) { mkdirSync(out, { recursive: true }); await talk.screenshot({ path: join(out, 'control.png') }) }
  await until('Click', async () => (await did()).includes('press 0')); console.log('ok  "Click send" without the name')
  await until('Scroll', async () => (await did()).some((x) => x.startsWith('scroll down'))); console.log('ok  "Scroll down"')
  await until('Task', async () => page.evaluate(async () => (await window.asistoo.listTasks('open')).some((t) => /call the printer/i.test(t.title)))); console.log('ok  A task in between')
  assert(!(await did()).some((x) => /cmd\+w/.test(x)), 'Another voice pressed keys'); console.log('ok  Another voice is ignored')
  await until('Typing', async () => (await did()).some((x) => /^type\s+Thank you for your message/i.test(x))); if (out) await talk.screenshot({ path: join(out, 'typing.png') })
  await until('Second sentence', async () => (await did()).some((x) => /papers on Monday/i.test(x))); console.log('ok  Voice typing, sentence after sentence')
  await until('Scratch', async () => (await did()).some((x) => /^key delete/.test(x))); console.log('ok  "Scratch that"')
  await until('Stop', async () => !(await small())); console.log('ok  "Stop typing" goes back to voice control, "stop listening" ends it'); console.log((await did()).join(' | '))
  // It waits for its name again.
  await page.evaluate(async () => { await window.asistoo.closeTalk(); await window.asistoo.setVoice({ wake: false }) }); await page.waitForTimeout(500)
  await microphone(talk, wav([quiet(2), said.keep, quiet(8), said.rest, quiet(6), said.next, quiet(8)])); await page.evaluate(() => window.asistoo.setVoice({ wake: true }))
  await until('Again', small); await until('Rest', async () => !(await small())); console.log('ok  "Stop listening"')
  await until('Name', async () => /next/i.test(await last())); console.log('ok  It hears its name again')
  assert.deepEqual(errors, []); console.log('Voice control works.')
} finally { await app.close().catch(() => {}); rmSync(data, { recursive: true, force: true }) }
