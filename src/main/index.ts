import { randomUUID } from 'node:crypto'
import { existsSync, appendFileSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, Notification, safeStorage, screen, session, Tray, shell, systemPreferences, utilityProcess, type MenuItemConstructorOptions, powerMonitor } from 'electron'
import { z, ZodError } from 'zod'
import { callHint } from '@shared/wake'
import type { CsvFile } from '@shared/crm'
import { parseCsv } from '@shared/csv'
import { timeLabel, toDay, toTime } from '@shared/dates'
import { API_METHODS, type Api } from '@shared/types'
import type { EarState, Go, VoicePrefs } from '@shared/assistant'
import { askFor } from '@shared/papers'
import { saveSubtitles, subtitles, writeReport } from './services/extras'
import { Phone, PhoneTasks, appleReminders } from './services/phone'
import { Projects } from './services/projects'
import { sayPlace } from '@shared/schedule'
import { Schedule } from './services/schedule'
import { Spaces } from './services/spaces'
import { material, planned, Study } from './services/study'
import { Recorder } from './services/recorder'
import { PAGES, STEP_NAMES, type Page, type SetupState } from '@shared/setup'
import { Ai } from './services/ai'
import { LIVELY } from '@shared/habits'
import { Agent } from './services/agent'
import { Habits } from './services/habits'
import { Assistant } from './services/assistant'
import { Automations } from './services/automations'
import { thisComputer, type Computer } from './services/computer'
import { aloud } from '@shared/speaking'
import { Files } from './services/files'
import { Hands, Helper, type Fingers } from './services/hands'
import { Breaks, HUMOUR, STYLES } from '@shared/companion'
import { Research, SEARCH } from './services/research'
import { Online, SERVICES } from './services/online'
import { Timers, type Timer } from './services/timers'
import { sayLength } from '@shared/everyday'
import { LocalModels, thisHost, type Host } from './services/local-ai'
import { Settings, type Task as Job } from './services/settings'
import { Ear } from './services/ear'
import { picture } from './services/menu-icon'
import { Speaker } from './services/speaker'
import { Voice, type Worker } from './services/voice'
import { CalendarService } from './services/calendar'
import { CalendarStore } from './services/calendar-store'
import { GOOGLE } from './services/google'
import { Content } from './services/content'
import { Day } from './services/day'
import { Learning } from './services/learning'
import { Money } from './services/money'
import { POWERS } from '@shared/power'
import { keep } from './services/mail-tasks'
import { limits, power, usePower } from './services/power'
import { span, type Span } from '@shared/money'
import { News } from './services/news'
import { Web } from './services/web'
import { Crm } from './services/crm'
import { Mail } from './services/mail'
import { MailStore } from './services/mail-store'
import { Store } from './services/store'
import { Cloud } from './services/cloud'
import { Vault, type SecretBox } from './services/vault'

app.setName('Asistoo')
// A test without a folder of its own must never open the real data.
// A test run never shows an alert. It says what went wrong and ends.
if (process.env.ASISTOO_UNSEEN === '1') {
  const end = (e: unknown) => { const t = `MAIN ERROR ${e instanceof Error ? e.stack : String(e)}`; console.error(t); if (process.env.ASISTOO_ERRORS) appendFileSync(process.env.ASISTOO_ERRORS, `${t}\n`); process.exit(1) }
  process.on('uncaughtException', end); process.on('unhandledRejection', end); dialog.showErrorBox = (t, x) => end(`${t}: ${x}`)
  // The test tool turns the password store of Linux off, and without one the app does not open.
  if (process.platform === 'linux' && process.env.ASISTOO_PASSWORD_STORE) app.commandLine.appendSwitch('password-store', process.env.ASISTOO_PASSWORD_STORE)
}
if (process.env.ASISTOO_UNSEEN && !process.env.ASISTOO_DATA_DIR) { console.error('ASISTOO_UNSEEN needs ASISTOO_DATA_DIR'); process.exit(1) }
app.setPath('userData', process.env.ASISTOO_DATA_DIR ?? join(app.getPath('appData'), 'Asistoo'))

const dataDir = join(app.getPath('userData'), 'data')
const box: SecretBox = {
  available: () => safeStorage.isEncryptionAvailable(),
  seal: (text) => safeStorage.encryptString(text),
  open: (data) => safeStorage.decryptString(data)
}
const vault = new Vault(dataDir, box)
let store: Store
let crm: Crm
let mailStore: MailStore
let mail: Mail
let ai: Ai
let cloud: Cloud
let calStore: CalendarStore
let calendar: CalendarService
let news: News
let learning: Learning
let money: Money
let day: Day
let content: Content
let assistant: Assistant
let agent: Agent
let voice: Voice
let speaker: Speaker
let ear: Ear
let settings: Settings
let rules: Automations
let research: Research
let models: LocalModels
// Tests use stand-ins for Google and news sites on this computer. A released app ignores these.
const standIn = (url = '') => (!app.isPackaged && /^http:\/\/127\.0\.0\.1:\d+$/.test(url) ? url : null)
const fakeOllama = standIn(process.env.ASISTOO_OLLAMA_URL) ?? undefined, fakeGoogle = standIn(process.env.ASISTOO_GOOGLE_URL), fakeNews = standIn(process.env.ASISTOO_NEWS_URL)
/** Tests must not change the sound or quit apps on the computer they run on. */
const testing = !app.isPackaged && process.env.ASISTOO_COMPUTER === 'stand-in'
/** Automatic tests run without anything appearing on the screen. Only possible together with a separate data folder. */
const unseen = !!process.env.ASISTOO_DATA_DIR && process.env.ASISTOO_UNSEEN === '1'
if (unseen && process.platform === 'darwin') app.setActivationPolicy('accessory')
const show = (w: BrowserWindow | null) => { if (!w) return; if (unseen) { w.setOpacity(0); w.setIgnoreMouseEvents(true); w.showInactive() } else w.show() }
const computer: Computer = testing
  ? (() => { const did = ((globalThis as any).did = [] as string[]), log = async (s: string) => { did.push(s) }; return { canControl: true, apps: () => [{ name: 'Notes Sample', path: '/x/Notes Sample.app' }, { name: 'Recorder', path: '/x/Recorder.app' }], open: (p) => log(`open ${p}`), openUrl: (u) => log(`url ${u}`), quit: (a) => log(`quit ${a}`), volume: async (c) => { did.push(`volume ${c}`); return { level: 50, muted: false } }, screenOff: () => log('screen off'), showingVideo: async () => false, music: async (w) => { did.push(`music ${w}`); return w === 'name' ? 'This is Sample Song, by Nobody.' : 'Music' }, system: async (w) => { did.push(`system ${w}`); return w === 'battery' ? 'The battery is at 80 percent.' : '' }, clipboard: async () => 'Copied words', type: (t) => log(`type ${t}`), read: async (f) => /\.txt$/.test(f) && existsSync(f) ? readFileSync(f, 'utf8') : 'OFFER LETTER\nDear Nadia Sample, Example University offers you a place.\nPlease accept this offer by 15 January 2027.', files: async (w, n) => [`/x/${w === 'find' ? `${n}.pdf` : w === 'last' ? 'Newest.pdf' : n}`], look: async () => { did.push('look'); return { image: '', words: [{ text: 'Could not connect to the server. Error 1009', x: 0.5, y: 0.4 }, { text: 'Export', x: 0.92, y: 0.06 }] } }, shortcuts: async () => ['Morning Focus'], shortcut: (n) => log(`shortcut ${n}`), arrange: (w, l) => log(`window ${w} ${l.join(' ')}`.trim()), page: async () => ({ url: `${fakeNews ?? 'https://example.com'}/page`, title: 'Sample page' }) } })()
  : thisComputer(shell, { read: async () => clipboard.readText(), write: async (t) => clipboard.writeText(t), hide: () => { if (talk?.isVisible()) talk.hide() }, unseen: (on) => { if (talk && !talk.isDestroyed()) talk.setContentProtection(on) }, mayRecord: () => systemPreferences.getMediaAccessStatus('screen') !== 'denied', area: () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea })
/** Clicking and typing for the user. Only a Mac has the small helper for it. */
const helper: Fingers | null = testing
  ? { send: async (what, more = {}) => { const did = (globalThis as any).did as string[], sample = (globalThis as any).screenSample ?? [{ i: 0, role: 'Button', name: 'Send', x: 40, y: 40, w: 60, h: 20 }, { i: 1, role: 'TextField', name: 'Subject', x: 40, y: 80, w: 200, h: 20 }]; if (what === 'trusted') return { yes: true }; if (what === 'front') return { app: 'Notes Sample', pid: 1 }; if (what === 'field') return { role: 'TextArea', writes: true, secret: false, selected: 'helo wrld' }; if (what === 'list') return { app: 'Notes Sample', items: more.menus ? [...sample, { i: 9, role: 'MenuItem', name: 'Export…', x: 0, y: 0, w: 0, h: 0 }] : sample }; if (what === 'bin') return { moved: (more.paths as string[]).map((from) => ({ from, to: from })) }; did.push(`${what} ${more.text ?? more.key ?? more.how ?? ''}${more.i ?? ''}`.trim()); return {} }, stop: () => {} }
  : process.platform === 'darwin' ? new Helper(app.isPackaged ? join(process.resourcesPath, 'hands') : join(app.getAppPath(), 'native/build/hands')) : null
let boards: BrowserWindow[] = []
/** Numbers over everything that can be clicked. They hold no text of other apps and let every click through. */
function drawNumbers(l: { n: number; x: number; y: number }[] | null) {
  for (const b of boards) if (!b.isDestroyed()) b.destroy()
  boards = []
  if (!l?.length || unseen) return
  for (const d of screen.getAllDisplays()) {
    const here = l.filter((p) => p.x >= d.bounds.x && p.x < d.bounds.x + d.bounds.width && p.y >= d.bounds.y && p.y < d.bounds.y + d.bounds.height)
    if (!here.length) continue
    const w = new BrowserWindow({ ...d.bounds, show: false, frame: false, transparent: true, hasShadow: false, resizable: false, movable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, enableLargerThanScreen: true, ...(process.platform === 'darwin' && { type: 'panel' }), webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } })
    w.setIgnoreMouseEvents(true); w.setAlwaysOnTop(true, 'screen-saver'); w.setBounds(d.bounds)
    const at = here.map((p) => `<b style="left:${Math.round(Math.max(0, p.x - d.bounds.x - 4))}px;top:${Math.round(Math.max(0, p.y - d.bounds.y - 6))}px">${p.n}</b>`).join('')
    void w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<style>body{margin:0;overflow:hidden}b{position:absolute;font:600 11px/15px system-ui;padding:0 4px;border-radius:4px;background:#1b1b1f;color:#fff;box-shadow:0 0 0 1px #fff9}</style>${at}`)}`).then(() => { if (!w.isDestroyed()) w.showInactive() }).catch(() => {})
    boards.push(w)
  }
}
const hands = helper && new Hands(helper, {
  numbers: drawNumbers,
  // The keys go to the app below, and the click passes through our own small window.
  aside: () => { if (!talk || talk.isDestroyed() || !talk.isVisible() || unseen) return; if (talk.isFocused()) { talk.hide(); if (hands!.mode) talk.showInactive() } const t = talk; t.setIgnoreMouseEvents(true); setTimeout(() => { if (!t.isDestroyed()) t.setIgnoreMouseEvents(false) }, 2500) },
  words: async () => { const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea; return (await computer.look()).words.map((w) => ({ text: w.text, x: a.x + w.x * a.width, y: a.y + w.y * a.height })) },
  changed: () => { if (talk && !talk.isDestroyed()) { if (talk.isVisible()) placeTalk(true) } }
})
/** Speech recognition and the natural voice each have a process of their own. */
const startWorker = (file: 'voice-worker' | 'speak-worker' | 'listen-worker') => (): Worker => {
  const p = utilityProcess.fork(join(__dirname, `${file}.js`), [], { serviceName: 'Asistoo speech', stdio: 'ignore' })
  return { post: (m) => p.postMessage(m), on: (message, gone) => { p.on('message', message); p.on('exit', gone) }, kill: () => { p.kill() } }
}
const ollama: Host = fakeOllama ? { find: () => null, start: () => {}, free: () => 1e12 } : thisHost((path) => shell.openPath(path))
let fakeLogin = false
/** The guided setup is shown until it is finished or skipped, but never to someone who already has data here. */
const setupState = (): SetupState => {
  const s = mailStore.setting('setup'), c = store.counts(), saved = s ? (JSON.parse(s) as Pick<SetupState, 'done' | 'step'>) : null
  return { ...(saved ?? { done: !!(c.tasks || c.notes || c.people || mailStore.accounts().length || crm.listPipelines().length), step: 'start' }), hidden: JSON.parse(mailStore.setting('hidden', '[]')), atLogin: testing ? fakeLogin : app.isPackaged && process.platform !== 'linux' ? app.getLoginItemSettings().openAtLogin : null }
}
const setAtLogin = (on: boolean) => { z.boolean().parse(on); if (testing) fakeLogin = on; else if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on }) }
const setMailPrefs = (p: { days?: number; tasks?: boolean }) => { if (p.days !== undefined) { mailStore.setDays(p.days); mail.syncAll() } if (p.tasks !== undefined) mailStore.setSetting('mail_tasks', z.boolean().parse(p.tasks) ? 'on' : 'off') }
const setPower = (p: string) => { mailStore.setSetting('power', z.enum(POWERS.map((x) => x[0]) as [string, ...string[]]).parse(p)); if (!limits().stayReady) { voice.rest(); speaker.rest() } }
const setHidden = (pages: Page[]) => mailStore.setSetting('hidden', JSON.stringify([...new Set(z.array(z.enum(PAGES)).parse(pages))]))
/** What can be started by voice. A download reports its own problems later. */
async function start(what: Job): Promise<void> {
  const later = (p: Promise<unknown>) => void p.catch((e: Error) => tell('error', e.message))
  switch (what) {
    case 'ear': return later(ear.download())
    case 'natural': return later(speaker.download())
    case 'speech': return later(voice.download(voice.prefs().model))
    case 'ai': { const m = (await models.state()).models.find((x) => x.recommended); if (!m) throw new Error('No model fits this computer'); if (m.ready) throw new Error(`${m.name} is already here`); return later(models.download(m.name)) }
    case 'ollama': return void await models.start()
    case 'mail': if (!mailStore.accounts().length) throw new Error('No email account is connected yet'); return mail.syncAll()
    case 'calendar': return calendar.syncAll()
    case 'news': return later(news.sync(true))
    case 'channel': if (!content.setup().channel) throw new Error('No channel is set yet'); return later(content.sync(true))
    case 'notification': return testNotification()
  }
}
const testNotification = () => { if (testing) (globalThis as any).did.push('notification'); else notify('Reminders are working', 'Asistoo will tell you about tasks, meetings and posts here.', () => {}) }
const searchAll = (q: string) => { const hits = store.search(q); return [...hits.slice(0, 6), ...calStore.search(q), ...content.search(q), ...learning.search(q), ...news.search(q), ...hits.slice(6)] }
const todayPage = () => {
  const c = crm.attention(), m = mailStore.attention(), date = toDay(new Date()), home = learning.home(), stories = news.brief()
  const data = store.todayData({ items: [...c.items, ...m.items], noNext: c.noNext, otherEmails: m.others, agenda: calStore.list(date, date) })
  return { ...data, ...day.state(), focus: day.focus(), posts: content.due(), ready: rules.ready(), news: stories, learning: { due: home.due, studying: home.studying, topics: home.topics.length }, isEmpty: data.isEmpty && !stories.length && !home.topics.length && !content.list().length }
}
const connectData = () => {
  store = new Store(vault.db)
  crm = new Crm(vault.db, store)
  mailStore = new MailStore(vault.db)
  usePower(() => mailStore.setting('power', 'auto'), () => app.isReady() && powerMonitor.isOnBatteryPower())
  cloud = new Cloud(vault.db, { get: (k) => mailStore.setting(k), set: (k, v) => mailStore.setSetting(k, v) }, box, changed, standIn(process.env.ASISTOO_CLOUD_URL) ?? undefined)
  ai = new Ai(() => mailStore.setting('ai_model', 'auto'), fakeOllama, () => (voice?.prefs().ready ? limits().keepAi : '2m'), cloud)
  models = new LocalModels(ai, ollama, (m) => mailStore.setSetting('ai_model', m), changed, fakeOllama)
  mail = new Mail(mailStore, box, ai, { changed, arrived, found: (id, f, text) => { keep({ db: vault.db, store, mailStore }, id, f, text) } }, () => habits.manner(), () => !ai.working && !heard, testing)
  calStore = new CalendarStore(vault.db)
  calendar = new CalendarService(calStore, box, mail, { changed, open: (url) => shell.openExternal(url) }, fakeGoogle ? { auth: `${fakeGoogle}/auth`, token: `${fakeGoogle}/token`, revoke: `${fakeGoogle}/revoke`, api: fakeGoogle } : GOOGLE)
  news = new News(vault.db, new Web(fakeNews), ai, changed, undefined, fakeNews ? `${fakeNews}/hn` : undefined)
  content = new Content(vault.db, new Web(fakeNews), ai, changed, undefined, fakeNews ? `${fakeNews}/channel.xml` : null)
  learning = new Learning(vault.db)
  money = new Money(vault.db, { get: (k) => mailStore.setting(k), set: (k, v) => mailStore.setSetting(k, v) })
  day = new Day(vault.db, store, calStore, learning)
  habits = new Habits(vault.db, { store, crm, mailStore, calStore })
  habits.observe()
  agent = new Agent(vault.db, { store, crm, mailStore, calStore, content, today: todayPage, habits })
  timers?.stop()
  timers = new Timers({ get: (k) => mailStore.setting(k), set: (k, v) => mailStore.setSetting(k, v) }, rang, () => { changed(); countdown() })
  research?.cancel()
  research = new Research(new Web(fakeNews), ai, { get: (k) => mailStore.setting(k), set: (k, v) => mailStore.setSetting(k, v) }, fakeNews ? { pages: `${fakeNews}/search`, wiki: `${fakeNews}/wiki` } : SEARCH)
  files = new Files(vault.db, async (l) => { if (helper) return (await helper.send('bin', { paths: l })).moved; const out: { from: string; to: string }[] = []; for (const p of l) { await shell.trashItem(p); out.push({ from: p, to: 'bin' }) } return out })
  projects = new Projects(vault.db)
  spaces = new Spaces(vault.db, store)
  study = new Study(vault.db, store)
  recorder?.close()
  recorder = new Recorder(vault.db, {
    write: async (pcm) => (await voice.write(pcm)).text, minutes: (t) => ai.minutes(t),
    event: () => { const now = Date.now(), d = toDay(new Date()), e = calStore.list(d, d).find((x) => !x.allDay && x.myStatus !== 'declined' && new Date(x.start).getTime() - 600_000 < now && new Date(x.end).getTime() > now); return e ? { id: e.id, title: e.title } : null },
    save: ({ title, body, eventId }) => {
      const m = eventId ? calStore.detail(eventId) : null
      if (m) { calStore.saveNotes(eventId!, [m.notes, body].filter(Boolean).join('\n\n')); return null }
      return store.createNote({ title, body, tags: ['meeting'] }).id
    },
    listen: hearMeeting, done: (f) => void assistant.meetingDone(f).then((t) => notify(`Notes: ${f.title}`, t, () => goTo(f.eventId ? { ref: { kind: 'event', id: f.eventId, title: f.title } } : f.noteId ? { ref: { kind: 'note', id: f.noteId, title: f.title } } : { page: 'assistant' }))),
    changed: () => { changed(); minding(); countdown() }
  })
  const keepSetting = { get: (k: string) => mailStore.setting(k), set: (k: string, v: string) => mailStore.setSetting(k, v), changed }
  phone?.stop()
  phone = new Phone(vault.db, { store, calStore, ...keepSetting, ...(testing && { address: () => '127.0.0.1', port: 0 }) })
  phoneTasks = new PhoneTasks(vault.db, { store, ...keepSetting }, helper && !testing ? appleReminders(helper) : null)
  schedule = new Schedule(vault.db, calStore)
  assistant = new Assistant(vault.db, { cloud, news, projects, spaces, schedule, study, recorder, phoneTasks, write: (pcm, language) => voice.write(pcm, language), canWrite: () => voice.able, files, hands: hands ?? undefined, habits, research, day, ready: (title, text, ref) => notify(title, text, () => { if (ref.id) goTo({ ref }) }), money, timers, online: new Online(`Asistoo/${app.getVersion()}`, fakeNews ? { weather: fakeNews, money: fakeNews } : SERVICES), agent, store, crm, mailStore, mail, calStore, calendar, learning, content, ai, computer, search: searchAll, today: todayPage, settings: () => settings }, changed, undefined, undefined, (soFar) => { if (talk && !talk.isDestroyed()) talk.webContents.send('answer', soFar) })
  rules = new Automations(vault.db, {
    store, crm, mailStore, mail, calStore, content, assistant, aiReady: async () => !!(await ai.status()).model,
    notify: (title, body, ref) => notify(title, body, () => { if (ref) tell('go', { ref }) })
  }, changed)
  settings = new Settings(vault.db, {
    store, crm, mailStore, calStore, calendar, news, content, learning, money, day, agent, habits, rules,
    routines: () => assistant.routines(), saveRoutine: (r) => assistant.saveRoutine(r), removeRoutine: (id) => assistant.removeRoutine(id), places: () => assistant.places(), savePlace: (x) => assistant.savePlace(x), removePlace: (id) => assistant.removePlace(id),
    host: {
      voice: () => voice.prefs(), setVoice, knowsMe: () => ear.knowsMe(), earReady: () => ear.ready(), speech: () => voice.list().map((m) => [m.id, m.name]),
      atLogin: () => setupState().atLogin, setAtLogin, setMailPrefs, power: () => mailStore.setting('power', 'auto'), setPower, hidden: () => setupState().hidden, setHidden,
      phone: { page: () => phone.state().on, setPage: (on) => phone.setOn(on), tasks: () => phoneTasks.on, setTasks: (on) => phoneTasks.setOn(on) },
      cloud: { state: () => cloud.state(), set: (x) => cloud.set(x) }, models: async () => (await ai.status()).models, start, refresh: () => { bindTalk(); changed() }
    }
  })
  voice = new Voice(join(app.getPath('userData'), 'speech'), { get: (k) => mailStore.setting(k), set: (k, v) => mailStore.setSetting(k, v) }, startWorker('voice-worker'), changed)
  speaker = new Speaker(join(app.getPath('userData'), 'speech', 'kokoro'), () => voice.prefs(), startWorker('speak-worker'), changed)
  ear = new Ear(join(app.getPath('userData'), 'speech', 'listen'), join(app.getPath('userData'), 'speech', 'kokoro'), () => voice.prefs(), { get: (k) => mailStore.setting(k), set: (k, v) => mailStore.setSetting(k, v) }, startWorker('listen-worker'), changed)
}
let habits: Habits, files: Files, projects: Projects, schedule: Schedule, spaces: Spaces, study: Study, recorder: Recorder, phone: Phone, phoneTasks: PhoneTasks
/** The talk window has the microphone, so it also listens to a meeting. The sound of a call comes from the computer itself, where the system allows that. */
function hearMeeting(on: boolean) {
  if (!on) { if (talk && !talk.isDestroyed()) talk.webContents.send('record', false); return }
  prepareTalk()
  // Asking for the sound of the computer needs a click. The user asked for it by voice or in the other window.
  const go = () => { talk!.webContents.send('record', true); void talk!.webContents.executeJavaScript('window.dispatchEvent(new Event("record-meeting"))', true).catch(() => {}) }
  if (talk!.webContents.isLoading()) talk!.webContents.once('did-finish-load', () => setTimeout(go, 300)); else go()
}
/** Reads the briefing by itself, at the time the user chose. It waits until somebody is there, and until a film or a call is over. */
async function readBriefing() {
  if (!day.briefingDue() || away || recorder.on || heard || talk?.isVisible() || powerMonitor.getSystemIdleTime() > 240 || !setupState().done) return
  if (!testing && (await computer.showingVideo())) return
  day.briefingTold(); prepareTalk()
  const go = () => { if (!talk!.isVisible()) placeTalk(true); talk!.webContents.send('say', 'brief me') }
  if (talk!.webContents.isLoading()) talk!.webContents.once('did-finish-load', () => setTimeout(go, 300)); else go()
}
/** Work that comes back by itself. On battery, or when nobody has used the computer for ten minutes, only every fourth time. */
const calmly = (work: () => void, every: number) => { let n = 0; setInterval(() => { if (n++ % 4 === 0 || (!powerMonitor.isOnBatteryPower() && powerMonitor.getSystemIdleTime() < 600)) work() }, every) }
/** Questions that the course does not have yet. */
const newOnes = (id: string, l: { front: string; back: string }[]) => { const have = new Set(learning.get(id)?.recall.map((x) => x.front.toLowerCase())); return l.filter((x) => !have.has(x.front.toLowerCase())) }
const attachKind = z.enum(['task', 'event', 'note', 'card', 'person', 'topic', 'work', 'space'])
let timers: Timers | undefined, heard = false, ticking: ReturnType<typeof setInterval> | undefined
/** A timer is over: it rings in the talk window and is shown as a notification, for when the sound is off. */
function rang(t: Timer, late: boolean) {
  const text = `${t.kind === 'alarm' ? `It is ${timeLabel(toTime(new Date(t.at)))}. Your alarm` : t.name ? `Your ${t.name} timer` : `Your ${sayLength(t.seconds)} timer`} ${late ? 'was over while the computer slept' : t.kind === 'alarm' ? 'is ringing' : 'is over'}.`
  notify(t.name ? `Timer: ${t.name}` : t.kind === 'alarm' ? 'Alarm' : 'Timer', text, () => {})
  if (late) return
  prepareTalk()
  const go = () => { if (!talk!.isVisible()) placeTalk(); talk!.webContents.send('ring', text) }
  if (talk!.webContents.isLoading()) talk!.webContents.once('did-finish-load', go); else go()
}
/** The next timer is counted down in the menu bar. */
function countdown() {
  if (!tray && timers?.list().length) minding()
  const l = timers?.list().filter((t) => t.paused === undefined) ?? [], next = l.find((t) => t.kind === 'timer') ?? l.find((t) => t.kind === 'stopwatch')
  if (next && tray && !ticking) ticking = setInterval(countdown, 1000)
  if ((!next || !tray) && ticking) { clearInterval(ticking); ticking = undefined }
  if (!tray || process.platform !== 'darwin') return
  const s = next ? timers!.left(next) : 0, two = (n: number) => String(n).padStart(2, '0')
  tray.setTitle(heard ? ' Stop' : recorder.on ? ' Rec' : next ? ` ${s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}` : Math.floor(s / 60)}:${two(s % 60)}` : '', { fontType: 'monospacedDigit' })
}
const silence = () => { if (talk && !talk.isDestroyed()) talk.webContents.send('ring', '') }
/** Files chosen for sending. The window only ever sees an id, never a path it could change. */
const picked = new Map<string, { name: string; path: string }>()
/** Tells the user about mail from people they work with. Everything else waits quietly in the inbox. */
function arrived(ids: string[]) {
  const people = ids.map((id) => mailStore.thread(id)).filter((t) => t && (t.person || t.isForm))
  if (!people.length) return
  const first = people[0]!
  notify(people.length > 1 ? `${people.length} new emails from your contacts` : `${first.isForm ? 'New enquiry from' : 'Email from'} ${first.name}`, people.length > 1 ? people.map((t) => t!.name).join(', ') : first.subject, () => tell('open-email', first.id))
}
/** The spreadsheet being imported, kept here so its contents are only read once. */
const aDay = z.string().regex(/^\d{4}-\d\d-\d\d$/, 'Choose a date')
const moneySpan = (q: unknown): Span => {
  const r = z.union([z.object({ unit: z.enum(['week', 'month', 'year']), at: aDay }), z.object({ from: aDay, to: aDay })]).parse(q)
  return 'unit' in r ? span(r.unit, r.at, toDay(new Date())) : { from: r.from <= r.to ? r.from : r.to, to: r.from <= r.to ? r.to : r.from, unit: 'other', label: 'in the chosen days' }
}
let csvRows: string[][] = []
let win: BrowserWindow | null = null
/** The small window for talking, which can open above any other app. */
let talk: BrowserWindow | null = null
const reminders = new Set<Notification>()
let tray: Tray | null = null
/** The computer is asleep or locked, so nothing may be heard. */
let away = false, tried = 0

const tell = (channel: string, ...args: unknown[]) => { if (win && !win.isDestroyed()) win.webContents.send(channel, ...args) }
/** The screens load their data again after a change. Many changes in a row count as one, and a window that nobody sees waits until it is seen. */
let told = 0, telling: ReturnType<typeof setTimeout> | undefined, stale = false
const seen = () => unseen || (!!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized())
const sayChanged = () => {
  telling = undefined; told = Date.now()
  if (seen()) tell('changed'); else stale = true
  if (talk && !talk.isDestroyed()) talk.webContents.send('changed')
  minding(); checkRules()
}
const changed = () => { if (telling) return; const wait = told + 200 - Date.now(); if (wait <= 0) sayChanged(); else telling = setTimeout(sayChanged, wait) }
const seenAgain = () => { if (stale) { stale = false; tell('changed') } }
/** Rules are checked shortly after something changes, and on every tick for those that depend on time. */
let checking: ReturnType<typeof setTimeout> | undefined
const checkRules = () => { checking ??= setTimeout(() => { checking = undefined; if (rules) void rules.work() }, 1000) }
const goTo = (go: Go | null) => {
  if (!go) return
  showWindow()
  if (win!.webContents.isLoading()) win!.webContents.once('did-finish-load', () => setTimeout(() => tell('go', go), 300))
  else tell('go', go)
}
const password = z.string().min(8, 'Use a password of at least 8 characters').max(500)
const BACKUP_TYPES = [{ name: 'Asistoo backup', extensions: ['asistoo-backup'] }]

const save = async (defaultPath: string, filters: Electron.FileFilter[]) => {
  const r = await dialog.showSaveDialog(win!, { defaultPath: join(app.getPath('documents'), defaultPath), filters })
  return r.canceled ? null : r.filePath
}

const api: Api = {
  today: async () => todayPage(),
  listTasks: async (f) => store.listTasks(f),
  getTask: async (id) => store.getTask(id),
  tasksForNote: async (id) => store.tasksForNote(id),
  createTask: async (t) => store.createTask(t),
  updateTask: async (id, p) => store.updateTask(id, p),
  setTaskDone: async (id, d) => store.setTaskDone(id, d),
  deleteTask: async (id) => store.deleteTask(id),
  restoreTask: async (id) => store.restoreTask(id),
  listNotes: async () => store.listNotes(),
  getNote: async (id) => store.getNote(id),
  createNote: async (n) => store.createNote(n),
  updateNote: async (id, p) => store.updateNote(id, p),
  deleteNote: async (id) => store.deleteNote(id),
  restoreNote: async (id) => store.restoreNote(id),
  listAreas: async () => store.listAreas(),
  saveArea: async (a) => store.saveArea(a),
  deleteArea: async (id) => store.deleteArea(id),
  search: async (q) => searchAll(q),
  assistant: async () => assistant.home(),
  askAssistant: async (t, at) => { used = Date.now(); assistant.called = voice.prefs().wakeName; const r = await assistant.ask(t, at); goTo(r.go); setTimeout(() => void assistant.warm().catch(() => {}), 300); return { ...r.message, lead: assistant.lead(r.message), full: r.full, more: r.more, quiet: assistant.onlyHands(r.message), mode: hands?.mode ?? '' } },
  hands: async (t) => {
    const said = z.string().trim().min(1).max(4000).parse(t)
    if (!hands) return { handled: false, note: '', mode: '' }
    const r = await hands.heard(said)
    // Somebody else in the room could be speaking. Without a known voice only clear requests count.
    return !r.handled && !ear.knowsMe() && !assistant.isRequest(said) ? { handled: true, note: 'Teach me your voice in Assistant, Voice, so that I can follow everything you say here.', mode: r.mode } : r
  },
  endHands: async () => { hands?.setMode('') },
  handsAllowed: async (ask) => (hands ? hands.allowed(ask === true) : null),
  attachments: async (kind, id) => files.attached(attachKind.parse(kind), z.string().max(80).parse(id)).map(({ id, name, missing }) => ({ id, name, missing })),
  attachFiles: async (kind, id) => { const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'] }); return r.canceled ? 0 : files.attach(attachKind.parse(kind), z.string().max(80).parse(id), r.filePaths).length },
  openAttachment: async (id) => assistant.openFile(files.path(id)),
  showAttachment: async (id) => { await computer.reveal?.(files.path(id)) },
  removeAttachment: async (id) => files.detach([z.string().max(64).parse(id)]),
  stopAssistant: async () => assistant.stop(),
  answerAct: async (id, i, what) => goTo(await assistant.act(id, i, z.enum(['confirm', 'decline', 'undo']).parse(what))),
  clearAssistant: async () => assistant.clear(),
  agent: async () => agent.home(),
  planDay: async () => (await assistant.planDay()).message,
  takeSuggestion: async (key) => { const r = await assistant.offer(key); goTo(r.go); return r.message },
  hushSuggestion: async (key, days) => { agent.hush(key, days); habits.record(key, 'dismissed') },
  usedSuggestion: async (key) => habits.record(z.string().max(200).parse(key), 'used'),
  habits: async () => { habits.observe(); return { seen: habits.seen(), checks: assistant.review.checks(), week: assistant.review.report(), on: habits.on() } },
  setHabit: async (key, on) => habits.setSeen(key, on),
  setHabitsOn: async (on) => habits.setOn(z.boolean().parse(on)),
  answerCheck: async (key, yes) => assistant.review.answer(key, yes),
  learned: async () => assistant.learner.learned(),
  saveSkill: async (s) => void assistant.learner.saveSkill(s),
  deleteSkill: async (id) => assistant.learner.deleteSkill(id),
  setLesson: async (id, on) => assistant.learner.setLesson(id, on),
  deleteLesson: async (id) => assistant.learner.deleteLesson(id),
  readDocument: async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Document or photo', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'heic', 'tiff', 'webp', 'doc', 'docx', 'rtf', 'odt', 'txt', 'md'] }] })
    return r.canceled || !r.filePaths[0] ? null : (await assistant.document(r.filePaths[0])).message
  },
  saveMemory: async (m) => { if (m.id) agent.editMemory(m.id, m.text); else agent.remember(m.text) },
  deleteMemory: async (id) => agent.forget(id),
  saveGoal: async (g) => agent.saveGoal(g),
  finishGoal: async (id, done) => agent.finishGoal(id, done),
  deleteGoal: async (id) => agent.removeGoal(id),
  removeBlock: async (id) => agent.removeBlock(id),
  setPlanNotices: async (on) => agent.setTells(on),
  saveRoutine: async (r) => assistant.saveRoutine(r),
  deleteRoutine: async (id) => assistant.removeRoutine(id),
  savePlace: async (p) => assistant.savePlace(p),
  addPlaceFiles: async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'openDirectory', 'multiSelections'] })
    if (!r.canceled) assistant.addFiles(r.filePaths)
    return r.canceled ? 0 : r.filePaths.length
  },
  deletePlace: async (id) => assistant.removePlace(id),
  setup: async () => setupState(),
  saveSetup: async (step, done) => mailStore.setSetting('setup', JSON.stringify({ step: z.enum(STEP_NAMES).parse(step), done: z.boolean().parse(done) })),
  setAtLogin: async (on) => setAtLogin(on),
  setPower: async (p) => setPower(p),
  setHidden: async (pages) => setHidden(pages),
  allowMic: async () => {
    if (micState() === 'ok') return
    if (process.platform === 'darwin' && micState() === 'ask') await systemPreferences.askForMediaAccess('microphone')
    else await shell.openExternal(process.platform === 'darwin' ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone' : 'ms-settings:privacy-microphone')
  },
  testNotification: async () => testNotification(),
  openNotificationSettings: async () => { if (process.platform !== 'linux') await shell.openExternal(process.platform === 'darwin' ? 'x-apple.systempreferences:com.apple.Notifications-Settings.extension' : 'ms-settings:notifications') },
  localAi: async () => models.state(),
  startOllama: async () => models.start(),
  downloadModel: async (name) => { void models.download(name).catch((e: Error) => tell('error', e.message)) },
  cancelModel: async () => models.cancel(),
  automations: async () => rules.home(),
  saveRule: async (r, existing) => rules.save(r, existing),
  setRuleOn: async (id, on) => rules.setOn(id, on),
  deleteRule: async (id) => rules.remove(id),
  previewRule: async (r) => rules.preview(r),
  undoActivity: async (id) => rules.undo(id),
  voiceSetup: async () => ({ ...voice.setup(), natural: speaker.state(), ear: ear.state(), knowsMe: ear.knowsMe(), listening: earState(), shortcutOk, mic: micState() }),
  setVoice: async (p) => setVoice(p),
  companion: async () => ({ ...assistant.character(), breakAfter: Number(mailStore.setting('break_after', '120')) || 0, hints: habits.level()[0], online: !!mailStore.setting('online', ''), web: research.allowed(), watches: research.watches().map(({ id, title, url }) => ({ id, title, url })) }),
  saveCompanion: async (raw) => {
    const p = z.object({ style: z.enum(STYLES.map((s) => s[0]) as [string, ...string[]]), humour: z.enum(HUMOUR.map((s) => s[0]) as [string, ...string[]]), name: z.string().trim().max(30).regex(/^[\p{L}\p{M} .'-]*$/u, 'Use letters only'), breakAfter: z.number().int().min(0).max(240), hints: z.enum(LIVELY.map((l) => l[0]) as [string, ...string[]]), online: z.boolean(), web: z.boolean() }).partial().parse(raw)
    for (const [k, key] of [['style', 'style'], ['humour', 'humour'], ['name', 'call_me']] as const) if (p[k] !== undefined) mailStore.setSetting(key, p[k]!)
    if (p.breakAfter !== undefined) mailStore.setSetting('break_after', String(p.breakAfter))
    if (p.hints !== undefined) mailStore.setSetting('hints', p.hints)
    if (p.online !== undefined) mailStore.setSetting('online', p.online ? 'yes' : '')
    if (p.web !== undefined) research.allow(p.web)
    changed()
  },
  unwatchPage: async (id) => { research.unwatch(z.string().parse(id)); changed() },
  downloadVoice: async (id) => { void voice.download(id).catch((e: Error) => tell('error', e.message)) },
  cancelVoice: async () => voice.cancel(),
  deleteVoice: async (id) => voice.remove(id),
  readyToListen: async () => {
    voice.fresh(); wakeUp()
    return micState() === 'ok' || (process.platform === 'darwin' && micState() === 'ask' && systemPreferences.askForMediaAccess('microphone'))
  },
  hearStart: async (pcm) => voice.hearStart(pcm),
  hearSoFar: async (pcm, woken) => { const t = await voice.soFar(pcm, hints(woken), woken ? callHint(voice.prefs().wakeName) : ''); return woken === 'name' ? (t ? ear.called(t) : '') : woken === true ? ear.clean(t) : t },
  hear: async (pcm, woken) => {
    if (woken === 'name') {
      // The name alone is too short to know a voice by. The request after it is checked.
      // Only the name was heard, without "Hey". Nothing is shown until the words and the voice confirm that it was meant.
      const t = ear.called(await voice.hear(pcm, hints(woken), (t) => { const x = ear.called(t); return x === '' || (!!x && assistant.simple(x)) }, callHint(voice.prefs().wakeName)))
      if (t === null || earState() !== 'on' || (t && !(await ear.isMe(pcm, true)))) return null
      prepareTalk(); if (!talk!.isVisible()) placeTalk(true)
      return t
    }
    const own = (t: string) => (woken === true ? ear.clean(t) : t)
    return own(await voice.hear(pcm, hints(woken), (t) => (woken === true && !!t && !own(t)) || assistant.simple(own(t)), woken === true ? callHint(voice.prefs().wakeName) : ''))
  },
  earPiece: async (id, pcm, wake) => { if (id === 'try') tried = Date.now(); return ear.piece(id, pcm, wake) },
  earDone: async (id) => ear.forgetSound(id),
  woke: async (pcm, bare) => {
    // Saying the name in the voice setup is only practice.
    if (Date.now() - tried < 4000 || earState() !== 'on' || (bare !== true && !(await ear.isMe(pcm, 'name')))) return { ok: false, chime: false }
    const quiet = await quietNow()
    if (bare === true) return { ok: true, chime: voice.prefs().speak && !quiet }
    if (Date.now() - used > 60_000) wakeUp()
    prepareTalk(); if (!talk!.isVisible()) placeTalk(true)
    return { ok: true, chime: voice.prefs().speak && !quiet }
  },
  isMe: async (pcm, sure, short) => ear.isMe(pcm, short === true, sure === true),
  speaking: async (on) => { heard = on === true; minding(); countdown() },
  quietNow: async () => quietNow(),
  downloadEar: async () => { void ear.download().catch((e: Error) => tell('error', e.message)) },
  cancelEar: async () => ear.cancel(),
  deleteEar: async () => ear.remove(),
  teachVoice: async (pcm, first) => ear.teach(pcm, first),
  saveVoice: async () => ear.saveMe(),
  forgetVoice: async () => ear.forgetMe(),
  saySentence: async (text) => speaker.say(typeof text === 'string' ? aloud(text) : text),
  downloadNatural: async () => { void speaker.download().catch((e: Error) => tell('error', e.message)) },
  cancelNatural: async () => speaker.cancel(),
  deleteNatural: async () => speaker.remove(),
  openTalk: async () => showTalk(),
  talkSize: async (w, h) => { if (!talk || talk.isDestroyed()) return; const width = z.number().min(200).max(520).parse(w), height = z.number().min(36).max(420).parse(h), [x, y] = talk.getSize(); if (Math.round(width) !== x || Math.round(height) !== y) atSpot(Math.round(width), Math.round(height)) },
  closeTalk: async () => { hands?.setMode(''); talk?.hide() },
  openRef: async (r) => goTo({ ref: z.strictObject({ kind: z.enum(['task', 'note', 'card', 'person', 'email', 'event', 'topic', 'news', 'content']), id: z.string().min(1).max(64), title: z.string() }).parse(r) }),
  calendarSetup: async () => calendar.setup(),
  chooseGoogleClient: async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Google client file', extensions: ['json'] }] })
    if (r.canceled || !r.filePaths[0]) return false
    if (statSync(r.filePaths[0]).size > 100_000) throw new Error('That is not the right file')
    calendar.useClient(readFileSync(r.filePaths[0], 'utf8'))
    return true
  },
  connectGoogle: async () => { await calendar.connect(); showWindow() },
  cancelGoogle: async () => calendar.cancelConnect(),
  disconnectGoogle: async (id) => calendar.disconnect(id),
  syncCalendar: async () => calendar.syncAll(),
  setCalendar: async (id, p) => calendar.setCalendar(id, p),
  listEvents: async (a, b) => calStore.list(a, b),
  getMeeting: async (id) => calStore.detail(id),
  eventsForPerson: async (id) => calStore.forPerson(id),
  saveEvent: async (e) => calendar.save(e),
  deleteEvent: async (id, s, n) => calendar.remove(id, s, n),
  restoreEvent: async (id, s) => calStore.restore(id, s),
  respondEvent: async (id, a) => calendar.respond(id, a),
  saveMeetingNotes: async (id, n) => calStore.saveNotes(id, n),
  suggestSteps: async (n) => ai.steps(z.string().min(1).max(200_000).parse(n).slice(-14_000)),
  freeTimes: async (o) => calStore.free(o),
  conflicts: async (a, b, x) => calStore.conflicts(a, b, x),
  getHours: async () => calStore.hours(),
  setHours: async (h) => calStore.setHours(h),
  listPipelines: async () => crm.listPipelines(),
  createPipeline: async (t) => { const id = crm.createPipeline(t); mailStore.addPipelineLabel(id); return id },
  updatePipeline: async (id, p) => crm.updatePipeline(id, p),
  deletePipeline: async (id) => crm.deletePipeline(id),
  restorePipeline: async (id) => crm.restorePipeline(id),
  saveStage: async (s) => crm.saveStage(s),
  deleteStage: async (id, to) => crm.deleteStage(id, to),
  saveField: async (f) => crm.saveField(f),
  deleteField: async (id) => crm.deleteField(id),
  reorder: async (what, ids) => crm.reorder(what, ids),
  listCards: async (id) => crm.listCards(id),
  getCard: async (id) => crm.getCard(id),
  createCard: async (c) => crm.createCard(c),
  moveCard: async (id, s) => crm.moveCard(id, s),
  undoMove: async (id) => crm.undoMove(id),
  setValue: async (c, f, v) => crm.setValue(c, f, v),
  deleteCard: async (id) => crm.deleteCard(id),
  restoreCard: async (id) => crm.restoreCard(id),
  papers: async (id) => crm.papers(id),
  askPapers: async (id) => { const c = crm.getCard(id), l = c?.checks.filter((k) => !k.done).map((k) => k.name) ?? []; if (!c || !l.length) throw new Error('Nothing is missing'); await computer.openUrl(`${crm.contactUrl(c.person.id, 'whatsapp')}?text=${encodeURIComponent(askFor(c.person.name, l))}`) },
  getSchedule: async () => ({ slots: schedule.list(), off: schedule.daysOff() }), saveSlot: async (id, s) => (id ? schedule.change(id, s) : schedule.add(s)), deleteSlot: async (id) => schedule.remove(id), restoreSlot: async (id) => schedule.restore(id), scheduleOff: async (a, b) => void schedule.off(a, b), scheduleOn: async (d) => schedule.open(d),
  spaces: async () => spaces.list(), getSpace: async (id) => spaces.get(id), openedSpace: async (id) => spaces.opened(id), buildSpace: async (wish) => assistant.buildPage(z.string().trim().min(3, 'Say what you want on the page').max(3000).parse(wish)), saveSpace: async (s) => spaces.save(s), deleteSpace: async (id) => spaces.remove(id), restoreSpace: async (id) => spaces.restore(id),
  saveSpacePart: async (p) => spaces.savePart(p), moveSpacePart: async (id, up) => spaces.movePart(id, up), deleteSpacePart: async (id) => spaces.removePart(id), restoreSpacePart: async (id) => spaces.restorePart(id), saveSpaceGroup: async (g) => spaces.saveGroup(g),
  saveSpaceItem: async (x) => spaces.saveItem(x), deleteSpaceItem: async (id) => spaces.removeItem(id), restoreSpaceItem: async (id) => spaces.restoreItem(id), tickSpaceItem: async (id, day, on) => spaces.tick(id, day, on),
  projects: async () => projects.list(), getProject: async (id) => projects.get(id), saveProject: async (p) => projects.save(p), deleteProject: async (id) => projects.remove(id), restoreProject: async (id) => projects.restore(id),
  savePart: async (p) => projects.savePart(p), deletePart: async (id) => projects.removePart(id), addProjectLog: async (id, kind, t) => projects.addLog(id, kind, t), deleteProjectLog: async (id) => projects.removeLog(id),
  projectReport: async (id) => { const p = projects.get(id); if (!p) throw new Error('That project no longer exists'); return (await writeReport({ projects, store, ai }, p, new Date())).id },
  recording: async () => recorder.state(),
  startRecording: async (t) => { if (!voice.able) throw new Error('Download a speech model first, under Assistant, Voice'); recorder.start(t) },
  stopRecording: async () => { void recorder.stop().catch((e: Error) => tell('error', e.message)) },
  recordPiece: async (who, pcm, at) => recorder.piece(who, pcm, at),
  recordHears: async (mic) => recorder.heardOnly(mic === true),
  makeSubtitles: async (id) => { const path = content.filePath(id); if (!voice.able) throw new Error('Download a speech model first, under Assistant, Voice'); return basename(await saveSubtitles(path, await subtitles(path, (pcm, l) => voice.write(pcm, l), new AbortController().signal))) },
  phone: async () => ({ ...phone.state(), tasks: { able: phoneTasks.able, on: phoneTasks.on, problem: phoneTasks.problem } }),
  setPhonePage: async (on) => phone.setOn(on), pairPhone: async () => phone.pair(), stopPairing: async () => phone.noPair(), forgetPhone: async (id) => phone.forget(id), setPhoneTasks: async (on) => phoneTasks.setOn(on),
  getBriefing: async () => day.briefingAt(), setBriefing: async (t) => day.setBriefingAt(t),
  addCheck: async (c, n) => crm.addCheck(c, n),
  setCheck: async (id, d) => crm.setCheck(id, d),
  deleteCheck: async (id) => crm.deleteCheck(id),
  addLog: async (c, k, t) => crm.addLog(c, k, t),
  deleteLog: async (id) => crm.deleteLog(id),
  tasksForCard: async (id) => store.tasksForCard(id),
  listPeople: async () => crm.listPeople(),
  matchPeople: async (c) => crm.matchPeople(c),
  savePerson: async (id, p) => crm.savePerson(id, p),
  deletePerson: async (id) => crm.deletePerson(id),
  restorePerson: async (id) => crm.restorePerson(id),
  contact: async (id, how) => { await shell.openExternal(crm.contactUrl(id, z.enum(['whatsapp', 'email', 'call']).parse(how))) },
  setCountryCode: async (c) => crm.setCountryCode(c),
  csvOpen: async (): Promise<CsvFile | null> => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Spreadsheet (CSV)', extensions: ['csv', 'tsv', 'txt'] }] })
    const file = r.filePaths[0]
    if (r.canceled || !file) return null
    if (statSync(file).size > 20_000_000) throw new Error('That file is larger than 20 MB. Split it into smaller files.')
    const bytes = readFileSync(file)
    let text: string
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { text = new TextDecoder('windows-1252').decode(bytes) }
    const [headers, ...rows] = parseCsv(text)
    if (!headers || !rows.length) throw new Error('That file has no rows under its headings')
    csvRows = rows
    return { name: basename(file), headers, rows: rows.length, sample: rows.slice(0, 3) }
  },
  csvImport: async (plan) => {
    if (!csvRows.length) throw new Error('Choose the file again')
    const result = crm.importRows(csvRows, plan)
    csvRows = []
    return result
  },
  csvExport: async (id) => {
    const text = crm.exportRows(id), name = crm.listPipelines().find((p) => p.id === id)!.name.replace(/[\\/:*?"<>|]/g, '-')
    const file = await save(`${name} ${toDay(new Date())}.csv`, [{ name: 'CSV', extensions: ['csv'] }])
    if (file) writeFileSync(file, text, { mode: 0o600 })
    return file
  },
  mailAccounts: async () => mail.accounts(),
  mailPrefs: async () => ({ days: mailStore.days(), tasks: mailStore.makesTasks() }),
  setMailPrefs: async (p) => setMailPrefs(p),
  connectMail: async (a) => mail.connect(a),
  updateMailAccount: async (id, p) => mailStore.updateAccount(id, p),
  removeMailAccount: async (id) => mailStore.removeAccount(id),
  syncMail: async () => mail.syncAll(),
  mailCounts: async () => mailStore.counts(),
  listMail: async (f) => mailStore.list(f),
  getThread: async (id) => mailStore.thread(id),
  openThread: async (id) => mail.open(id),
  archiveThread: async (id) => mail.archive(id),
  unarchiveThread: async (id) => mail.unarchive(id),
  setHandled: async (id, d) => mailStore.setHandled(id, d),
  setMailLabel: async (id, l) => mailStore.setLabel(id, l),
  summarise: async (id) => mail.summarise(id),
  aiDraft: async (id, wish) => mail.draft(id, wish),
  saveDraft: async (d) => mailStore.saveDraft(d),
  newDraft: async () => mailStore.newDraft(),
  deleteDraft: async (id) => mailStore.deleteDraft(id),
  pickFiles: async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'] })
    return (r.canceled ? [] : r.filePaths).map((path) => { const id = randomUUID(), name = basename(path); picked.set(id, { name, path }); return { id, name, size: statSync(path).size } })
  },
  sendMail: async ({ files, ...m }) => {
    await mail.send(m, z.array(z.string()).max(20).parse(files).map((id) => { const f = picked.get(id); if (!f) throw new Error('Attach the files again'); return f }))
    for (const id of files) picked.delete(id)
  },
  saveFile: async (id, part) => mail.download(id, part, async (name) => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: join(app.getPath('downloads'), name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').replace(/^\.+/, '')) })
    return r.canceled ? null : r.filePath
  }),
  mailLabels: async () => mailStore.labels(),
  saveMailLabel: async (l) => mailStore.saveLabel(l),
  deleteMailLabel: async (id) => mailStore.deleteLabel(id),
  mailTemplates: async () => mailStore.templates(),
  saveMailTemplate: async (t) => mailStore.saveTemplate(t),
  deleteMailTemplate: async (id) => mailStore.deleteTemplate(id),
  aiStatus: async () => ai.status(),
  cloud: async () => cloud.state(),
  connectCloud: async (x) => cloud.connect(x),
  setCloud: async (x) => cloud.set(x),
  forgetCloud: async () => cloud.forget(),
  clearCloudSent: async () => cloud.clearSent(),
  setAiModel: async (s) => { mailStore.setSetting('ai_model', s); void mail.sort() },
  newsSetup: async () => news.setup(),
  addNewsStarters: async (u) => news.addStarters(u),
  addNewsSource: async (a) => news.addSource(a),
  setNewsSource: async (id, p) => news.setSource(id, p),
  removeNewsSource: async (id) => news.removeSource(id),
  setNewsPrefs: async (p) => news.setPrefs(p),
  syncNews: async () => { void news.sync(true) },
  listNews: async (f) => news.list(f),
  readNews: async (id) => news.read(id),
  saveNews: async (id, on) => news.save(id, on),
  hideNews: async (id, on) => news.hide(id, on),
  summariseNews: async (id) => news.summarise(id),
  money: async (q) => money.page(moneySpan(q)),
  saveMoney: async (e) => { if ('id' in e) { const { id, ...rest } = e; money.change(id, rest); return id } return money.add(e).id },
  deleteMoney: async (id) => money.remove([z.string().max(64).parse(id)]),
  restoreMoney: async (id) => money.restore([z.string().max(64).parse(id)]),
  setCurrency: async (c) => money.setCurrency(c),
  moneyExport: async (q) => {
    const s = moneySpan(q), file = await save(`Money ${s.from} to ${s.to}.csv`, [{ name: 'CSV', extensions: ['csv'] }])
    if (file) writeFileSync(file, money.csv(s), { mode: 0o600 })
    return file
  },
  learning: async () => learning.home(),
  getTopic: async (id) => learning.get(id),
  saveTopic: async (t) => learning.save(t),
  deleteTopic: async (id) => learning.remove(id),
  restoreTopic: async (id) => learning.restore(id),
  addResource: async (id, r) => learning.addResource(id, r),
  setResource: async (id, d) => learning.setResource(id, d),
  deleteResource: async (id) => learning.removeResource(id),
  saveRecall: async (c) => learning.saveCard(c),
  deleteRecall: async (id) => learning.removeCard(id),
  recallQueue: async (id) => learning.queue(id),
  gradeRecall: async (id, g) => learning.grade(id, g),
  suggestRecall: async (id) => {
    const t = learning.get(id), text = t?.notes.trim() ?? ''
    if (text.length < 40) throw new Error('Write a few notes first, then questions can be made from them')
    return newOnes(id, await ai.questions(text.slice(-10_000)))
  },
  works: async (id) => study.list(id), saveWork: async (w) => study.save(w), deleteWork: async (id) => study.remove(id), restoreWork: async (id) => study.restore(id),
  planWork: async (id) => { const w = study.get(id); if (!w) throw new Error('That assignment no longer exists'); return planned(ai, computer, w, files.attached('work', w.id), toDay(new Date())) },
  addWorkSteps: async (id, l) => study.addSteps(id, l),
  recallFrom: async (id, file) => newOnes(id, await ai.questions(await material(computer, files.path(file)))),
  notesFrom: async (id, file) => {
    const t = learning.get(id), path = files.path(file), name = basename(path)
    if (!t) throw new Error('That course no longer exists')
    return store.createNote({ title: `Study notes: ${name.replace(/\.\w{2,5}$/, '')}`, body: `${await ai.studyNotes(await material(computer, path))}\n\nMade by the local AI from ${name}. Compare it with the original.`, tags: [t.name.toLowerCase().slice(0, 40)] }).id
  },
  startStudy: async (id) => learning.start(id),
  cancelStudy: async () => learning.cancel(),
  logStudy: async (id, s) => learning.log(id, s),
  deleteStudy: async (id) => learning.removeSession(id),
  getDay: async () => day.get(),
  saveDay: async (d, p) => day.save(d, p),
  getDayTimes: async () => day.times(),
  setDayTimes: async (t) => day.setTimes(t),
  contentSetup: async () => content.setup(),
  saveContentStage: async (s) => content.saveStage(s),
  orderContentStages: async (ids) => content.orderStages(ids),
  deleteContentStage: async (id, to) => content.removeStage(id, to),
  setContentPrefs: async (p) => content.setPrefs(p),
  listContent: async () => content.list(),
  getContent: async (id) => content.detail(id),
  saveContent: async (c) => content.save(c),
  deleteContent: async (id) => content.remove(id),
  restoreContent: async (id) => content.restore(id),
  savePost: async (p) => content.savePost(p),
  deletePost: async (id) => content.removePost(id),
  publishPost: async (id, on, back) => content.publish(id, on, back),
  listPosts: async (a, b) => content.posts(a, b),
  postResults: async () => content.results(),
  contentFiles: async () => content.files(),
  addContentLink: async (id, l) => content.addLink(id, l),
  addContentFiles: async (id) => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'] })
    if (!r.canceled) content.addFiles(id, r.filePaths)
    return r.canceled ? 0 : r.filePaths.length
  },
  showContentFile: async (id) => shell.showItemInFolder(content.filePath(id)),
  deleteContentFile: async (id) => content.removeFile(id),
  listSnippets: async () => content.snippets(),
  saveSnippet: async (s) => content.saveSnippet(s),
  deleteSnippet: async (id) => content.removeSnippet(id),
  brainstorm: async (about) => content.brainstorm(about),
  writeContent: async (id, o) => content.write(id, o),
  setChannel: async (a) => content.setChannel(a),
  syncChannel: async () => { void content.sync(true) },
  listVideos: async () => content.videos(),
  addVideo: async (id) => content.addVideo(id),
  addSample: async () => { store.addSample(); crm.addSample(); calStore.addSample(); learning.addSample(); content.addSample() },
  removeSample: async () => { content.removeSample(); learning.removeSample(); calStore.removeSample(); crm.removeSample(); store.removeSample() },
  info: async () => ({ version: app.getVersion(), dataDir, lastAutoBackup: vault.lastDaily(), countryCode: crm.countryCode(), power: mailStore.setting('power', 'auto'), powerNow: power(), ...store.counts() }),
  backup: async (pw) => {
    password.parse(pw)
    const file = await save(`Asistoo ${toDay(new Date())}.asistoo-backup`, BACKUP_TYPES)
    if (file) vault.backup(file, pw)
    return file
  },
  restore: async (pw) => {
    z.string().min(1, 'Enter the backup password').max(500).parse(pw)
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: BACKUP_TYPES })
    if (r.canceled || !r.filePaths[0]) return false
    const ok = await dialog.showMessageBox(win!, {
      type: 'warning', buttons: ['Cancel', 'Replace my data'], defaultId: 0, cancelId: 0,
      message: 'Replace everything in Asistoo with this backup?',
      detail: 'Anything added since the backup will no longer appear.'
    })
    if (ok.response !== 1) return false
    mail.stop(); calendar.stop(); news.stop(); content.stop(); assistant.stop(); rules.stop(); models.cancel(); voice.stop(); speaker.stop(); ear.stop()
    try { vault.restore(r.filePaths[0], pw) } finally { connectData(); timers?.plan(); mail.syncAll(); calendar.syncAll(); void news.sync(); void content.sync() }
    return true
  },
  exportJson: async () => {
    const file = await save(`asistoo-export-${toDay(new Date())}.json`, [{ name: 'JSON', extensions: ['json'] }])
    if (file) writeFileSync(file, JSON.stringify({ ...store.exportAll(), ...crm.exportAll(), ...calStore.exportAll(), ...learning.exportAll(), ...money.exportAll(), projects: projects.exportAll(), ...spaces.exportAll(), ...study.exportAll(), ...content.exportAll(), ...day.exportAll(), ...news.exportAll(), ...assistant.exportAll(), ...agent.exportAll(), ...rules.exportAll() }, null, 2), { mode: 0o600 })
    return file
  },
  deleteAll: async () => { recorder.close(); phone.stop(); timers?.stop(); mail.stop(); calendar.stop(); news.stop(); content.stop(); assistant.stop(); rules.stop(); models.cancel(); voice.stop(); speaker.stop(); ear.stop(); vault.wipe(); connectData(); bindTalk() }
}
const READS = new Set<string>(['talkSize', 'papers', 'askPapers', 'projects', 'getProject', 'getSchedule', 'spaces', 'getSpace', 'openedSpace', 'recording', 'recordPiece', 'recordHears', 'phone', 'getBriefing', 'hands', 'handsAllowed', 'attachments', 'openAttachment', 'showAttachment', 'money', 'mailPrefs', 'moneyExport', 'habits', 'learned', 'companion', 'hearSoFar', 'today', 'listTasks', 'getTask', 'tasksForNote', 'listNotes', 'getNote', 'listAreas', 'search', 'info', 'backup', 'exportJson', 'listPipelines', 'listCards', 'getCard', 'tasksForCard', 'listPeople', 'matchPeople', 'contact', 'csvOpen', 'csvExport', 'mailAccounts', 'mailCounts', 'listMail', 'getThread', 'aiDraft', 'saveDraft', 'newDraft', 'pickFiles', 'saveFile', 'mailLabels', 'mailTemplates', 'aiStatus', 'cloud', 'syncMail', 'calendarSetup', 'listEvents', 'getMeeting', 'eventsForPerson', 'suggestSteps', 'freeTimes', 'conflicts', 'getHours', 'syncCalendar', 'cancelGoogle', 'newsSetup', 'addNewsStarters', 'syncNews', 'listNews', 'learning', 'works', 'planWork', 'recallFrom', 'getTopic', 'recallQueue', 'suggestRecall', 'getDay', 'getDayTimes', 'contentSetup', 'listContent', 'getContent', 'listPosts', 'postResults', 'contentFiles', 'showContentFile', 'listSnippets', 'brainstorm', 'writeContent', 'syncChannel', 'listVideos', 'assistant', 'agent', 'stopAssistant', 'automations', 'previewRule', 'setup', 'testNotification', 'openNotificationSettings', 'localAi', 'startOllama', 'downloadModel', 'cancelModel', 'voiceSetup', 'downloadVoice', 'cancelVoice', 'readyToListen', 'hear', 'hearStart', 'earPiece', 'earDone', 'woke', 'isMe', 'quietNow', 'teachVoice', 'downloadEar', 'cancelEar', 'saySentence', 'downloadNatural', 'cancelNatural', 'openTalk', 'closeTalk', 'openRef'])

function connect() {
  for (const name of API_METHODS) {
    ipcMain.handle(`api:${name}`, async (event, ...args) => {
      if (![win, talk].some((w) => w && !w.isDestroyed() && event.senderFrame === w.webContents.mainFrame)) return { error: 'Not allowed' }
      try {
        const value = await (api[name] as (...a: unknown[]) => Promise<unknown>)(...args)
        if (!READS.has(name)) changed()
        return { value }
      } catch (e) {
        if (!(e instanceof ZodError)) console.error(name, e)
        return { error: e instanceof ZodError ? e.issues[0]?.message ?? 'That value is not valid' : (e as Error).message }
      }
    })
  }
}

/** A file dropped on the window. Its path comes from the system by way of the preload script, never from the page. */
ipcMain.handle('dropped', async (event, path) => {
  if (!win || win.isDestroyed() || event.senderFrame !== win.webContents.mainFrame) return { error: 'Not allowed' }
  try { const r = await assistant.document(z.string().min(1).max(4000).parse(path)); changed(); return { value: r.message } } catch (e) { return { error: (e as Error).message } }
})
function createWindow(hidden = false) {
  win = new BrowserWindow({
    width: 1180, height: 780, minWidth: 760, minHeight: 520, show: false, title: 'Asistoo',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default', trafficLightPosition: { x: 18, y: 18 },
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, ...(unseen && { backgroundThrottling: false }) }
  })
  // Started together with the computer, it only listens. The window opens when it is wanted.
  if (!hidden) win.once('ready-to-show', () => show(win))
  for (const e of ['show', 'restore', 'focus'] as const) win.on(e as 'show', seenAgain)
  win.on('closed', () => { win = null; if (process.platform !== 'darwin') talk?.destroy() })
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) void shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  load(win)
}

const load = (w: BrowserWindow, hash = '') => {
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) void w.loadURL(process.env.ELECTRON_RENDERER_URL + (hash && `#${hash}`))
  else void w.loadFile(join(__dirname, '../renderer/index.html'), hash ? { hash } : undefined)
}
/** The names the speech recognition should expect, its own first when it was called. */
const hints = (woken: unknown) => (heard: string) => `${woken ? `${callHint(voice.prefs().wakeName)} ` : ''}${assistant.hints(heard, voice.prefs().wakeName)}`
const micState = (): 'ok' | 'ask' | 'blocked' => {
  if (process.platform === 'linux' || testing) return 'ok'
  const s = systemPreferences.getMediaAccessStatus('microphone')
  return s === 'granted' ? 'ok' : s === 'not-determined' ? 'ask' : 'blocked'
}
/** Opens the small talk window above whatever the user is doing, without bringing the whole app forward. */
/** Loads everything that talking needs, so that the first answer is as quick as the next ones. */
let used = 0
function wakeUp() {
  used = Date.now()
  stayWarm()
}
function stayWarm() {
  voice.warm()
  if (voice.prefs().speak) speaker.warm()
  void assistant.warm().catch(() => {})
}
function prepareTalk() {
  if (talk) return
    talk = new BrowserWindow({
      width: 320, height: 46, show: false, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, alwaysOnTop: true, skipTaskbar: true, title: 'Talk to Asistoo',
      ...(process.platform === 'darwin' && { type: 'panel' }), webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' }
    })
    talk.on('closed', () => { talk = null })
    // Dragged somewhere else: it stays there until another corner is chosen.
    talk.on('moved', () => { const b = talk?.getBounds(); if (b && put && (Math.abs(b.x - put.x) > 3 || Math.abs(b.y - put.y) > 3) && b.width === put.width) { put = b; mailStore.setSetting('talk_spot', JSON.stringify({ x: b.x + b.width, y: b.y + b.height })) } })
    talk.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) void shell.openExternal(url); return { action: 'deny' } })
    talk.webContents.on('will-navigate', (e) => e.preventDefault())
    load(talk, 'talk')
}
function showTalk() {
  wakeUp(); prepareTalk()
  const go = () => { if (!talk!.isVisible()) placeTalk(); talk!.webContents.send('talk') }
  if (talk!.webContents.isLoading()) talk!.webContents.once('did-finish-load', go); else go()
}
/** Whether the app may wait for its name right now. */
function earState(): EarState {
  const p = voice.prefs()
  return !p.wake ? 'off' : !ear.ready() || !voice.setup().models.some((m) => m.ready) ? 'missing' : micState() !== 'ok' ? 'blocked' : away || (p.pausedUntil && Date.parse(p.pausedUntil) > Date.now()) ? 'paused' : p.pluggedOnly && powerMonitor.isOnBatteryPower() ? 'battery' : 'on'
}
/** Keeps the hidden talk window, which holds the microphone, and the icon in the menu bar in step with that. */
function minding() {
  if (!voice || !ear) return
  const s = earState(), name = voice.prefs().wakeName
  if (s === 'on') prepareTalk()
  if ((s === 'off' && !timers?.list().length && !heard && !recorder.on) || unseen) { tray?.destroy(); tray = null; return }
  if (!tray) { tray = new Tray(picture()); tray.on('click', () => { if (heard) silence() }) }
  // While it speaks, one click on the icon makes it stop. There is no menu in the way then.
  if (heard) { tray.setToolTip('Click to stop Asistoo'); tray.setContextMenu(null); return }
  if (recorder.on) { tray.setToolTip('Asistoo writes down this meeting'); tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Writing down this meeting', enabled: false }, { type: 'separator' }, { label: 'Stop recording', click: () => void recorder.stop().catch(() => {}) }])); return }
  const label = s === 'on' ? `Listening for "${name}"` : s === 'paused' ? 'Listening is paused' : s === 'battery' ? 'Listening starts when plugged in' : s === 'off' ? 'Asistoo' : 'Listening needs your attention'
  tray.setToolTip(`Asistoo: ${label}`)
  tray.setContextMenu(Menu.buildFromTemplate([{ label, enabled: false }, { type: 'separator' }, s === 'paused' ? { label: 'Listen again', click: () => setVoice({ pausedUntil: '' }) } : { label: 'Pause for an hour', click: () => setVoice({ pausedUntil: new Date(Date.now() + 3_600_000).toISOString() }) }, { label: 'Stop listening for the name', click: () => setVoice({ wake: false }) }, { type: 'separator' }, { label: 'Talk now', click: showTalk }, { label: 'Open Asistoo', click: showWindow }]))
}
function setVoice(p: Partial<VoicePrefs>) {
  if (p.wakeName !== undefined) ear.canBeCalled(p.wakeName.trim())
  if (p.corner) mailStore.setSetting('talk_spot', 'null')
  voice.setPrefs(p); bindTalk(); changed()
  if (p.corner && talk?.isVisible()) { const [w, h] = talk.getSize() as [number, number]; atSpot(w, h) }
}
/** A film or a call keeps the screen on. Then the answer is only shown. */
const quietNow = async () => voice.prefs().quietInVideo && (await computer.showingVideo())
/** Where the app itself has put the window, to know when the user has moved it. */
let put: Electron.Rectangle | null = null
/** Grows and shrinks from its corner, so that it never jumps. */
function atSpot(width: number, height: number, fresh = false) {
  if (!talk) return
  const corner = voice.prefs().corner, saved = JSON.parse(mailStore.setting('talk_spot', 'null')) as { x: number; y: number } | null, screens = screen.getAllDisplays()
  const own = saved && screens.some((d) => saved.x > d.workArea.x + 60 && saved.x <= d.workArea.x + d.workArea.width + 4 && saved.y > d.workArea.y + 36 && saved.y <= d.workArea.y + d.workArea.height + 4) ? saved : null
  const a = (own ? screen.getDisplayNearestPoint({ x: own.x - 20, y: own.y - 20 }) : fresh || !put ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) : screen.getDisplayMatching(put)).workArea, gap = 14
  const x = own ? own.x - width : corner === 'left' ? a.x + gap : corner === 'middle' ? a.x + (a.width - width) / 2 : a.x + a.width - width - gap, y = own ? own.y - height : corner === 'top' ? a.y + gap : a.y + a.height - height - gap
  put = { x: Math.round(Math.max(a.x, Math.min(x, a.x + a.width - width))), y: Math.round(Math.max(a.y, y)), width, height }
  talk.setBounds(put)
}
/** quietly: the app the user works in keeps the keyboard. */
function placeTalk(quietly = false) {
  if (!talk) return
  const [w, h] = talk.getSize() as [number, number]
  atSpot(w, h, true)
  if (quietly && !unseen) talk.showInactive(); else show(talk)
}
let shortcutOk = true
function bindTalk() {
  globalShortcut.unregisterAll()
  const keys = voice.prefs().shortcut
  try { shortcutOk = !keys || globalShortcut.register(keys, showTalk) } catch { shortcutOk = false }
}

function showWindow() {
  if (!win) createWindow()
  else { if (win.isMinimized()) win.restore(); show(win); if (!unseen) win.focus() }
}

function buildMenu() {
  const cmd = (label: string, accelerator: string, name: string): MenuItemConstructorOptions => ({ label, accelerator, click: () => { showWindow(); tell('command', name) } })
  const mac = process.platform === 'darwin'
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ label: 'Asistoo', submenu: [{ role: 'about' }, { type: 'separator' }, cmd('Settings…', 'CmdOrCtrl+,', 'settings'), { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { type: 'separator' }, { role: 'quit' }] } as MenuItemConstructorOptions] : []),
    { label: 'File', submenu: [cmd('New Task', 'CmdOrCtrl+N', 'new-task'), cmd('New Note', 'CmdOrCtrl+Shift+N', 'new-note'), cmd('New Event', 'CmdOrCtrl+E', 'new-event'), cmd('Search or Add…', 'CmdOrCtrl+K', 'palette'), { type: 'separator' }, mac ? { role: 'close' } : { role: 'quit' }] },
    { role: 'editMenu' },
    { label: 'Go', submenu: [cmd('Today', 'CmdOrCtrl+1', 'today'), cmd('Tasks', 'CmdOrCtrl+2', 'tasks'), cmd('Notes', 'CmdOrCtrl+3', 'notes'), cmd('People', 'CmdOrCtrl+4', 'people'), cmd('Email', 'CmdOrCtrl+5', 'mail'), cmd('Calendar', 'CmdOrCtrl+6', 'calendar'), cmd('News', 'CmdOrCtrl+7', 'news'), cmd('Learning', 'CmdOrCtrl+8', 'learning'), cmd('Content', 'CmdOrCtrl+9', 'content'), { type: 'separator' }, cmd('Assistant', 'CmdOrCtrl+J', 'assistant'), cmd('Automations', 'CmdOrCtrl+Shift+A', 'automations'), { label: 'Talk to Asistoo', click: showTalk }, cmd('Plan My Day', 'CmdOrCtrl+Shift+M', 'morning'), cmd('Evening Review', 'CmdOrCtrl+Shift+E', 'evening'), ...(mac ? [] : [cmd('Settings', 'CmdOrCtrl+,', 'settings')])] },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }] as MenuItemConstructorOptions[])] },
    { role: 'windowMenu' },
    { label: 'Help', submenu: [cmd('Setup Guide', 'CmdOrCtrl+Shift+G', 'setup-guide')] }
  ]))
}

function notify(title: string, body: string, open: () => void) {
  if (unseen) return
  const n = new Notification({ title, body })
  reminders.add(n) // keeps the click handler alive
  n.on('click', () => { showWindow(); open(); reminders.delete(n) })
  n.on('close', () => reminders.delete(n))
  n.show()
}

/** The morning brief and the evening review, at the times chosen in Settings. */
function tellDay() {
  const c = crm.attention(), m = mailStore.attention(), date = toDay(new Date())
  const data = store.todayData({ items: [...c.items, ...m.items], noNext: [], agenda: calStore.list(date, date) })
  if (data.isEmpty) return
  const which = day.takeNotice()
  if (!which) return
  const n = (count: number, one: string, many: string) => count && `${count} ${count === 1 ? one : many}`
  const late = data.attention.filter((a) => a.level === 'late').length, now = data.attention.filter((a) => a.level === 'now').length
  const left = data.agenda.filter((e) => e.myStatus !== 'declined').length
  const text = which === 'morning' ? [n(left, 'event', 'events'), n(late, 'late item', 'late items'), n(now, 'thing for today', 'things for today')] : [n(data.doneToday.length, 'task done', 'tasks done'), n(late + now, 'still open', 'still open')]
  notify(which === 'morning' ? 'Plan your day' : 'Review your day', text.filter(Boolean).join(', ') || 'It only takes a minute', () => tell('command', which))
}

let looked = 0
/** Says the one thing that is worth saying now. Not at night, in a meeting, during a film or a call, and only a few times a day. */
async function speakUp() {
  // Looking over everything every few minutes is enough.
  if (away || Date.now() - looked < 300_000 || powerMonitor.getSystemIdleTime() > 300) return
  looked = Date.now()
  if (habits.level()[0] === 'off' || (await computer.showingVideo())) return
  const o = habits.hint(agent.offers())
  if (o) return notify(o.text, o.why, () => { habits.record(o.key, 'used'); if (!o.go) tell('command', 'today'); else if ('page' in o.go) tell('go', { page: o.go.page }); else tell('go', { ref: o.go.ref }) })
  if (habits.level()[0] !== 'quiet' && assistant.review.takeWeek()) notify('What got better this week', assistant.review.report(), () => tell('go', { page: 'learned' }))
}
const began = Date.now()
let lastDay = toDay(new Date()), lastEar = ''
const breaks = new Breaks()
function tick() {
  const due = store.takeReminders()
  for (const task of due) notify(task.title, `Due ${task.dueDate === toDay(new Date()) ? 'today' : task.dueDate} at ${timeLabel(task.dueTime!)}`, () => tell('open-task', task.id))
  for (const e of calStore.takeReminders()) if (e.slot !== 'work') notify(e.title, `Starts at ${timeLabel(toTime(new Date(e.start)))}${e.people.length ? ` with ${e.people.map((p) => p.name).join(', ')}` : ''}${e.slot ? sayPlace(e.location) : ''}`, () => tell('open-event', e.id))
  const focus = habits.focusUntil()
  for (const b of agent.takeStarts()) if (!focus) notify(b.title, `Planned for now, until ${timeLabel(b.end)}`, () => (b.taskId ? tell('open-task', b.taskId) : tell('command', 'mail')))
  const slipped = agent.takeSlip()
  if (slipped && !focus) notify('Your plan has slipped', `${slipped} planned tasks are still open. Asistoo can plan the rest of the day again.`, () => tell('command', 'today'))
  for (const p of content.takeReminders()) notify(p.title, `Time to publish on ${p.platform}`, () => tell('open-content', p.itemId))
  const date = toDay(new Date())
  if (due.length || date !== lastDay) changed()
  lastDay = date
  const listening = earState()
  if (listening !== lastEar) { lastEar = listening; changed() }
  tellDay()
  void readBriefing().catch((e) => console.error('Briefing failed', e))
  void phoneTasks.sync()
  checkRules()
  if (breaks.step(Date.now(), powerMonitor.getSystemIdleTime(), Number(mailStore.setting('break_after', '120')) || 0) && !focus) void computer.showingVideo().then((busy) => { if (!busy) notify('Time for a short break', 'You have been working for a long time without a pause. A few minutes away from the screen help.', () => {}) }).catch(() => {})
  if (!focus) void speakUp().catch((e) => console.error('Hint failed', e))
  // Looks over its own work while the computer is plugged in and nobody uses it.
  if (assistant.review.due() && !powerMonitor.isOnBatteryPower() && powerMonitor.getSystemIdleTime() > 600) { try { if (assistant.review.look().length) changed() } catch (e) { console.error('Review failed', e) } }
  // The daily copy and the clean-up stop everything for a moment, so they wait for a pause.
  if (testing || powerMonitor.getSystemIdleTime() > 60 || Date.now() - began > 4 * 3_600_000) try { vault.daily(); vault.tidy() } catch (e) { console.error('Daily copy failed', e) }
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', showWindow)
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  app.on('will-quit', () => { clearTimeout(telling); clearTimeout(checking); recorder?.close(); phone?.stop(); timers?.stop(); mail?.stop(); calendar?.stop(); news?.stop(); content?.stop(); assistant?.stop(); rules?.stop(); models?.cancel(); voice?.stop(); speaker?.stop(); ear?.stop(); hands?.stop(); globalShortcut.unregisterAll(); vault.close()
    // Everything is saved and closed. Work that was still on its way may fail now, and that must not keep the app open with an alert.
    for (const e of ['uncaughtException', 'unhandledRejection'] as const) { process.removeAllListeners(e); process.on(e, (x: unknown) => { if (process.env.ASISTOO_ERRORS) appendFileSync(process.env.ASISTOO_ERRORS, `AFTER QUIT ${x instanceof Error ? x.stack : String(x)}\n`) }) }
  })
  void app.whenReady().then(() => {
    try { vault.open() } catch (e) {
      dialog.showErrorBox('Asistoo could not open your data', `${(e as Error).message}\n\nData folder: ${dataDir}`)
      return app.quit()
    }
    connectData()
    // Whoever gave it a name of its own wants to call it by that name. Done once, so that turning it off later stays.
    // New since 0.10: a warm way of talking is the usual one. Another character that was chosen stays.
    if (!mailStore.setting('warm_start')) { if (['', 'plain'].includes(mailStore.setting('style', ''))) mailStore.setSetting('style', 'human'); mailStore.setSetting('warm_start', 'yes') }
    if (!mailStore.setting('name_wakes')) { if (voice.prefs().wakeName !== 'Asistoo' && ear.ready()) voice.setPrefs({ wake: true, pausedUntil: '' }); mailStore.setSetting('name_wakes', 'yes') }
    store.purgeTrash(); calStore.purge(); learning.purge(); money.purge(); projects.purge(); spaces.purge(); study.purge(); news.purge(); content.purge(); assistant.purge(); agent.purge(); rules.purge()
    // The app needs to copy text, and the talk window needs the microphone. No camera, location or anything else.
    session.defaultSession.setPermissionRequestHandler((w, p, done, about) => done(p === 'clipboard-sanitized-write' || (p === 'media' && (w === talk?.webContents || w === win?.webContents) && 'mediaTypes' in about && !!about.mediaTypes?.length && about.mediaTypes.every((t) => t === 'audio'))))
    // The sound of a call, only while a meeting is written down and only for the talk window. The picture is our own window and is dropped at once.
    session.defaultSession.setDisplayMediaRequestHandler((q, done) => { if (!testing && recorder.on && talk && !talk.isDestroyed() && q.frame === talk.webContents.mainFrame && q.audioRequested) done({ video: talk.webContents.mainFrame, audio: 'loopback' }); else (done as (x: object | null) => void)(null) })
    void phone.resume().then(changed)
    connect(); buildMenu(); createWindow(!testing && app.isPackaged && process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin); bindTalk(); tick()
    // New since 0.13: it can be used with the voice alone, so it starts with the computer and waits for its name. Done once, and only where the voice was set up. Turning it off later stays.
    if (!mailStore.setting('hands_free') && setupState().done && ear.ready() && voice.setup().models.some((m) => m.ready)) { voice.setPrefs({ wake: true, pausedUntil: '' }); if (!testing) setAtLogin(true); mailStore.setSetting('hands_free', 'yes') }
    // After an update the system may want to be asked again. Otherwise it would silently stop hearing its name.
    if (!testing && voice.prefs().wake && micState() === 'ask') void systemPreferences.askForMediaAccess('microphone').then(() => changed())
    setInterval(tick, 20_000); timers?.plan(); countdown()
    // Kept ready while the app is open, if the user wants that and talks to it. Sorting mail makes the AI forget its instructions, so this is repeated.
    // Not while nobody uses the computer, so that the memory is free again after a while.
    const stayReady = () => { if (Date.now() - used < 10 * 60_000 && voice.prefs().ready && limits().stayReady && !away && powerMonitor.getSystemIdleTime() < 600 && voice.setup().models.some((m) => m.ready) && setupState().done) stayWarm() }
    setTimeout(stayReady, 5000); setInterval(() => { if (!powerMonitor.isOnBatteryPower()) stayReady() }, 60_000)
    for (const e of ['suspend', 'lock-screen'] as const) powerMonitor.on(e as 'suspend', () => { away = true; changed() })
    for (const e of ['resume', 'unlock-screen'] as const) powerMonitor.on(e as 'resume', () => { away = false; timers?.plan(); changed() })
    for (const e of ['on-ac', 'on-battery'] as const) powerMonitor.on(e as 'on-ac', () => changed())
    minding()
    // The window comes first. Everything that uses the network or the AI starts after it.
    void mail.fillSearch()
    setTimeout(() => mail.syncAll(), testing ? 0 : 1500)
    calmly(() => mail.syncAll(), 180_000)
    calendar.syncAll()
    calmly(() => calendar.syncAll(), 300_000)
    void news.sync(); void content.sync()
    calmly(() => { void news.sync(); void content.sync(); void research.check((w, fresh) => notify(`New on ${w.title}`, fresh.join(' '), () => { if (/^https?:/.test(w.url)) void shell.openExternal(w.url) })).catch(() => {}) }, 600_000)
    app.on('activate', showWindow)
  })
}
