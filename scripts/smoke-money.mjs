// Checks the money tracker in the real app, hidden and with data of its own: node scripts/smoke-money.mjs [folder for pictures]
// With AI=1 it also asks in words that only the local AI can work out.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { until } from './until.mjs'

const out = process.argv[2], data = mkdtempSync(join(tmpdir(), 'asistoo-money-')), errors = []
const app = await _electron.launch({ args: ['.', '--use-mock-keychain', '--mute-audio', '--use-fake-device-for-media-stream'], env: { ...process.env, ASISTOO_UNSEEN: '1', ASISTOO_COMPUTER: 'stand-in', ASISTOO_DATA_DIR: data, ...(!process.env.AI && { ASISTOO_OLLAMA_URL: 'http://127.0.0.1:9' }) } })
try {
  const page = await app.firstWindow(); page.setDefaultTimeout(8000)
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(e.message))
  await page.waitForFunction(() => window.asistoo)
  const run = (f, x) => page.evaluate(f, x), shot = async (n) => { if (out) { await page.waitForTimeout(300); await page.screenshot({ path: join(out, `${n}.png`) }) } }, ask = (t) => run((x) => window.asistoo.askAssistant(x), t), sum = (n) => page.locator('.money-sum dd').nth(n).innerText()
  await run(async () => { const a = window.asistoo; await a.setVoice({ shortcut: '' }); if (a.finishSetup) await a.finishSetup().catch(() => {}); await a.setCurrency('MYR') })
  await page.reload(); await page.waitForFunction(() => window.asistoo)
  await page.getByRole('button', { name: 'Skip the setup' }).click()
  const nav = page.locator('.side').getByText('Money', { exact: true }); await nav.click(); await page.getByText(/Nothing is written down/).waitFor()
  // By hand
  await page.getByLabel('Amount in MYR').fill('1,250.50'); await page.getByLabel('What for').fill('Rent'); await page.getByRole('button', { name: 'Add', exact: true }).click(); await page.locator('.row-title', { hasText: 'Rent' }).waitFor()
  assert.equal(await sum(1), 'MYR 1,250.50'.replace(' ', '\u00a0'))
  // By voice, and the page follows
  const said = (await ask('I spent 50 ringgit on lunch and 20 on Grab yesterday')).text; assert.match(said, /50 ringgit for lunch and 20 ringgit for Grab, 70 ringgit in all, yesterday/); assert.match((await ask('I earned 3000 ringgit commission from a partner')).text, /Nice|Well earned|Great/)
  await page.locator('.row-title', { hasText: 'Commission' }).waitFor()
  await run(() => window.asistoo.createTask({ title: 'Pay the electricity bill' })); const bill = await ask('I paid 180 ringgit for electricity'); assert.match(bill.text, /tick off "Pay the electricity bill"\?/); assert.match((await ask('yes')).text, /electricity bill/); assert.equal((await run(() => window.asistoo.listTasks('open'))).some((t) => /electricity/.test(t.title)), false)
  await run(async () => { const d = (n) => { const x = new Date(); x.setDate(x.getDate() - n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` }, add = (n, kind, cents, note) => window.asistoo.saveMoney({ day: d(n), kind, cents, note }); for (const [n, k, c, t] of [[3, 'out', 8400, 'Groceries'], [4, 'out', 32000, 'Facebook ads'], [6, 'in', 120000, 'YouTube'], [8, 'out', 4500, 'Canva subscription'], [9, 'out', 6200, 'Dinner with client'], [11, 'out', 2500, 'Petrol'], [35, 'out', 90000, 'Camera'], [36, 'in', 250000, 'Commission'], [70, 'out', 60000, 'Laptop repair']]) await add(n, k, c, t); await window.asistoo.saveMoney({ kind: 'out', cents: 70000, currency: 'BDT', note: 'Books' }) })
  await page.getByText(/Not in these sums/).waitFor(); await page.locator('.money-col').nth(new Date().getDate() - 1).hover(); await page.locator('.money-tip').waitFor(); await shot('money-month')
  // The bars really show the amounts: they stand on the same line, and their heights fit.
  const bars = await run((i) => { const box = document.querySelector('.money-cols').getBoundingClientRect(); return [...document.querySelectorAll('.money-col')[i].querySelectorAll('i')].map((b) => { const r = b.getBoundingClientRect(); return { high: r.height / box.height, wide: r.width, gap: Math.abs(r.bottom - box.bottom) } }) }, new Date().getDate() - 1)
  assert.ok(Math.abs(bars[0].high - 3000 / 4000) < 0.01 && Math.abs(bars[1].high - 1430.5 / 4000) < 0.01 && bars.every((b) => b.gap < 1 && b.wide > 5), JSON.stringify(bars))
  await page.getByRole('button', { name: 'Year', exact: true }).click(); await until(page, () => document.querySelectorAll('.money-col').length === 12); await shot('money-year'); await page.getByRole('button', { name: 'Week', exact: true }).click(); await until(page, () => document.querySelectorAll('.money-col').length === 7); await page.getByRole('button', { name: 'Earlier' }).click(); await page.getByText('Last week', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Month', exact: true }).click(); await page.locator('.row-main', { hasText: 'Lunch' }).click(); await shot('money-edit'); await page.getByLabel('Amount', { exact: true }).fill('65'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.locator('.row', { hasText: 'Lunch' }).getByText(/65/).waitFor()
  await page.getByRole('button', { name: 'Delete Lunch' }).click(); await page.locator('.row', { hasText: 'Lunch' }).waitFor({ state: 'detached' }); await page.getByRole('button', { name: 'Undo' }).click(); await page.locator('.row', { hasText: 'Lunch' }).waitFor()
  const report = (await ask('give me a monthly report')).text; console.log(report); assert.match(report, /you earned .* and spent .* left\./); assert.match((await ask('set my currency to taka')).text, /taka/i)
  if (process.env.AI) for (const [t, want] of [['my lunch today cost me fifteen ringgit, write that down please', /15 ringgit/], ['a client just transferred eight hundred ringgit to me for the consultation', /800 ringgit/], ['did I spend more on food or on transport this month?', /\w/]]) { const at = Date.now(), r = await ask(t); console.log(`${t}\n  ${r.text} (${Date.now() - at} ms)`); assert.match(r.text, want); assert.doesNotMatch(r.text, /Added the task/) }
  await page.emulateMedia({ colorScheme: 'dark' }); await ask('set my currency to ringgit'); await page.locator('.money-chart').scrollIntoViewIfNeeded(); await page.locator('.page.money h1').scrollIntoViewIfNeeded(); await shot('money-dark')
  assert.deepEqual(errors, []); console.log('Money test passed')
} catch (e) { if (out) await (await app.firstWindow()).screenshot({ path: join(out, 'failed.png') }).catch(() => {}); console.log(errors); throw e } finally { await app.close(); rmSync(data, { recursive: true, force: true }) }
