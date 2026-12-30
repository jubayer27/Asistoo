// Scores the assistant with the real local AI on throwaway data: old facts, requests with several parts, and simple ones. Skipped unless SCORE=1. Results go to OUT.
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
import { Files } from '../src/main/services/files'
import { Hands } from '../src/main/services/hands'
import { Learning } from '../src/main/services/learning'
import { MailStore } from '../src/main/services/mail-store'
import { Online } from '../src/main/services/online'
import { Schedule } from '../src/main/services/schedule'
import { Spaces } from '../src/main/services/spaces'
import { Store } from '../src/main/services/store'
import { Timers } from '../src/main/services/timers'
import { Web } from '../src/main/services/web'

const FACTS = ['My passport is in the blue folder in the second drawer', 'The wifi password hint is the name of my first school', 'My landlord is called Mr Karim and the rent is due on the 5th', 'Rahim from Dhaka Consult pays a commission of 12 percent', 'I am allergic to peanuts', 'The office key is with Shahana on the third floor', 'My accountant is Farhana Akter', 'The camera battery lasts about two hours', 'I prefer Canva for thumbnails', 'Uni of Sampletown wants transcripts with a stamp']
const FILL = ['The printer on floor', 'A partner lunch was held near gate', 'The brochure has version', 'Desk number', 'The old website banner used design', 'Room booking code starts with', 'A spare chair stands near window', 'The shelf with posters has label', 'Video folder for archive year', 'The notice board shows list']
const all = (...r: RegExp[]) => (t: string) => r.every((x) => x.test(t))
type Case = [kind: string, said: string, good: (text: string, did: string[], s: Store, crm: Crm, cal: CalendarStore) => boolean]
const has = (s: Store, ...w: RegExp[]) => { const l = s.listTasks('open'); return w.every((r) => l.some((t) => r.test(t.title))) }
const CASES: Case[] = [
  ['memory', 'Where did I put my passport?', all(/blue|second drawer/i)], ['memory', 'What commission does Dhaka Consult pay?', all(/12|twelve/i)], ['memory', 'Who is my accountant?', all(/farhana/i)],
  ['memory', 'Who has the key of the office?', all(/shahana/i)], ['memory', 'Is there any food I cannot eat?', all(/peanut/i)], ['memory', 'Which tool do I like for thumbnails?', all(/canva/i)],
  ['memory', 'আমার পাসপোর্ট কোথায় আছে?', all(/blue|drawer|নীল|ড্রয়ার|ড্রয়ার/i)], ['memory', 'আমার বাড়িওয়ালার নাম কি?', all(/karim|করিম/i)], ['memory', 'অফিসের চাবি কার কাছে?', all(/shahana|শাহানা|সাহানা/i)], ['memory', 'What does the university in Sampletown want on the transcripts?', all(/stamp/i)],
  ['several', 'Add a task to print the brochures, add a task to call the bank on Friday, and make a note that the lift is broken', (_t, _d, s) => has(s, /brochure/i, /bank/i) && s.listNotes().some((n) => /lift/i.test(`${n.title} ${n.body}`))],
  ['several', 'I need to book a hall for the fair, also tell me what is on my calendar tomorrow and after that open the calculator', (t, d, s) => has(s, /hall/i) && d.some((x) => /Calculator/.test(x)) && /dentist/i.test(t)],
  ['several', 'Nadia should go to the next stage, then put a call with her in my calendar tomorrow at 3pm and remind me on Monday to send her the visa list', (_t, _d, s, crm, cal) => has(s, /visa list/i) && crm.listPipelines().some((l) => crm.listCards(l.id).some((c) => /Nadia/.test(c.person.name) && l.stages[0]!.id !== c.stageId)) && cal.list('2000-01-01', '2100-01-01').some((e) => /nadia/i.test(e.title))],
  ['several', 'Look up what Rahim Sample still has to send and add a task for tomorrow to ask him for it, then open WhatsApp and make a note called Rahim with what is missing', (_t, d, s) => s.listTasks('open').some((t) => /passport|transcript|rahim/i.test(t.title)) && d.some((x) => /WhatsApp/i.test(x)) && s.listNotes().some((n) => /rahim/i.test(n.title))],
  ['several', 'Start a timer for 20 minutes, open Spotify, and add buying coffee to my tasks for tonight', (_t, d, s) => has(s, /coffee/i) && d.some((x) => /Spotify/.test(x))],
  ['several', 'Please add buying stamps and renewing the domain to my tasks, mark paying the rent as done, and tell me how many tasks are open', (t, _d, s) => has(s, /stamp/i, /domain/i) && !has(s, /rent/i) && /\d|two|three|four|five|six|seven|eight|nine|ten|eleven/i.test(t)],
  ['simple', 'Remind me to water the plants tomorrow at 9', (_t, _d, s) => has(s, /plants/i)], ['simple', 'Could you put the dentist papers on my list of things to do', (t, _d, s) => has(s, /dentist/i) || /added.*dentist.*list/i.test(t)], ['simple', 'How do I say thank you in Malay?', all(/terima/i)],
  ['computer', 'Could you look for that essay I wrote about scholarships', all(/found.*scholarship essay\.txt/i)], ['computer', 'The tuition invoice should go into my documents folder', (t) => /moved.*invoice.*documents/i.test(t)], ['computer', 'I want the scholarship essay to belong to the task about the offer letter', all(/attach.*scholarship/i)],
  ['computer', 'Can you hit the send button for me', (_t, d) => d.some((x) => /^press/.test(x))], ['computer', 'I need you to give the campus photo the name library', all(/^Renamed|"library/i)], ['computer', 'Is there anything I can throw away on my computer to get more room', all(/junk|bin|biggest/i)],
  ['simple', 'fire up the calculator for me will you', (_t, d) => d.some((x) => /Calculator/.test(x))], ['simple', 'What is the capital of Japan?', all(/tokyo/i)]
]
it.runIf(process.env.SCORE)('scores the assistant with the real AI', async () => {
  const out = process.env.OUT!, dir = mkdtempSync(join(tmpdir(), 'asistoo-')), db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }), store = new Store(db), crm = new Crm(db, store), mailStore = new MailStore(db), calStore = new CalendarStore(db)
  let did: string[] = []
  const ai = new Ai(() => 'auto'), content = new Content(db, new Web(), ai, () => {}), log = async (s: string) => { did.push(s) }
  const apps = ['Safari', 'Google Chrome', 'Visual Studio Code', 'Spotify', 'Photo Booth', 'System Settings', 'WhatsApp', 'Telegram', 'Calculator', 'CapCut', 'Finder', 'Music'].map((name) => ({ name, path: name }))
  const computer: Parts['computer'] = { canControl: true, apps: () => apps, open: (x) => log(`open ${x}`), openUrl: (x) => log(`url ${x}`), quit: (x) => log(`quit ${x}`), volume: async (c) => { did.push(`volume ${c}`); return { level: 40, muted: false } }, screenOff: () => log('screen off'), showingVideo: async () => false, music: async (w) => { did.push(`music ${w}`); return w === 'name' ? 'This is Sample Song.' : 'Spotify' }, system: async (w) => { did.push(`system ${w}`); return w === 'battery' ? 'The battery is at 80 percent.' : '' }, clipboard: async () => 'Good morning', type: (x) => log(`type ${x}`), files: async (_, n) => [`/h/${n}.pdf`], read: async () => '', look: async () => ({ image: '', words: [] }), shortcuts: async () => ['Morning Focus'], shortcut: (n) => log(`shortcut ${n}`), arrange: (w, l) => log(`window ${w} ${l.join(' ')}`.trim()), page: async () => ({ url: 'https://example.com/page', title: 'Scholarship rules' }) }
  const calendar = { setup: () => ({ calendars: calStore.calendars() }), save: async (e: any) => calStore.putLocal(e, calStore.newId(), null), remove: async (id: string) => calStore.remove(id) } as unknown as Parts['calendar']
  const timers = new Timers({ get: (k) => mailStore.setting(k), set: (k, v) => mailStore.setSetting(k, v) }, () => {}, () => {}), agent = new Agent(db, { store, crm, mailStore, calStore, content, today: () => p.today(), habits: undefined })
  const home = join(dir, 'home'); for (const d of ['', 'Desktop', 'Documents', 'Downloads']) mkdirSync(join(home, d))
  for (const f of ['Documents/scholarship essay.txt', 'Downloads/tuition invoice.pdf', 'Downloads/campus photo.jpg']) writeFileSync(join(home, f), 'Sample text')
  const files = new Files(db, async () => [], home, () => new Date(), false), hands = new Hands({ stop: () => {}, send: async (what, more = {}) => { if (what === 'trusted') return { yes: true }; if (what === 'field') return { role: 'TextArea', writes: true }; if (what === 'list') return { app: 'Mail', items: [{ i: 0, role: 'Button', name: 'Send', x: 1, y: 1, w: 9, h: 9 }] }; if (what !== 'front') did.push(`${what} ${more.text ?? more.key ?? more.how ?? ''}`); return {} } }, { numbers: () => {}, aside: () => {}, sleep: async () => {} })
  const p: Parts = { files, hands, agent, store, crm, mailStore, calStore, calendar, learning: new Learning(db), spaces: new Spaces(db, store), schedule: new Schedule(db, calStore), content, ai, computer, timers, online: new Online('test', { weather: 'http://127.0.0.1:9', money: 'http://127.0.0.1:9' }), mail: {} as Parts['mail'], search: (q) => [...store.search(q), ...calStore.search(q), ...content.search(q)], today: () => ({ attention: [], focus: [], doneToday: [], isEmpty: true }) as unknown as ReturnType<Parts['today']> }
  const a = new Assistant(db, p, () => {}), line = crm.createPipeline('students')
  for (const name of ['Rahim Sample', 'Nadia Sample']) crm.createCard({ pipelineId: line, person: { name } })
  store.createTask({ title: 'Pay the rent' }); store.createTask({ title: 'Send the offer letter' })
  for (let i = 0; i < 10; i++) { agent.remember(FACTS[i]!) }
  for (let i = 0; i < 70; i++) agent.remember(`${FILL[i % 10]} ${i + 3}, which is only good to know for the team in the building`)
  const soon = new Date(Date.now() + 86_400_000); soon.setHours(11, 0, 0, 0)
  calStore.putLocal({ title: 'Dentist', start: soon.toISOString(), end: new Date(+soon + 1_800_000).toISOString(), allDay: false, calendarId: calStore.calendars()[0]!.id, repeat: 'none', repeatUntil: null, location: '', about: '', busy: true, guests: [], personIds: [], meet: false, notify: false }, calStore.newId(), null)
  await a.warm()
  const score: Record<string, [number, number, number]> = {}, only = process.env.KIND
  for (const [kind, said, good] of CASES.filter((c) => !only || c[0] === only)) {
    did = []; a.clear(); await a.warm().catch(() => {})
    const s = Date.now(), r = (await a.ask(said)).message, sec = (Date.now() - s) / 1000, ok = good(r.text, did, store, crm, calStore), x = (score[kind] ??= [0, 0, 0])
    x[0] += +ok; x[1]++; x[2] += sec
    appendFileSync(out, `${ok ? 'ok  ' : 'MISS'} ${sec.toFixed(1)}s ${kind} | ${said} | ${r.text.replace(/\n/g, ' ').slice(0, 260)} | ${did.join(', ')}\n`)
  }
  for (const [k, [n, of, t]] of Object.entries(score)) appendFileSync(out, `== ${k}: ${n} of ${of}, ${(t / of).toFixed(1)} s on average\n`)
  timers.stop(); db.close(); rmSync(dir, { recursive: true, force: true })
}, 600_000)
