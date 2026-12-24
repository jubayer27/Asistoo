// Measures how much processor and memory the app uses while nobody touches it, hidden and with data of its own:
// SMOKE_VOICE=/path/to/speech node scripts/measure-idle.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'

const data = mkdtempSync(join(tmpdir(), 'asistoo-idle-')), models = process.env.SMOKE_VOICE, LIMIT = Number(process.env.LIMIT ?? 0)
if (!models) throw new Error('Set SMOKE_VOICE to the folder with the models')
mkdirSync(join(data, 'speech')); for (const f of ['ggml-base-q5_1.bin', 'kokoro', 'listen']) symlinkSync(join(models, f), join(data, 'speech', f))
const app = await _electron.launch({ args: ['.', '--use-mock-keychain', '--mute-audio', '--use-fake-device-for-media-stream'], env: { ...process.env, ASISTOO_UNSEEN: '1', ASISTOO_COMPUTER: 'stand-in', ASISTOO_OLLAMA_URL: 'http://127.0.0.1:9', ASISTOO_DATA_DIR: data } })
// Percent of one core, for every process of the app.
const use = async (ms) => { const read = () => app.evaluate(({ app }) => app.getAppMetrics().map((m) => [`${m.type}${m.name && m.name !== m.type ? ` ${m.name}` : ''} ${m.pid}`, m.cpu.cumulativeCPUUsage])), a = Object.fromEntries(await read()), t = Date.now(); await new Promise((ok) => setTimeout(ok, ms)); const s = (Date.now() - t) / 1000; return (await read()).map(([k, v]) => [k, ((v - (a[k] ?? 0)) / s) * 100]) }
try {
  await app.context().addInitScript(() => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { const c = new AudioContext(), to = c.createMediaStreamDestination(), n = c.createBufferSource(), b = c.createBuffer(1, 48000 * 4, 48000), g = c.createGain(); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; n.buffer = b; n.loop = true; g.gain.value = 0.0008; n.connect(g); g.connect(to); n.start(); return to.stream } })
  const page = await app.firstWindow(); await page.waitForFunction(() => window.asistoo); await page.evaluate(async () => { await window.asistoo.finishSetup?.().catch(() => {}); await window.asistoo.setVoice({ shortcut: '', wake: false, ready: false, model: 'base' }) })
  const show = async (what) => { const l = await use(12_000), all = l.reduce((n, [, v]) => n + v, 0); console.log(`${what}: ${all.toFixed(1)} % of one core  (${l.filter(([, v]) => v > 0.15).map(([k, v]) => `${k.replace(/ \d+$/, '')} ${v.toFixed(1)}`).join(', ')})`); if (process.platform === 'darwin') { const pids = await app.evaluate(({ app }) => app.getAppMetrics().map((m) => m.pid)), mb = pids.map((p) => { try { const m = execFileSync('/usr/bin/footprint', [String(p)], { encoding: 'utf8' }).match(/Footprint: ([\d.]+) (KB|MB|GB)/); return m ? Number(m[1]) * { KB: 1 / 1024, MB: 1, GB: 1024 }[m[2]] : NaN } catch { return NaN } }); console.log(`  memory: ${Math.round(mb.reduce((a, b) => a + b, 0))} MB in ${mb.length} processes (${mb.map((x) => Math.round(x)).join(', ')})`) } return all }
  await page.waitForTimeout(6000); await show('Not listening')
  await page.evaluate(() => window.asistoo.setVoice({ wake: true })); await page.waitForTimeout(6000); const n = await show('Waiting for its name in a quiet room')
  if (LIMIT && n > LIMIT) throw new Error(`Uses more than ${LIMIT} %`)
} finally { await app.close(); rmSync(data, { recursive: true, force: true }) }
