// Checks papers, projects, recorded meetings, subtitles, the spoken briefing and the page for the phone in the real app. Nothing appears and nothing is heard:
// SMOKE_VOICE=/path/to/speech node scripts/smoke-more.mjs [folder for pictures]   With AI=1 the local AI writes the summary and a WhatsApp reply.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { until } from './until.mjs'

const out = process.argv[2], data = mkdtempSync(join(tmpdir(), 'asistoo-more-')), files = mkdtempSync(join(tmpdir(), 'asistoo-files-')), models = process.env.SMOKE_VOICE, errors = []
if (!models) throw new Error('Set SMOKE_VOICE to the folder with the models')
mkdirSync(join(data, 'speech')); for (const f of ['ggml-base-q5_1.bin', 'ggml-large-v3-turbo-q5_0.bin', 'kokoro', 'listen']) symlinkSync(join(models, f), join(data, 'speech', f))
// A made up call, spoken into a file by the computer.
const speech = 'Good morning. We agreed that the course starts in January and that the price stays the same. I will send the contract to the partner on Monday. Rahim sends the signed form back by Friday. Then we meet again next week.'
execFileSync('/usr/bin/say', ['-o', join(files, 'call.wav'), '--data-format=LEI16@16000', speech]); execFileSync('/usr/bin/afconvert', ['-f', 'mp4f', '-d', 'aac', join(files, 'call.wav'), join(files, 'my video.mp4')])
const app = await _electron.launch({ args: ['.', '--use-mock-keychain', '--mute-audio', '--use-fake-device-for-media-stream'], env: { ...process.env, ASISTOO_UNSEEN: '1', ASISTOO_COMPUTER: 'stand-in', ASISTOO_DATA_DIR: data, ...(!process.env.AI && { ASISTOO_OLLAMA_URL: 'http://127.0.0.1:9' }) } })
const page = await app.firstWindow(); page.setDefaultTimeout(10_000)
page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.waitForFunction(() => window.asistoo)
  const run = (f, x) => page.evaluate(f, x), shot = async (n) => { if (out) { await page.waitForTimeout(300); await page.screenshot({ path: join(out, `${n}.png`) }) } }, ask = (t) => run((x) => window.asistoo.askAssistant(x), t), nav = (n) => page.locator('.side').getByText(n, { exact: true }).click()
  await run(() => window.asistoo.setVoice({ shortcut: '', wake: false, languages: ['en'] })); await page.getByRole('button', { name: 'Skip the setup' }).click()

  // Papers
  const pid = await run(async () => { const a = window.asistoo, id = await a.createPipeline('students'); for (const [name, phone] of [['Nadia Test', '+447700900001'], ['Rahim Test', '+447700900002'], ['Tania Test', '+447700900003']]) await a.createCard({ pipelineId: id, person: { name, phone } }); return id })
  await page.locator('.side .nav', { hasText: 'Student' }).first().click(); await page.getByRole('button', { name: 'Missing papers' }).click(); await page.getByText('3 people have not given everything yet').waitFor()
  await page.locator('.paper-row', { hasText: 'Nadia' }).getByRole('button', { name: 'Passport', exact: true }).click(); await page.getByText('Passport of Nadia Test ticked').waitFor(); await page.getByRole('button', { name: 'Passport (2)' }).click(); await until(page, () => document.querySelectorAll('.paper-row').length === 2); await shot('papers')
  assert.match((await ask('Who is missing the passport?')).text, /2 people .* Rahim Test and Tania Test/); assert.equal((await run((x) => window.asistoo.papers(x), pid)).length, 3)

  // Projects
  await nav('Projects'); await page.getByRole('button', { name: 'Start with a list of drone parts' }).click(); await page.getByText('0 of 12 here').waitFor()
  await page.getByLabel('4 × Motor', { exact: true }).click(); await page.getByText('1 of 12 here').waitFor(); await page.getByLabel('What happened').fill('Flew for six minutes without a problem'); await page.getByRole('button', { name: 'Add to the log' }).click(); await page.locator('.project-log li').waitFor()
  assert.match((await ask('Log a problem: the GPS lost its signal near the building')).text, /as a problem/); await until(page, () => document.querySelectorAll('.project-log li').length === 2); await shot('project')
  await page.getByRole('button', { name: /report/i }).click(); await until(page, () => document.querySelector('.note-scroll') && /Report: Drone/.test([...document.querySelectorAll('input, textarea')].map((x) => x.value).join(' ')), null, 120_000); await shot('report')

  // A meeting: the microphone plays the made up call
  // The window that listens opens with the recording, so it gets this microphone from the start.
  await app.context().addInitScript((b64) => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { const c = new AudioContext(), s = c.createBufferSource(), to = c.createMediaStreamDestination(); s.buffer = await c.decodeAudioData(Uint8Array.from(atob(b64), (x) => x.charCodeAt(0)).buffer); s.connect(to); s.start(c.currentTime + 0.5); return to.stream } }, readFileSync(join(files, 'call.wav')).toString('base64'))
  assert.match((await ask('Record this meeting')).text, /Recording .* Please tell the others/); await page.locator('.recording').waitFor(); await page.getByText(/Only your microphone is heard/).waitFor(); await shot('recording')
  await page.waitForTimeout(17_000); await page.locator('.recording').getByRole('button', { name: 'Stop' }).click()
  await until(page, async () => { const r = await window.asistoo.recording(); return !r.on && !r.writing }, null, 120_000)
  const note = await run(async () => { const n = (await window.asistoo.listNotes()).find((x) => /^Meeting/.test(x.title)); return n && (await window.asistoo.getNote(n.id)).body }); console.log(note); assert.match(note, /contract/i); assert.match(note, /January/)
  if (process.env.AI) { assert.match(note, /^Summary/); const m = (await run(() => window.asistoo.assistant())).messages.at(-1); console.log(m.text); assert.ok(m.acts.some((a) => a.state === 'waiting')) }

  // Subtitles
  await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, join(files, 'my video.mp4'))
  const item = await run(() => window.asistoo.saveContent({ title: 'Test video' })); await run((x) => window.asistoo.addContentFiles(x), item); const f = await run(async (x) => (await window.asistoo.getContent(x)).files[0].id, item)
  assert.equal(await run((x) => window.asistoo.makeSubtitles(x), f), 'my video.srt'); const srt = readFileSync(join(files, 'my video.srt'), 'utf8'); console.log(srt); assert.match(srt, /^1\n00:00:0\d,\d{3} --> /); assert.match(srt, /January/); const ends = [...srt.matchAll(/--> (\d\d):(\d\d):(\d\d),(\d{3})/g)].map((m) => m[1] * 3600 + m[2] * 60 + +m[3] + m[4] / 1000), long = Number(execFileSync('/usr/bin/afinfo', [join(files, 'call.wav')], { encoding: 'utf8' }).match(/duration: ([\d.]+)/)[1])
  assert.ok(ends.every((t, i) => !i || t > ends[i - 1]) && Math.abs(ends.at(-1) - long) < 2, `${ends} in ${long} s`)

  // The page for the phone, opened like a phone would
  await nav('Settings'); await page.getByLabel('Page for the phone in the same Wi-Fi').click(); await page.getByRole('button', { name: 'Connect a phone' }).click(); await page.locator('.qr').waitFor(); await page.locator('#phone').scrollIntoViewIfNeeded(); await shot('phone-settings')
  await run(() => { const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; return window.asistoo.createTask({ title: 'Call Nadia <b>now</b>', dueDate: day }) })
  const url = (await run(() => window.asistoo.phone())).code.url, opened = app.waitForEvent('window')
  await app.evaluate(({ BrowserWindow }, url) => { const w = new BrowserWindow({ show: false, width: 390, height: 760, webPreferences: { partition: 'phone', sandbox: true, contextIsolation: true, backgroundThrottling: false } }); void w.loadURL(url) }, url)
  const phone = await opened, bad = []; phone.setDefaultTimeout(8000); phone.on('pageerror', (e) => bad.push(e.message)); phone.on('console', (m) => m.type() === 'error' && !/401/.test(m.text()) && bad.push(m.text()))
  await phone.getByRole('heading', { name: 'Connect this phone' }).waitFor(); await phone.getByRole('button', { name: 'Connect' }).click(); await phone.getByText('Call Nadia <b>now</b>').waitFor(); assert.ok(!(await phone.evaluate(() => document.querySelector('li b'))))
  await phone.getByLabel('New task or note').fill('Buy screws tomorrow 5pm'); await phone.getByRole('button', { name: 'Add task' }).click(); await phone.getByText('Task added').waitFor(); await phone.getByText('Buy screws').waitFor(); if (out) await phone.screenshot({ path: join(out, 'phone.png') })
  await phone.locator('li', { hasText: 'Call Nadia' }).getByRole('checkbox').click(); await phone.getByText(/^Done: Call Nadia/).waitFor(); assert.ok(!(await run(() => window.asistoo.listTasks('open'))).some((t) => /Call Nadia/.test(t.title)))
  await page.locator('#phone .row', { hasText: 'My phone' }).getByRole('button').click(); await phone.reload(); await phone.getByText(/Connect this phone first/).waitFor(); await page.getByLabel('Page for the phone in the same Wi-Fi').click(); await until(page, async () => !(await window.asistoo.phone()).on); assert.deepEqual(bad, [])

  // The briefing reads itself out at its time
  const before = (await run(() => window.asistoo.assistant())).messages.length
  await run(() => { const d = new Date(); return window.asistoo.setBriefing(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`) })
  const idle = await app.evaluate(({ powerMonitor }) => { powerMonitor.getSystemIdleTime = () => 0; return true }); assert.ok(idle)
  await until(page, async (n) => { const l = (await window.asistoo.assistant()).messages; return l.length > n && l.slice(n).some((m) => m.role === 'assistant' && /Good (morning|afternoon|evening)/.test(m.text)) }, before, 45_000)
  assert.match((await ask('Stop')).text ?? '', /./); assert.match((await ask('turn off the daily briefing')).text, /off/i)
  if (process.env.AI) {
    await run(async () => { const a = window.asistoo; await a.askAssistant('stop') })
    await app.evaluate(({ clipboard }) => { clipboard.readText = () => 'Hello, did you receive my passport? And when does the course start?' })
    const m = await ask('Reply to this WhatsApp saying yes it is here, and the course starts in January'); console.log(m.text); assert.match(m.text, /January/); assert.ok(m.acts[0].state === 'waiting')
    console.log((await ask('Suggest titles about working while you study abroad')).text)
  }
  assert.deepEqual(errors, []); console.log('Test of the seven new things passed')
} catch (e) { if (out) await page.screenshot({ path: join(out, 'failed.png') }).catch(() => {}); console.log(errors); throw e } finally { await app.close(); rmSync(data, { recursive: true, force: true }); rmSync(files, { recursive: true, force: true }) }
