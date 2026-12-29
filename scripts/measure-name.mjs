// How often its name is heard and understood, for names people choose themselves, and how often ordinary talk is taken for it. The real app, but nothing is shown or heard.
// SMOKE_VOICE=/path/to/speech node scripts/measure-name.mjs [names, separated by commas]
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'

const data = mkdtempSync(join(tmpdir(), 'asistoo-name-')), models = process.env.SMOKE_VOICE, names = (process.argv[2] ?? 'Beta,Maya,Asistoo').split(',')
if (!models) throw new Error('Set SMOKE_VOICE to the folder with the models')
mkdirSync(join(data, 'speech')); for (const f of ['ggml-base-q5_1.bin', 'ggml-large-v3-turbo-q5_0.bin', 'kokoro']) symlinkSync(join(models, f), join(data, 'speech', f))
mkdirSync(join(data, 'speech/listen')); for (const f of ['speech.onnx', 'wake-tokens.txt', 'wake-encoder.onnx', 'wake-decoder.onnx', 'wake-joiner.onnx', 'voice.onnx']) symlinkSync(join(models, 'listen', f), join(data, 'speech/listen', f))
const here = execFileSync('/usr/bin/say', ['-v', '?'], { encoding: 'utf8' }), VOICES = ['Rishi', 'Aman', 'Piya', 'Lekha', 'Daniel', 'Samantha', 'Karen'].filter((v) => new RegExp(`^${v} `, 'm').test(here))
const TALK = ['That is a much better idea than the last one.', 'I had butter on bread before the meeting.', 'My eyes hurt because I was reading.', 'Hey Peter, did you bring the water?', 'He said that his mother may arrive in May.', 'The system assists two students with their papers.', 'Better call the bank before lunch.', 'Later today I will meet Peter at the metro.', 'Hey, my order arrived.', 'It is a big battery for the drone.']
const app = await _electron.launch({ args: ['.', '--use-mock-keychain', '--mute-audio', '--use-fake-device-for-media-stream'], env: { ...process.env, ASISTOO_UNSEEN: '1', ASISTOO_COMPUTER: 'stand-in', ASISTOO_OLLAMA_URL: 'http://127.0.0.1:9', ASISTOO_DATA_DIR: data } })
try {
  const page = await app.firstWindow(); await page.waitForFunction(() => window.asistoo)
  const sound = (voice, text, noisy) => {
    const f = join(data, 's.wav'); execFileSync('/usr/bin/say', ['-v', voice, '-r', '175', '-o', f, '--data-format=LEI16@16000', text])
    const b = readFileSync(f), at = b.indexOf('data') + 8, s = new Int16Array(b.buffer.slice(b.byteOffset + at, b.byteOffset + b.length - ((b.length - at) % 2))), pcm = new Int16Array(s.length + 40_000)
    for (let k = 0; k < pcm.length; k++) pcm[k] = Math.round((noisy ? 0.2 : 0.7) * (s[k - 20_000] ?? 0) + (Math.random() - 0.5) * (noisy ? 500 : 60))
    return [...pcm]
  }
  /** What happens in the app: the name is listened for, and then the words decide. */
  const call = (l) => page.evaluate(async (l) => {
    const a = window.asistoo, all = Int16Array.from(l); await a.earDone('talk'); let how = ''
    for (let i = 0; i + 2048 <= all.length; i += 2048) { const r = await a.earPiece('talk', all.slice(i, i + 2048).buffer, true); if (r.woke) { how = 'woke'; break } if (r.bare) how = 'name' }
    if (!how) return { how, text: null }
    await a.readyToListen(); return { how, text: await a.hear(all.buffer, how === 'woke' ? true : 'name') }
  }, l)
  await page.evaluate(() => window.asistoo.allowMic())
  for (const [n, languages] of names.map((n) => [n, ['en']])) {
    await page.evaluate((v) => window.asistoo.setVoice({ speak: false, wake: true, shortcut: '', ...v }), { wakeName: n, languages })
    const r = {}, wrong = []
    for (const [i, voice] of VOICES.entries()) for (const [k, text, want] of [['name', `${n}.`, /^$/], ['with Hey', `Hey ${n}.`, /^$/], ['with a request', `${n}, open my calendar.`, /open my calendar/i]]) { const x = await call(sound(voice, text, i % 2)); r[k] ??= [0, 0]; r[k][1]++; if (x.text !== null && want.test(x.text)) r[k][0]++; else wrong.push(`${voice} "${text}" -> ${x.how || 'not heard'} ${x.text ?? ''}`) }
    let woken = 0; for (const [i, t] of TALK.entries()) { const x = await call(sound(VOICES[i % VOICES.length], t, 0)); if (x.text !== null) { woken++; wrong.push(`talk "${t}" -> ${x.how} ${x.text}`) } }
    console.log(`${n}: ${Object.entries(r).map(([k, [a, b]]) => `${k} ${a} of ${b}`).join(', ')}. Ordinary talk taken for it: ${woken} of ${TALK.length}`); for (const w of wrong) console.log(`   ${w}`)
  }
} finally { await app.close(); rmSync(data, { recursive: true, force: true }) }
