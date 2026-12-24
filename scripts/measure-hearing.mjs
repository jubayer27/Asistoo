// How well everyday commands are heard: spoken by several voices, some softly in a noisy room, in the real app. Nothing is shown or heard.
// SMOKE_VOICE=/path/to/speech node scripts/measure-hearing.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'

const data = mkdtempSync(join(tmpdir(), 'asistoo-hearing-')), models = process.env.SMOKE_VOICE
if (!models) throw new Error('Set SMOKE_VOICE to the folder with the models')
mkdirSync(join(data, 'speech')); for (const f of ['ggml-base-q5_1.bin', 'ggml-large-v3-turbo-q5_0.bin', 'kokoro', 'listen']) symlinkSync(join(models, f), join(data, 'speech', f))
const SAY = [['Give me the news', 'news'], ['Give me a brief', 'brief'], ['Give me my daily brief', 'brief'], ['Check my emails', 'email'], ['Do I have any new emails?', 'email'], ['Fix a meeting with Rahim tomorrow at three', 'meeting rahim'], ['Reschedule my meeting to Friday', 'reschedule meeting friday'], ['Clean up my laptop', 'clean laptop'],
  ['Research thermal cameras for drones', 'research thermal'], ['Search Google for student visas', 'google visa'], ['Quit all apps', 'quit apps'], ['Empty the trash', 'empty trash'], ['Mute the sound', 'mute'], ['Scroll down', 'scroll down'], ['Add milk to my to do list', 'milk'], ['What is on my calendar tomorrow?', 'calendar tomorrow']]
const VOICES = ['Rishi', 'Daniel', 'Samantha', 'Moira']
const app = await _electron.launch({ args: ['.', '--use-mock-keychain', '--mute-audio'], env: { ...process.env, ASISTOO_UNSEEN: '1', ASISTOO_COMPUTER: 'stand-in', ASISTOO_OLLAMA_URL: 'http://127.0.0.1:9', ASISTOO_DATA_DIR: data } })
try {
  const page = await app.firstWindow(); await page.waitForFunction(() => window.asistoo)
  await page.evaluate(() => window.asistoo.setVoice({ speak: false, wake: false, shortcut: '', languages: ['en'] }))
  let right = 0, n = 0; const wrong = []
  for (const [i, [text, want]] of SAY.entries()) for (const noise of [0, 1]) {
    const voice = VOICES[(i + noise) % VOICES.length], f = join(data, 's.wav')
    execFileSync('/usr/bin/say', ['-v', voice, '-r', noise ? '215' : '180', '-o', f, '--data-format=LEI16@16000', text])
    const b = readFileSync(f), at = b.indexOf('data') + 8, s = new Int16Array(b.buffer.slice(b.byteOffset + at, b.byteOffset + b.length - ((b.length - at) % 2))), pcm = new Int16Array(s.length + 9600)
    for (let k = 0; k < pcm.length; k++) pcm[k] = Math.round((noise ? 0.12 : 0.7) * (s[k - 4800] ?? 0) + (noise ? (Math.random() - 0.5) * 900 : 0))
    const heard = await page.evaluate(async (l) => { const pcm = Int16Array.from(l).buffer; await window.asistoo.hearStart(pcm.slice(0)); return String(await window.asistoo.hear(pcm)) }, [...pcm])
    n++; if (want.split(' ').every((w) => heard.toLowerCase().includes(w))) right++; else wrong.push(`${text} (${voice}${noise ? ', softly in noise' : ''}) -> ${heard}`)
  }
  console.log(`${right} of ${n} commands heard right`); for (const w of wrong) console.log(w)
} finally { await app.close(); rmSync(data, { recursive: true, force: true }) }
