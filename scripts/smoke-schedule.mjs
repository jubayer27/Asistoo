// Checks the weekly schedule in the real app. Nothing appears and nothing is heard:
// node scripts/smoke-schedule.mjs [folder for pictures]
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { until } from './until.mjs'

const out = process.argv[2], data = mkdtempSync(join(tmpdir(), 'asistoo-schedule-')), errors = []
if (out) mkdirSync(out, { recursive: true })
const app = await _electron.launch({ args: ['.', '--use-mock-keychain', '--mute-audio'], env: { ...process.env, ASISTOO_UNSEEN: '1', ASISTOO_COMPUTER: 'stand-in', ASISTOO_DATA_DIR: data, ASISTOO_OLLAMA_URL: 'http://127.0.0.1:9' } })
const page = await app.firstWindow(); page.setDefaultTimeout(10_000)
page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.waitForFunction(() => window.asistoo)
  const run = (f, x) => page.evaluate(f, x), ask = async (t) => (await run((x) => window.asistoo.askAssistant(x), t)).text, shot = async (n) => { if (out) { await page.waitForTimeout(300); await page.screenshot({ path: join(out, `${n}.png`) }) } }, side = (n) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: n, exact: true }), day = (n) => page.getByRole('region', { name: n, exact: true }), slots = async () => (await run(() => window.asistoo.getSchedule())).slots
  await run(() => window.asistoo.setVoice({ shortcut: '', wake: false, languages: ['en'] })); await page.getByRole('button', { name: 'Skip the setup' }).click()

  // The way there by hand, and an empty week
  await side('Calendar').click(); await page.getByRole('button', { name: 'Weekly schedule' }).click(); await page.getByText('Your week is empty').waitFor(); await shot('1-empty'); await side('Today').click()

  // The whole week in one go by voice: the page opens, and the morning briefing is offered
  await ask('Add my weekly schedule'); const told = await ask('On Monday and Wednesday I teach physics from 9 to 10:30 in room B12, on Tuesday chemistry lab from 10 to 1 in lab 3, on Thursday maths from 11 to 12:30 in lecture hall 2 and office hours from 2 to 4')
  assert.match(told, /Shall I tell you every morning at 7:30 AM what's on that day\?/); await day('Monday').getByText('Physics').waitFor(); assert.equal((await slots()).length, 5)
  assert.equal(await run(() => window.asistoo.getBriefing()), null); await ask('yes'); assert.equal(await run(() => window.asistoo.getBriefing()), '07:30'); await shot('2-week')

  // By hand: the line on top, the form, days, and back
  await page.getByLabel('Say or write your week').fill('biology every Friday from 9 to 11 in room 7'); await page.keyboard.press('Enter'); await day('Friday').getByText('Biology').waitFor()
  await page.getByRole('button', { name: 'Add', exact: true }).click(); await page.getByLabel('Name').fill('Night duty'); for (const d of ['Friday', 'Saturday']) await page.getByRole('dialog').getByRole('button', { name: d }).click(); await page.getByLabel('From').fill('22:00'); await page.getByLabel('To', { exact: true }).fill('06:00'); await page.getByLabel('Kind').selectOption('shift'); await page.getByText('until the next day').waitFor(); await shot('3-form'); await page.getByRole('button', { name: 'Save' }).click(); await day('Saturday').getByText('Night duty').waitFor()
  await day('Tuesday').getByText('Chemistry lab').click(); await page.getByLabel('Room or place').fill('Lab 9'); await page.getByRole('button', { name: 'Save' }).click(); await day('Tuesday').getByText('Lab 9').waitFor()
  await day('Saturday').getByText('Night duty').click(); await page.getByRole('button', { name: 'Remove' }).click(); await until(page, () => !document.querySelector('[aria-label=Saturday] .week-slot')); await page.getByRole('button', { name: 'Undo' }).click(); await day('Saturday').getByText('Night duty').waitFor()

  // A week off, and one day of it brought back
  const next = await run(() => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); const x = (n) => { const e = new Date(d); e.setDate(d.getDate() + n); return `${e.getFullYear()}-${String(e.getMonth() + 1).padStart(2, '0')}-${String(e.getDate()).padStart(2, '0')}` }; return [x(0), x(6)] })
  await page.getByRole('button', { name: 'Days off' }).click(); await page.getByLabel('First day').fill(next[0]); await page.getByLabel('Last day').fill(next[1]); await page.getByRole('button', { name: 'Take them off' }).click(); await page.getByRole('heading', { name: 'Days off' }).waitFor()
  assert.equal((await run((n) => window.asistoo.listEvents(n[0], n[1]), next)).filter((e) => e.slot).length, 0); await page.getByRole('button', { name: `Bring back ${next[0]}` }).click(); await until(page, () => document.querySelectorAll('.week-page .file').length === 5); await shot('4-days-off')

  // In the calendar, in the briefing, and by voice from anywhere
  assert.equal((await run((n) => window.asistoo.listEvents(n[0], n[1]), next)).filter((e) => e.slot).length, 1); await side('Calendar').click(); await page.getByRole('button', { name: 'Later' }).click(); await page.locator('.cal-col .event', { hasText: 'Physics' }).waitFor(); await shot('5-calendar')
  assert.match(await ask('what classes do I have on Monday'), /Physics from 9:00 AM to 10:30 AM in room B12/); assert.match(await ask('brief me'), /(?:You have (?:one|two|three)|No classes today|You are done for today)/)
  await ask('open my timetable'); await page.locator('.week-page').waitFor()
  await page.setViewportSize({ width: 760, height: 900 }); await shot('6-narrow'); assert.ok(await run(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth))
  await page.setViewportSize({ width: 1180, height: 800 }); await ask('clear my weekly schedule'); await ask('yes'); await page.getByText('Your week is empty').waitFor()
  assert.deepEqual(errors, []); console.log('Schedule test passed')
} catch (e) { if (out) await page.screenshot({ path: join(out, 'failed.png') }).catch(() => {}); console.log('errors:', errors); throw e } finally { await app.close(); rmSync(data, { recursive: true, force: true }) }
