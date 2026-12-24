// Checks the web answers, the briefing and the character in the real app, with a web of its own: node scripts/smoke-companion.mjs [folder for pictures]
// With AI=1 the local AI of this computer answers. Without it, only what works without an AI is checked.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { until } from './until.mjs'

const out = process.argv[2], data = mkdtempSync(join(tmpdir(), 'asistoo-companion-')), errors = [], asked = [], ai = !!process.env.AI
const PAGE = (extra = '') => `<html><body><main><h2>Fees of Example University</h2><p>The yearly tuition fee of Example University for international students is RM 18,450 and it is paid in two parts.</p><p>Students need a passport, an offer letter and a medical check before they can apply for the student visa.</p><p>The semester at Example University starts on 14 September and lasts for fifteen weeks in total.</p>${extra}</main></body></html>`
const web = createServer((q, r) => { asked.push(q.url); r.setHeader('content-type', 'text/html'); r.end(q.url.startsWith('/search') ? `<div class="result web-result"><a class="result__a" href="http://127.0.0.1:${web.address().port}/page">Fees of Example University</a><a class="result__snippet">Tuition fees</a></div>` : PAGE()) })
await new Promise((ok) => web.listen(0, '127.0.0.1', ok))
const app = await _electron.launch({ args: ['.', '--use-mock-keychain', '--mute-audio', '--use-fake-device-for-media-stream'], env: { ...process.env, ASISTOO_UNSEEN: '1', ASISTOO_COMPUTER: 'stand-in', ASISTOO_NEWS_URL: `http://127.0.0.1:${web.address().port}`, ...(!ai && { ASISTOO_OLLAMA_URL: 'http://127.0.0.1:9' }), ASISTOO_DATA_DIR: data } })
try {
  const page = await app.firstWindow(); page.setDefaultTimeout(8000)
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(e.message))
  await page.waitForFunction(() => window.asistoo)
  const run = (f, x) => page.evaluate(f, x), shot = async (n) => { if (out) { await page.waitForTimeout(300); await page.screenshot({ path: join(out, `${n}.png`) }) } }, go = (n) => page.locator('.side').getByText(n, { exact: true }).first().click()
  const ask = (t, at) => run(([x, y]) => window.asistoo.askAssistant(x, y), [t, at]), did = () => app.evaluate(() => globalThis.did)
  await run(async () => { const a = window.asistoo; await a.setVoice({ shortcut: '' }); if (a.finishSetup) await a.finishSetup().catch(() => {}); await a.addSample() })
  await page.reload(); await page.waitForFunction(() => window.asistoo)
  // Character, by voice and on the page.
  // Warm from the first start, with one idea that "yes" carries out.
  assert.equal((await page.evaluate(() => window.asistoo.companion())).style, 'human')
  let w = await ask('I am so tired'); assert.match(w.text, /Shall I set a timer for it\?$/); assert.equal(w.acts[0].idea, true); assert.match((await ask('yes')).text, /10 minute timer/); await ask('cancel the timer')
  w = await ask('add a task to buy stamps'); assert.match(w.text, /Shall I put it down for tomorrow/); await ask('yes'); assert.match((await ask('who are you')).text, /I'm Asistoo/)
  await ask('call me Boss'); await ask('change your character to butler'); assert.match((await ask('hello')).text, /^Good \w+, Boss\./); assert.match((await ask('mute')).lead, /^(Certainly|Very well|Of course|At once)/); assert.equal((await run(() => window.asistoo.companion())).style, 'butler')
  await go('Assistant'); await page.getByRole('button', { name: 'Voice', exact: true }).click(); await page.getByRole('heading', { name: 'Character and help' }).scrollIntoViewIfNeeded(); assert.equal(await page.getByLabel('What it calls you').inputValue(), 'Boss')
  await page.getByLabel('Humour').selectOption('some'); await until(page, async () => (await window.asistoo.companion()).humour === 'some')
  // Windows, short names, do not disturb.
  await ask('put this window on the left'); await ask('turn on do not disturb'); assert.ok((await did()).includes('window left')); assert.ok((await did()).includes('system quiet_on'))
  // A briefing that can be steered.
  const brief = (await ask('brief me')).text.split('\n\n'); assert.ok(brief.length > 2); assert.equal((await ask('skip', brief[0].slice(0, 25))).text, brief.slice(1).join('\n\n')); assert.equal((await ask('mute')).acts[0].state, 'done')
  // The web is asked only after a yes.
  const first = await ask('look up the tuition fee of Example University'); assert.equal(first.acts[0].state, 'waiting'); assert.match(first.acts[0].text, /DuckDuckGo/); assert.equal(asked.filter((x) => x.startsWith('/search')).length, 0)
  const yes = await ask('yes'); assert.equal(asked.filter((x) => x.startsWith('/search')).length, 1); assert.ok((await run(() => window.asistoo.companion())).web)
  if (ai) {
    assert.match(yes.text, /18,450/); assert.match(yes.text, /Source: Fees of Example University http/)
    assert.match((await ask('summarise this page')).text, /\w{4}/)
    await ask('research the costs of Example University'); await until(page, async () => (await window.asistoo.listNotes()).some((n) => n.title.startsWith('Research:')), undefined, 60_000)
    const note = (await run(() => window.asistoo.listNotes())).find((n) => n.title.startsWith('Research:')); assert.match(note.body, /18,450/); assert.match(note.body, /Sources\n\[1\]/)
    await go('Assistant'); await page.getByRole('button', { name: 'Chat', exact: true }).click(); await shot('2-answers')
  }
  // Watched pages can be seen and stopped.
  await ask('watch this page'); await page.getByRole('button', { name: 'Voice', exact: true }).click(); await page.getByText('Pages it looks at once a day').scrollIntoViewIfNeeded(); await shot('1-character')
  await page.locator('.routine', { hasText: 'Sample page' }).getByRole('button', { name: 'Stop' }).click(); await until(page, async () => !(await window.asistoo.companion()).watches.length)
  assert.deepEqual(errors, [])
  console.log(`Companion test passed${ai ? ' with the local AI' : ''}`)
} catch (e) { if (out) await (await app.firstWindow()).screenshot({ path: join(out, 'failed.png') }).catch(() => {}); console.log(errors); throw e } finally { await app.close(); web.close(); rmSync(data, { recursive: true, force: true }) }
