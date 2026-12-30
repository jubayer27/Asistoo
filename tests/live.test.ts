// Tries requests with the real local AI on throwaway data. Skipped unless LIVE names a file with one request per line. The answers are written to OUT.
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it } from 'vitest'
import { openApp } from '../src/main/db/open'
import { Ai } from '../src/main/services/ai'
import { Agent } from '../src/main/services/agent'
import { Assistant, type Parts } from '../src/main/services/assistant'
import { CalendarStore } from '../src/main/services/calendar-store'
import { Content } from '../src/main/services/content'
import { Crm } from '../src/main/services/crm'
import { Learning } from '../src/main/services/learning'
import { MailStore } from '../src/main/services/mail-store'
import { Online } from '../src/main/services/online'
import { Schedule } from '../src/main/services/schedule'
import { Spaces } from '../src/main/services/spaces'
import { Store } from '../src/main/services/store'
import { Timers } from '../src/main/services/timers'
import { Web } from '../src/main/services/web'

it.runIf(process.env.LIVE)('answers with the real AI', async () => {
  const out = process.env.OUT!, dir = mkdtempSync(join(tmpdir(), 'asistoo-')), db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }), store = new Store(db), crm = new Crm(db, store), mailStore = new MailStore(db), calStore = new CalendarStore(db)
  let did: string[] = []
  const ai = new Ai(() => 'auto'), content = new Content(db, new Web(), ai, () => {}), log = async (s: string) => { did.push(s) }
  const apps = ['Safari', 'Google Chrome', 'Visual Studio Code', 'Spotify', 'Photo Booth', 'System Settings', 'WhatsApp', 'Telegram', 'Calculator', 'CapCut', 'Finder', 'Music'].map((name) => ({ name, path: name }))
  const computer: Parts['computer'] = { canControl: true, apps: () => apps, open: (x) => log(`open ${x}`), openUrl: (x) => log(`url ${x}`), quit: (x) => log(`quit ${x}`), volume: async (c) => { did.push(`volume ${c}`); return { level: 40, muted: false } }, screenOff: () => log('screen off'), showingVideo: async () => false, music: async (w) => { did.push(`music ${w}`); return w === 'name' ? 'This is Sample Song.' : 'Spotify' }, system: async (w) => { did.push(`system ${w}`); return w === 'battery' ? 'The battery is at 80 percent.' : '' }, clipboard: async () => 'Good morning', type: (x) => log(`type ${x}`), files: async (_, n) => [`/h/${n}.pdf`], read: async () => '', look: async () => ({ image: '', words: [] }), shortcuts: async () => ['Morning Focus'], shortcut: (n) => log(`shortcut ${n}`), arrange: (w, l) => log(`window ${w} ${l.join(' ')}`.trim()), page: async () => ({ url: 'https://example.com/page', title: 'Scholarship rules' }) }
  const calendar = { setup: () => ({ calendars: calStore.calendars() }), save: async (e: any) => calStore.putLocal(e, calStore.newId(), null), remove: async (id: string) => calStore.remove(id) } as unknown as Parts['calendar']
  const timers = new Timers({ get: (k) => mailStore.setting(k), set: (k, v) => mailStore.setSetting(k, v) }, () => {}, () => {}), agent = new Agent(db, { store, crm, mailStore, calStore, content, today: () => p.today() })
  const p: Parts = { agent, store, crm, mailStore, calStore, calendar, learning: new Learning(db), spaces: new Spaces(db, store), schedule: new Schedule(db, calStore), content, ai, computer, timers, online: new Online('test', { weather: 'http://127.0.0.1:9', money: 'http://127.0.0.1:9' }), mail: {} as Parts['mail'], search: (q) => [...store.search(q), ...calStore.search(q), ...content.search(q)], today: () => ({ attention: [], focus: [], doneToday: [], isEmpty: true }) as unknown as ReturnType<Parts['today']> }
  const a = new Assistant(db, p, () => {}), line = crm.createPipeline('students')
  for (const name of ['Rahim Sample', 'Nadia Sample']) crm.createCard({ pipelineId: line, person: { name } })
  store.createTask({ title: 'Pay the rent' }); store.createTask({ title: 'Send the offer letter' })
  await a.warm()
  for (const t of readFileSync(process.env.LIVE!, 'utf8').split('\n').filter(Boolean)) { did = []; const s = Date.now(), m = (await a.ask(t)).message; appendFileSync(out, `${((Date.now() - s) / 1000).toFixed(1)}s | ${t} | ${m.text.replace(/\n/g, ' ').slice(0, 200)} | ${m.acts.map((x) => x.state).join(',')} | ${did.join('; ')}\n`) }
  timers.stop(); db.close(); rmSync(dir, { recursive: true, force: true })
}, 600_000)
