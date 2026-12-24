// Checks the agent in the real app, without the AI and without anything appearing on the screen: node scripts/smoke-agent.mjs [folder for pictures]
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { until } from './until.mjs'

const out = process.argv.slice(2).find((x) => !x.startsWith('--')), data = mkdtempSync(join(tmpdir(), 'asistoo-agent-')), errors = []
const app = await _electron.launch({ args: ['.', '--use-mock-keychain', '--mute-audio', '--use-fake-device-for-media-stream', ...process.argv.slice(2).filter((x) => x.startsWith('--password-store='))], env: { ...process.env, TZ: zone(), ASISTOO_UNSEEN: '1', ASISTOO_COMPUTER: 'stand-in', ASISTOO_OLLAMA_URL: 'http://127.0.0.1:9', ASISTOO_DATA_DIR: data } })
let said = ''; for (const x of [app.process().stdout, app.process().stderr]) x?.on('data', (d) => { said = (said + d).slice(-6000) })
/** A time zone where it is about ten in the morning, so that there is a day left to plan. */
function zone() { const off = 10 - new Date().getUTCHours(), n = off < -12 ? off + 24 : off > 12 ? off - 24 : off; return n === 0 ? 'UTC' : `Etc/GMT${n > 0 ? '-' : '+'}${Math.abs(n)}` }
try {
  const page = await app.firstWindow(); page.setDefaultTimeout(8000)
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(e.message))
  await page.waitForFunction(() => window.asistoo)
  const run = (f, x) => page.evaluate(f, x), shot = async (n) => { if (out) { await page.waitForTimeout(300); await page.screenshot({ path: join(out, `${n}.png`) }) } }, go = (n) => page.locator('.side').getByText(n, { exact: true }).first().click()
  const ask = (t) => run((x) => window.asistoo.askAssistant(x), t)
  await run(async () => { const a = window.asistoo; await a.setVoice({ shortcut: '' }); if (a.finishSetup) await a.finishSetup().catch(() => {}); await a.addSample() })
  await page.reload(); await page.waitForFunction(() => window.asistoo)
  // Planning the day from the suggestion, and taking it back.
  await go('Today'); await page.getByRole('heading', { name: 'Suggested next' }).waitFor(); await shot('1-suggestions')
  await page.getByRole('button', { name: 'Plan it' }).click(); await page.getByRole('button', { name: 'Plan again' }).first().waitFor(); await page.locator('.planned').first().waitFor()
  assert.ok((await page.locator('.planned').count()) >= 2); await shot('2-planned')
  const first = await page.locator('.planned .row-title').first().textContent(), before = await page.locator('.planned').count()
  await page.locator('.planned').first().getByRole('button', { name: /out of the plan/ }).click(); await page.waitForFunction((n) => document.querySelectorAll('.planned').length === n - 1, before); assert.ok(first)
  // Hiding a suggestion.
  const s = page.locator('.suggest li').first(), text = await s.locator('b').textContent(); await s.getByRole('button', { name: /^Not now/ }).click(); await page.waitForFunction((t) => ![...document.querySelectorAll('.suggest b')].some((b) => b.textContent === t), text)
  // Memory.
  await ask('Remember that my office opens at 9'); await go('Assistant'); await page.getByRole('button', { name: 'Memory', exact: true }).click()
  await page.getByPlaceholder(/first consultation/).fill('I film on Sundays'); await page.getByRole('button', { name: 'Add', exact: true }).click(); await page.getByRole('button', { name: 'Forget: I film on Sundays' }).waitFor(); await shot('3-memory')
  await page.getByRole('button', { name: 'Forget: I film on Sundays' }).click(); await until(page, async () => (await window.asistoo.agent()).memories.length === 1)
  // Several things at once, follow-up words, and a question before deleting.
  assert.equal((await ask('Remind me to call Rahim tomorrow at 4 and open the calendar')).acts.length, 2)
  assert.equal((await ask('I have to buy printer ink and pay the office rent tomorrow')).acts[0].state, 'done')
  await ask('Remind me to water the plants tomorrow'); assert.match((await ask('move it to saturday')).text, /Moved "Water the plants"/)
  assert.equal((await ask('delete it')).acts[0].state, 'waiting'); assert.match((await ask('yes')).text, /Deleted the task/)
  await ask('What should I do now?'); await go('Assistant'); await page.getByRole('button', { name: 'Chat', exact: true }).click(); await shot('4-chat')
  // A goal with its progress.
  await run(() => window.asistoo.saveGoal({ title: 'Launch the IELTS course', deadline: '2030-01-20' })); await go('Tasks'); await page.getByText('Launch the IELTS course').waitFor(); await page.locator('.goals').scrollIntoViewIfNeeded(); await shot('5-goals')
  await page.getByRole('button', { name: 'Edit Launch the IELTS course' }).click(); await page.getByLabel('Goal', { exact: true }).fill('Launch the new IELTS course'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.getByRole('button', { name: 'Goal reached: Launch the new IELTS course' }).click(); await until(page, async () => !(await window.asistoo.agent()).goals.length)
  await page.locator('.row-main').first().click(); await page.getByLabel('Takes').selectOption('90'); await until(page, async () => (await window.asistoo.listTasks('open')).some((t) => t.minutes === 90)); await shot('6-task')
  await go('Settings'); await page.getByLabel('Tell me when planned work starts, and when the plan slips').click(); await until(page, async () => !(await window.asistoo.agent()).tell)
  // Settings by talking: the screen follows, big changes ask first, and everything can be taken back.
  await ask('hide the news page'); await page.waitForFunction(() => ![...document.querySelectorAll('.side *')].some((x) => x.textContent === 'News')); await ask('undo'); await page.waitForFunction(() => [...document.querySelectorAll('.side *')].some((x) => x.textContent === 'News'))
  await ask('my work hours are 10 to 7, not on Friday'); assert.deepEqual((await run(() => window.asistoo.getHours())).days[5], null); assert.equal((await run(() => window.asistoo.getHours())).days[1].join(), '10:00,19:00')
  await ask('open at login'); assert.equal((await run(() => window.asistoo.setup())).atLogin, true); await ask('undo'); assert.equal((await run(() => window.asistoo.setup())).atLogin, false)
  await ask('speak slower'); assert.equal((await run(() => window.asistoo.voiceSetup())).speed, 0.85)
  assert.equal((await ask('add a pipeline')).acts.length, 0)
  const board = (await run(() => window.asistoo.listPipelines()))[0], open = board.stages[1]; await ask(`remove the stage ${open.name} in ${board.name}`); assert.equal((await run(() => window.asistoo.listPipelines()))[0].stages.length, board.stages.length)
  await ask('yes'); assert.equal((await run(() => window.asistoo.listPipelines()))[0].stages.length, board.stages.length - 1); await ask('undo'); assert.deepEqual((await run(() => window.asistoo.listPipelines()))[0].stages, board.stages)
  await go('Settings'); await shot('7-settings'); await page.getByRole('button', { name: 'Set up by talking' }).click(); await page.getByText('When do you work?', { exact: false }).first().waitFor(); await ask('9 to 5'); await ask('stop'); await ask('what can I change?'); await ask('what did you change today?'); await page.getByText('Today I changed', { exact: false }).first().waitFor(); await shot('8-by-talking')
  assert.deepEqual(errors, [])
  console.log('Agent test passed')
} catch (e) { console.log(errors, `The app said:\n${said}`); if (out) await app.windows()[0]?.screenshot({ path: join(out, 'failed.png') }).catch(() => {}); throw e } finally { await app.close(); rmSync(data, { recursive: true, force: true }) }
