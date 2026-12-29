// A whole sample working day by talking only, from the briefing to the evening, in the real app with mail servers of its own: node scripts/smoke-day.mjs [folder for pictures]
// With AI=1 the local AI of this computer writes the replies and reads the document. Every person in it is invented.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { ME, PASSWORD, startServers } from '../tests/mail-servers.mjs'
import { until } from './until.mjs'

const out = process.argv[2], ai = !!process.env.AI, data = mkdtempSync(join(tmpdir(), 'asistoo-day-')), errors = [], talk = []
const server = await startServers()
const start = () => _electron.launch({ args: ['.', '--use-mock-keychain', '--mute-audio', '--use-fake-device-for-media-stream'], env: { ...process.env, ASISTOO_UNSEEN: '1', ASISTOO_COMPUTER: 'stand-in', ASISTOO_NEWS_URL: 'http://127.0.0.1:9', ...(ai ? {} : { ASISTOO_OLLAMA_URL: 'http://127.0.0.1:9' }), ASISTOO_DATA_DIR: data } })
let app = await start(), page
const ready = async () => { page = await app.firstWindow(); page.setDefaultTimeout(8000); page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(e.message)); await page.waitForFunction(() => window.asistoo) }
const run = (f, x) => page.evaluate(f, x), shot = async (n) => { if (out) { await page.waitForTimeout(300); await page.screenshot({ path: join(out, `${n}.png`) }) } }
const ask = async (t) => { const began = Date.now(), m = await run((x) => window.asistoo.askAssistant(x), t); talk.push(`> ${t}   (${((Date.now() - began) / 1000).toFixed(1)} s)\n${m.text}\n`); return m }, did = () => app.evaluate(() => globalThis.did), tasks = async () => (await run(() => window.asistoo.listTasks('open'))).map((t) => t.title)
try {
  await ready()
  await run(async (x) => { const a = window.asistoo; await a.setVoice({ shortcut: '' }); await a.finishSetup?.().catch(() => {}); await a.createPipeline('students'); await a.connectMail(x) }, { email: ME, name: 'Sam Sample', password: PASSWORD, imapHost: '127.0.0.1', imapPort: server.imapPort, smtpHost: '127.0.0.1', smtpPort: server.smtpPort })
  await page.reload(); await page.waitForFunction(() => window.asistoo); await until(page, async () => (await window.asistoo.mailCounts()).reply >= 3, undefined, 20_000)
  const count = server.outbox.length
  // Morning
  assert.ok((await ask('brief me')).text.length > 20)
  assert.equal((await ask('When I say new student with a name and a country, create a contact, add a passport task for tomorrow, remind me to call the student on Monday at 4pm, open WhatsApp and then set the volume to 30')).acts[0].state, 'done')
  assert.equal((await ask('new student Nadia Sample from Nepal')).acts.filter((a) => a.state === 'done').length, 5); assert.ok((await tasks()).some((t) => /passport/i.test(t) && /Nadia Sample/.test(t))); assert.ok((await did()).includes('volume 30'))
  // Emails. Nothing may go out before "send it".
  let m = await ask('go through my emails'); assert.ok(m.full); assert.match(m.text, /^1 of \d/)
  for (let i = 0; i < 6 && !/Nadia Sample writes/.test(m.text); i++) m = await ask('next')
  assert.match(m.text, /Nadia Sample writes about/); await ask('read it all')
  m = await ask('tell her that the deadline is 15 January and that I will call tomorrow'); assert.match(m.text, /To Nadia Sample, nadia@example\.com/); assert.match(m.text, /15/); assert.equal(server.outbox.length, count)
  await ask('yes'); assert.equal(server.outbox.length, count); await shot('1-reply')
  m = await ask('send it'); assert.match(m.text, /^Sent\./); assert.equal(server.outbox.length, count + 1); assert.match(JSON.stringify(server.outbox.at(-1)), /nadia@example\.com/)
  await ask('stop')
  // Follow-ups and a call
  await ask('create a contact called Omar Example with phone +601112345678')
  m = await ask('do my follow-ups'); for (let i = 0; i < 6 && !/Omar Example/.test(m.text); i++) m = await ask('next'); m = await ask('WhatsApp'); assert.match(m.text, /opened WhatsApp/); assert.match((await did()).at(-1), /^url https:\/\/wa\.me\/601112345678\?text=/); await ask('sent'); await ask('stop')
  m = await ask('I spoke with Nadia Sample, she sent the passport and I have to send her the fee list on Friday'); assert.match(m.text, /Wrote in the history of Nadia Sample/)
  if (ai) { assert.ok((await tasks()).some((t) => /fee list/i.test(t)), 'the task from the call'); assert.match(m.text, /Ticked Passport/) }
  // Content and a document
  if (ai) {
    m = await ask('video ideas about studying in Malaysia'); assert.match(m.text, /One: .+\nTwo: /); await ask('the second one'); assert.match((await ask('write the script')).text, /saved with the idea/); assert.match((await ask('a LinkedIn post')).text, /When should it go out/); assert.match((await ask('next Monday at 9am')).text, /Planned it for/)
    m = await ask('read my last download'); assert.match(m.text, /Shall I do this\?/); assert.ok(m.acts.every((a) => a.state === 'waiting')); assert.match(m.acts.map((a) => a.text).join(' '), /Jan 15, 2027/); await ask('yes'); await shot('2-document')
  }
  // A correction stays, also after a restart.
  await ask('open Recorder'); await ask('that was wrong'); await ask('the action'); assert.match((await ask('open my calendar')).text, /I(?: wi|')ll remember/)
  assert.match((await ask('evening review')).text, /You finished|No task was finished/); let e = await ask('yes'); for (let i = 0; i < 3 && !/Have a good evening/.test(e.text); i++) e = await ask('it went well'); assert.match(e.text, /Have a good evening/)
  await app.close(); app = await start(); await ready()
  const before = (await did()).length; assert.equal((await ask('please open recorder')).acts[0].text, 'Opened Calendar'); assert.equal((await did()).length, before)
  assert.equal((await ask('new student Lina Example from Bhutan')).acts.filter((a) => a.state === 'done').length, 5)
  // Several things at once, quiet time, a guide, the screen (a stand-in) and its own report
  m = await ask('Open Notes Sample, start a timer for 20 minutes and add buying coffee to my tasks for tonight'); assert.equal(m.acts.filter((a) => a.state === 'done').length, 3, m.text); assert.ok((await tasks()).some((t) => /coffee/i.test(t)))
  if (!ai) assert.match((await ask('Open Spotify, start a timer for 10 minutes and add a task to buy tea')).text, /Spotify/)
  assert.match((await ask('focus time for an hour')).text, /Focus time until/); assert.match((await ask('end focus time')).text, /over/)
  assert.match((await ask('where is the export button')).text, /"Export" is at the top right/)
  if (ai) assert.ok((await ask('how many people are in my contacts and who is from Nepal?')).text.length > 5)
  m = await ask('help me prepare a trip to the education fair'); assert.match(m.text, /steps/); await ask('done'); await ask('A plan for the stand'); assert.match((await ask('stop')).text, /stop at step 2/); assert.match((await ask('where did we stop')).text, /step 2/); await ask('stop')
  assert.match((await ask('I am starting on the coffee')).text, /Started/); await ask('done with the coffee')
  assert.ok((await ask('what do you know about how I work')).text.length > 20); assert.match((await ask('what got better this week')).text, /\d/)
  // The page with what it learned
  await ask('show what you learned'); await page.getByRole('heading', { name: 'What you corrected' }).waitFor(); await page.getByText('You told me').waitFor(); await page.getByRole('heading', { name: 'How you work' }).waitFor(); await page.getByRole('heading', { name: 'This week' }).waitFor(); await shot('3-learned')
  await run(() => window.asistoo.saveCompanion({ hints: 'quiet' })); assert.equal((await run(() => window.asistoo.companion())).hints, 'quiet')
  await page.getByRole('button', { name: 'Edit new student' }).click(); await page.getByLabel('Step 5', { exact: true }).fill('set the volume to 40'); await shot('4-edit'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await until(page, async () => (await window.asistoo.learned()).skills[0].steps[4] === 'set the volume to 40')
  await page.getByLabel('Use new student').click(); await until(page, async () => !(await window.asistoo.learned()).skills[0].on)
  assert.deepEqual(errors, [])
  console.log(`A whole day by talking passed${ai ? ' with the local AI' : ''}`)
} catch (e) { if (out) await page.screenshot({ path: join(out, 'failed.png') }).catch(() => {}); console.log(errors); throw e } finally { if (process.env.SHOW) console.log(talk.join('\n')); await app.close().catch(() => {}); await server.stop(); rmSync(data, { recursive: true, force: true }) }
