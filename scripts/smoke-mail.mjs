// Checks that the real app stays quick while a large mailbox comes in, hidden and with made-up mail: node scripts/smoke-mail.mjs [number of emails]
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { eml, ME, PASSWORD, startServers } from '../tests/mail-servers.mjs'

const N = Number(process.argv[2] ?? 1200), data = mkdtempSync(join(tmpdir(), 'asistoo-mail-')), errors = []
const words = 'application university offer passport tuition deadline intake student visa meeting invoice schedule partner scholarship interview payment newsletter discount travel video'.split(' ')
let seed = 5
const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n, text = (n) => Array.from({ length: n }, () => words[rnd(words.length)]).join(' ')
// Newsletters with the runs of invisible spaces and the endless links that real ones have. One such email froze version 0.11.
const nasty = [' '.repeat(5000) + 'x', '\u00a0'.repeat(5000) + 'x', `https://example.com/${'aB3'.repeat(20000)}`, 'Offer: ' + 'word  '.repeat(5000)]
const inbox = Array.from({ length: N }, (_, i) => {
  const news = i % 3 > 0, bad = i % 100 === 7
  return eml({ from: `Person ${i % 150} <p${i % 150}@example.com>`, subject: `${text(5)} ${i}`, id: `m${i}`, refs: i % 5 === 0 && i > 5 ? `m${i - 5}` : undefined, daysAgo: (i / N) * 4.5, headers: `Content-Type: text/plain; charset=utf-8\r\n${news ? 'List-Unsubscribe: <mailto:x@example.com>\r\n' : ''}`, text: bad ? nasty[(i / 100 | 0) % 4] : text(news ? 800 : 150) })
})
const server = await startServers({ inbox, sent: [] })
const app = await _electron.launch({ args: ['.', '--use-mock-keychain', '--mute-audio', '--use-fake-device-for-media-stream'], env: { ...process.env, ASISTOO_UNSEEN: '1', ASISTOO_COMPUTER: 'stand-in', ASISTOO_DATA_DIR: data, ASISTOO_OLLAMA_URL: 'http://127.0.0.1:9' } })
try {
  const page = await app.firstWindow(); page.setDefaultTimeout(10_000)
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(e.message))
  await page.waitForFunction(() => window.asistoo)
  await page.evaluate(async (x) => { const a = window.asistoo; await a.setVoice({ shortcut: '' }); await a.finishSetup?.().catch(() => {}) })
  await app.evaluate(() => { const g = globalThis; g.gaps = []; let at = performance.now(); g.cpu = process.cpuUsage(); g.at = at; g.timer = setInterval(() => { const n = performance.now(); g.gaps.push(n - at - 10); at = n }, 10) })
  const began = Date.now()
  await page.evaluate((x) => window.asistoo.connectMail(x), { email: ME, name: 'Sam', password: PASSWORD, imapHost: '127.0.0.1', imapPort: server.imapPort, smtpHost: '127.0.0.1', smtpPort: server.smtpPort })
  const waits = []
  for (;;) {
    const at = Date.now(), r = await page.evaluate(async () => { const t = performance.now(); await window.asistoo.today(); await window.asistoo.listMail({ box: 'inbox', labelId: null, accountId: null }); return { ms: performance.now() - t, state: (await window.asistoo.mailAccounts())[0]?.state } })
    waits.push(r.ms)
    if (r.state === 'ok' && Date.now() - began > 1500) break
    assert.notEqual(r.state, 'error'); assert.ok(at - began < 150_000, 'The mailbox took too long')
    await page.waitForTimeout(250)
  }
  const took = Date.now() - began
  await page.waitForFunction(async () => (await window.asistoo.search('scholarship')).length >= 40, undefined, { polling: 500, timeout: 60_000 })
  const pick = (l, p) => Math.round([...l].sort((a, b) => a - b)[Math.floor((l.length - 1) * p)])
  const g = await app.evaluate(() => { const g = globalThis; clearInterval(g.timer); const c = process.cpuUsage(g.cpu); return { gaps: g.gaps, cpu: (c.user + c.system) / 10 / (performance.now() - g.at) } })
  // Afterwards it has to be quiet.
  await page.waitForTimeout(4000)
  const idle = await app.evaluate(async ({ app }) => { app.getAppMetrics(); await new Promise((r) => setTimeout(r, 5000)); return { cpu: +app.getAppMetrics().reduce((n, m) => n + m.cpu.percentCPUUsage, 0).toFixed(1), mb: Math.round(app.getAppMetrics().reduce((n, m) => n + m.memory.workingSetSize, 0) / 1024) } })
  const say = { mails: N, seconds: took / 1000, processor: `${Math.round(g.cpu)} %`, pause: { usual: pick(g.gaps, 0.5), p99: pick(g.gaps, 0.99), longest: pick(g.gaps, 1) }, screen: { usual: pick(waits, 0.5), longest: pick(waits, 1) }, afterwards: idle }
  console.log(JSON.stringify(say))
  assert.ok(say.pause.longest < 400, 'The app stood still for too long'); assert.ok(say.screen.longest < 700, 'A page took too long to load'); assert.ok(idle.cpu < 5, 'The app is not quiet afterwards')
  // The settings that decide how much the app does.
  await page.reload(); await page.waitForFunction(() => window.asistoo); await page.evaluate(() => window.asistoo.saveSetup('ready', true)); await page.reload()
  await page.locator('.side').getByText('Settings', { exact: true }).click(); await page.getByLabel('Power use').selectOption('light'); await page.getByText(/It uses light now/).waitFor(); await page.getByLabel('Email of the last').selectOption('1')
  await page.waitForFunction(async (n) => (await window.asistoo.listMail({ box: 'all', labelId: null, accountId: null })).length < 300 && (await window.asistoo.mailPrefs()).days === 1, N, { polling: 300, timeout: 30_000 })
  assert.match((await page.evaluate(() => window.asistoo.askAssistant('set the days of email to 5 days'))).text, /5 days/i); assert.match((await page.evaluate(() => window.asistoo.askAssistant('set power use to automatic'))).text, /automatic/i)
  if (process.env.OUT) { await page.getByLabel('Email of the last').scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await page.screenshot({ path: join(process.env.OUT, 'mail-settings.png') }) }
  assert.deepEqual(errors, []); console.log('Mail speed test passed')
} finally { await app.close(); await server.stop(); rmSync(data, { recursive: true, force: true }) }
process.exit(0)
