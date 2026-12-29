// Checks pages that people describe themselves, in the real app. Nothing appears and nothing is heard:
// node scripts/smoke-pages.mjs [folder for pictures]   With AI=1 the local AI also designs one.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { until } from './until.mjs'

const out = process.argv[2], data = mkdtempSync(join(tmpdir(), 'asistoo-pages-')), errors = []
if (out) mkdirSync(out, { recursive: true })
const app = await _electron.launch({ args: ['.', '--use-mock-keychain', '--mute-audio'], env: { ...process.env, ASISTOO_UNSEEN: '1', ASISTOO_COMPUTER: 'stand-in', ASISTOO_DATA_DIR: data, ...(!process.env.AI && { ASISTOO_OLLAMA_URL: 'http://127.0.0.1:9' }) } })
const page = await app.firstWindow(); page.setDefaultTimeout(10_000)
page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.waitForFunction(() => window.asistoo)
  const run = (f, x) => page.evaluate(f, x), ask = async (t) => (await run((x) => window.asistoo.askAssistant(x), t)).text, shot = async (n) => { if (out) { await page.waitForTimeout(300); await page.screenshot({ path: join(out, `${n}.png`) }) } }, side = (n) => page.locator('.side').getByRole('button', { name: n }), part = (n) => page.getByRole('region', { name: n, exact: true })
  await run(() => window.asistoo.setVoice({ shortcut: '', wake: false, languages: ['en'] })); await page.getByRole('button', { name: 'Skip the setup' }).click()

  // By voice: the page opens by itself, and the answer to the question names the folders
  assert.match(await ask('Create a page for my three courses with a calendar and my grades'), /What are the 3 courses called\?/); await page.locator('.space').waitFor(); await part('Calendar').waitFor()
  await ask('Maths, physics and chemistry'); await part('Folders').getByRole('button', { name: /Physics/ }).waitFor()
  await ask('add chapter 3 to the physics folder'); await ask('add a to-do list to this page'); await ask('add an essay on Friday at 5pm to my courses page'); await ask('add 85 for maths to grades'); await ask('add 74.5 for physics to grades')
  await until(page, () => document.querySelectorAll('.space-table tbody tr').length === 2); await shot('1-by-voice')

  // By hand: a folder with something in it, its day in the calendar, and a reminder for it
  await part('Folders').getByRole('button', { name: /Maths/ }).click(); await page.getByLabel('Add to this folder (Maths)').fill('Problem set 4 tomorrow 6pm'); await page.keyboard.press('Enter'); await part('Folders').getByText('Problem set 4').waitFor()
  await part('Calendar').getByRole('button', { name: /Problem set 4/ }).waitFor(); assert.ok((await run(() => window.asistoo.listTasks('open'))).some((t) => t.title === 'Problem set 4 (Courses)' && t.dueTime === '18:00'))
  await part('Folders').getByText('Problem set 4').click(); await page.getByLabel('Notes').last().fill('Questions 1 to 6'); await page.getByLabel('Link').fill('moodle.org/maths'); await page.getByLabel('Link').blur(); await page.getByRole('link', { name: 'Open link' }).waitFor(); await shot('2-entry'); await page.getByRole('button', { name: 'Close' }).click()
  await part('Folders').getByRole('button', { name: 'All folders' }).click()

  // A table: a row, a sum and an average
  await page.getByRole('button', { name: 'Add a row' }).click(); await until(page, () => document.querySelectorAll('.space-table tbody tr').length === 3); await page.locator('.space-table tbody tr').last().locator('input').first().fill('Chemistry'); await page.locator('.space-table tbody tr').last().locator('input[type=number]').first().fill('90'); await page.locator('.space-table tbody tr').last().locator('input[type=number]').first().blur(); await page.getByText('83.17 on average').waitFor()

  // Changing the page: parts, names, order, and back
  await page.getByRole('button', { name: 'Change this page' }).click(); await page.getByRole('button', { name: 'Board', exact: true }).click(); await page.getByRole('button', { name: 'Every day', exact: true }).click(); await page.getByRole('button', { name: 'Progress', exact: true }).click(); await page.getByLabel('Name of Physics').fill('Mechanics'); await page.getByLabel('Name of Physics').blur(); await shot('3-changing')
  await page.getByRole('button', { name: 'Remove Grades' }).click(); await page.getByText('Grades removed').waitFor(); await page.getByRole('button', { name: 'Undo' }).click(); await page.getByRole('button', { name: 'Remove Grades' }).waitFor(); await page.getByRole('button', { name: 'Finished' }).click()
  await page.getByLabel('Add a card (To do)').fill('Lab report'); await page.keyboard.press('Enter'); await page.getByLabel('Add something for every day (Every day)').fill('Read 20 pages'); await page.keyboard.press('Enter'); await page.getByLabel('Read 20 pages, today').click(); await page.getByLabel('Add to Progress').fill('4'); await page.keyboard.press('Enter'); await page.getByText('40%').waitFor()
  const card = page.locator('.card', { hasText: 'Lab report' }), to = part('Board').getByRole('region', { name: 'Doing' }); await card.dragTo(to); await to.getByText('Lab report').waitFor()

  // The line on top changes the page in plain words
  await page.getByLabel('Add or change something').fill('a folder called Biology'); await page.keyboard.press('Enter'); await part('Folders').getByRole('button', { name: /Biology/ }).waitFor()
  await page.getByLabel('Add or change something').fill('call the tutor on Monday'); await page.keyboard.press('Enter'); await page.locator('.row-title', { hasText: 'Call the tutor' }).waitFor()
  if (out) { await page.setViewportSize({ width: 1180, height: 2300 }); await shot('4-everything') }
  await page.setViewportSize({ width: 760, height: 900 }); await shot('5-narrow'); assert.ok(await run(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth)); await page.setViewportSize({ width: 1180, height: 800 })

  // Found again by searching, opened by name, typed on its own screen
  assert.equal((await run(() => window.asistoo.search('Chapter 3')))[0].kind, 'space'); await side('Today').click(); await ask('open my courses page'); await page.locator('.space').waitFor()
  await page.getByRole('button', { name: 'Create a page' }).click(); await page.getByRole('button', { name: 'Gym' }).click(); await shot('6-new'); await page.getByRole('button', { name: 'Build the page' }).click(); await page.locator('.space .title-field').waitFor(); await until(page, () => document.querySelector('.space .title-field').value !== 'Courses'); await shot('7-gym'); assert.equal((await run(() => window.asistoo.spaces())).length, 2)
  if (process.env.AI) { console.log(await ask('Create a page for the plants in my garden')); await shot('8-ai') }
  await ask('open my courses page'); await page.getByRole('button', { name: 'Change this page' }).click(); await page.getByRole('button', { name: 'Delete page' }).click(); await page.getByText('Page deleted').waitFor(); assert.ok(!(await run(() => window.asistoo.listTasks('open'))).some((t) => /Courses/.test(t.title))); await page.getByRole('button', { name: 'Undo' }).click(); await page.locator('.space').waitFor(); assert.ok((await run(() => window.asistoo.listTasks('open'))).some((t) => /Courses/.test(t.title)))
  assert.deepEqual(errors, []); console.log('Pages test passed')
} catch (e) { if (out) await page.screenshot({ path: join(out, 'failed.png') }).catch(() => {}); console.log('errors:', errors); throw e } finally { await app.close(); rmSync(data, { recursive: true, force: true }) }
