// Checks courses, assignments, exams, marks and practice in the real app. Nothing appears and nothing is heard:
// node scripts/smoke-study.mjs [folder for pictures]   With AI=1 the local AI writes the steps, the questions and the notes.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { until } from './until.mjs'

const out = process.argv[2], data = mkdtempSync(join(tmpdir(), 'asistoo-study-')), files = mkdtempSync(join(tmpdir(), 'asistoo-files-')), errors = []
writeFileSync(join(files, 'chapter 3.txt'), `Normal forms\n\nA table is in first normal form when every field holds one single value. It is in second normal form when, in addition, every other column depends on the whole key and not only on a part of it. In third normal form no column depends on another column that is not a key.\n\nNormal forms avoid saying the same fact twice. When a fact is stored twice, a change can reach one place and miss the other, and then the data contradicts itself. This is called an update anomaly.\n\nSometimes a table is left in a lower form on purpose, because joining many tables makes reading slower. This is called denormalisation.`)
const app = await _electron.launch({ args: ['.', '--use-mock-keychain', '--mute-audio'], env: { ...process.env, ASISTOO_UNSEEN: '1', ASISTOO_COMPUTER: 'stand-in', ASISTOO_DATA_DIR: data, ...(!process.env.AI && { ASISTOO_OLLAMA_URL: 'http://127.0.0.1:9' }) } })
const page = await app.firstWindow(); page.setDefaultTimeout(10_000)
page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.waitForFunction(() => window.asistoo)
  const run = (f, x) => page.evaluate(f, x), ask = async (t) => (await run((x) => window.asistoo.askAssistant(x), t)).text, shot = async (n) => { if (out) { await page.waitForTimeout(300); await page.screenshot({ path: join(out, `${n}.png`), fullPage: true }) } }, nav = (n) => page.locator('.side').getByText(n, { exact: true }).click()
  await run(() => window.asistoo.setVoice({ shortcut: '', wake: false, languages: ['en'] })); await page.getByRole('button', { name: 'Skip the setup' }).click()
  await nav('Learning'); await page.getByLabel('Add a topic').fill('Databases'); await page.getByLabel('Add a topic').press('Enter'); await page.getByRole('heading', { name: 'Assignments and exams' }).waitFor()

  // An assignment by hand
  const day = (n) => { const d = new Date(Date.now() + n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  await page.getByLabel('New assignment or exam').fill('Essay on normal forms'); await page.getByLabel('Due', { exact: true }).first().fill(day(9)); await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByLabel('Counts for (%)').fill('40'); await page.getByLabel('What is asked?').fill('Explain the first three normal forms with an example of your own. 1500 words, at least five sources.'); await page.getByLabel('What is asked?').blur(); await page.getByText('40% of the grade').waitFor()
  await page.getByRole('button', { name: 'Suggest steps' }).click(); await page.getByRole('button', { name: 'Add these steps' }).click({ timeout: 120_000 }); await until(page, () => document.querySelectorAll('.work-in .row').length >= 4); await shot('assignment')
  const tasks = await run(() => window.asistoo.listTasks('open')); assert.ok(tasks.some((t) => t.title === 'Essay on normal forms (Databases)' && t.dueDate === day(9))); assert.ok(tasks.length >= 5); if (process.env.AI) console.log(tasks.map((t) => `${t.dueDate} ${t.title}`).join('\n'))
  await page.locator('.work-in .check').first().click(); await page.getByText(/1 of \d steps/).first().waitFor()

  // By voice, and the marks
  assert.match(await ask('I have a database exam in 3 weeks'), /exam "Database exam"/); assert.match(await ask('What exams do I have?'), /Database exam/)
  assert.match(await ask('I got 34 out of 40 for the essay'), /85%/); await page.getByLabel('Target (%)').fill('80'); await page.getByLabel('Target (%)').blur(); await page.getByText(/You need 76.7% on average/).waitFor(); await shot('marks')

  // A file of the course
  await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, join(files, 'chapter 3.txt'))
  await page.getByRole('button', { name: 'Attach a file' }).last().click(); await page.getByRole('button', { name: 'chapter 3.txt', exact: true }).waitFor()
  if (process.env.AI) {
    await page.getByRole('button', { name: 'Make practice questions' }).click(); await page.locator('.steps-found li').first().waitFor({ timeout: 180_000 }); console.log(await page.locator('.steps-found').innerText())
    await page.getByRole('button', { name: 'Write study notes' }).click(); await page.locator('.note-links button').first().waitFor({ timeout: 180_000 }); console.log(await run(async () => (await window.asistoo.getNote((await window.asistoo.listNotes()).find((n) => /^Study notes/.test(n.title)).id)).body))
  }
  // Practice before the day
  const id = (await run(() => window.asistoo.learning())).topics.find((t) => t.name === 'Databases').id
  await run((topicId) => Promise.all([['What is a key?', 'It names a row.'], ['What is an index?', 'It makes reading faster.']].map(([front, back]) => window.asistoo.saveRecall({ topicId, front, back }))), id)
  await page.getByRole('button', { name: 'Practise all' }).click(); await page.getByRole('button', { name: 'Show answer' }).click(); await page.getByRole('button', { name: 'Remembered' }).click(); await page.getByText('1 left').waitFor().catch(() => {}); await shot('practice'); await page.getByRole('button', { name: 'Back', exact: true }).click()
  assert.match(await ask('Quiz me on databases'), /your own questions/); await ask('stop')

  // Overview, and undo of a deleted assignment
  await page.getByRole('button', { name: 'Learning', exact: true }).last().click(); await page.getByRole('heading', { name: 'Coming up' }).waitFor(); await page.locator('.coming').getByText('Database exam').waitFor(); await shot('learning')
  await page.locator('.coming').getByText('Database exam').click(); await page.locator('.work .row-main', { hasText: 'exam' }).first().click(); await page.getByRole('button', { name: 'Delete', exact: true }).click(); await page.getByText('exam deleted').waitFor(); await page.getByRole('button', { name: 'Undo' }).click(); await page.locator('.work .row-main', { hasText: 'exam' }).first().waitFor()
  assert.ok(await run(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  assert.deepEqual(errors, []); console.log('Study test passed')
} catch (e) { if (out) await page.screenshot({ path: join(out, 'failed.png') }).catch(() => {}); console.log('errors:', errors); throw e } finally { await app.close(); rmSync(data, { recursive: true, force: true }); rmSync(files, { recursive: true, force: true }) }
