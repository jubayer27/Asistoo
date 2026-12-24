// Opens the packaged Mac app from the installer with throwaway data and checks the parts that differ from running the code.
// Run `npm run dist` first. SMOKE_VOICE=/path/to/ggml-large-v3-turbo-q5_0.bin also checks speech, with a generated voice.
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { echo } from './echo.mjs'

const dir = mkdtempSync(join(tmpdir(), 'asistoo-packaged-')), data = join(dir, 'data'), mount = join(dir, 'disk'), shots = process.argv[2]
const dmg = readdirSync('dist').filter((f) => f.endsWith(`${process.arch}.dmg`)).sort((a, b) => statSync(join('dist', b)).mtimeMs - statSync(join('dist', a)).mtimeMs)[0]
assert.ok(dmg, 'Run npm run dist first')
execFileSync('hdiutil', ['attach', join('dist', dmg), '-nobrowse', '-readonly', '-mountpoint', mount], { stdio: 'ignore' })
try { cpSync(join(mount, 'Asistoo.app'), join(dir, 'Asistoo.app'), { recursive: true, verbatimSymlinks: true }) } finally { execFileSync('hdiutil', ['detach', mount], { stdio: 'ignore' }) }
execFileSync('codesign', ['--verify', '--deep', '--strict', join(dir, 'Asistoo.app')])
// The helper that clicks and types is there, signed and answers. It is not asked to do anything.
if (process.platform === 'darwin') assert.match(execFileSync('/bin/sh', ['-c', `(echo '{"id":1,"do":"trusted"}'; sleep 8) | "$0"`, join(dir, 'Asistoo.app/Contents/Resources/hands')], { timeout: 20_000 }).toString(), /"ok":\s*true/)
const speech = process.env.SMOKE_VOICE
if (speech) { mkdirSync(join(data, 'speech'), { recursive: true }); symlinkSync(speech, join(data, 'speech', basename(speech))) }

const app = spawn(join(dir, 'Asistoo.app/Contents/MacOS/Asistoo'), ['--use-mock-keychain', '--use-fake-device-for-media-stream', '--mute-audio', '--remote-debugging-port=0'], { env: { ...process.env, ASISTOO_UNSEEN: '1', ASISTOO_DATA_DIR: data }, stdio: ['ignore', 'ignore', 'pipe'] })
try {
  const url = await new Promise((ok, no) => { let log = ''; app.stderr.on('data', (d) => { log += d; const m = log.match(/DevTools listening on (\S+)/); if (m) ok(m[1]) }); app.on('exit', (c) => no(new Error(`The app stopped (${c})\n${log}`))); setTimeout(() => no(new Error(`The app did not start\n${log}`)), 20_000) })
  const browser = await chromium.connectOverCDP(url), errors = []
  const page = browser.contexts()[0].pages()[0] ?? await browser.contexts()[0].waitForEvent('page')
  page.on('pageerror', (e) => errors.push(e.message))
  await page.getByRole('heading', { name: 'Welcome to Asistoo' }).waitFor()
  if (shots) await page.screenshot({ path: join(shots, 'packaged.png') })
  await page.getByRole('button', { name: /^Students/ }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('heading', { name: 'Local AI' }).waitFor()
  const ai = await page.evaluate(() => window.asistoo.localAi())
  console.log('Ollama:', ai.running ? `running, ${ai.model}` : ai.installed ? 'installed' : 'missing')
  await page.getByRole('button', { name: 'Skip the setup' }).click()
  // The shortcut of an Asistoo that is in use on this computer must not reach this copy.
  await page.evaluate(() => window.asistoo.setVoice({ shortcut: '' }))
  await page.evaluate(() => window.asistoo.createTask({ title: 'Packaged check' }))
  assert.ok(!readFileSync(join(data, 'data', readdirSync(join(data, 'data')).find((f) => f.endsWith('.db')))).includes('Packaged check'), 'The data must be encrypted')
  await page.evaluate(async () => { const c = new AudioContext(); await c.audioWorklet.addModule('./tap.js'); await c.close() })
  if (speech) {
    const wav = join(dir, 'say.wav')
    execFileSync('say', ['-v', 'Daniel', '-o', wav, '--data-format=LEI16@16000', 'Remind me to call Rahim tomorrow at four'])
    const all = readFileSync(wav), pcm = all.subarray(all.indexOf('data') + 8)
    const heard = await page.evaluate((b64) => window.asistoo.hear(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer), pcm.toString('base64'))
    console.log('Heard:', heard); assert.match(heard, /call rahim tomorrow/i)
    if (existsSync(join(dirname(speech), 'kokoro'))) { symlinkSync(join(dirname(speech), 'kokoro'), join(data, 'speech', 'kokoro')); const r = await echo(page, 'Three students are waiting for a reply from Rahim.'); console.log('Said:', r); assert.match(r.heard, /three students are waiting for a reply from ra/i) }
    const before = await page.evaluate(() => window.asistoo.assistant()); assert.ok(!before.busy && !before.messages.length, `Something else asked the assistant (${before.messages.length} messages)`)
    if (ai.model) { const m = await page.evaluate(() => window.asistoo.askAssistant('Remind me to call Rahim tomorrow at 4')); console.log('Answer:', m.text); assert.match(m.text, /Rahim/) }
  }
  assert.deepEqual(errors, [])
  await browser.close()
  console.log('The packaged app works')
} finally {
  if (app.exitCode === null) { app.kill(); await new Promise((ok) => app.once('exit', ok)) }
  rmSync(dir, { recursive: true, force: true })
}
process.exit(0)
