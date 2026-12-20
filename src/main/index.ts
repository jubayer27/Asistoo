import { randomUUID } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, Notification, safeStorage, screen, session, Tray, shell, systemPreferences, utilityProcess, type MenuItemConstructorOptions, powerMonitor } from 'electron'
import { z, ZodError } from 'zod'
import type { CsvFile } from '@shared/crm'
import { parseCsv } from '@shared/csv'
import { timeLabel, toDay, toTime } from '@shared/dates'
import { API_METHODS, type Api } from '@shared/types'
import type { EarState, Go, VoicePrefs } from '@shared/assistant'
import { PAGES, STEP_NAMES, type Page, type SetupState } from '@shared/setup'
import { Ai } from './services/ai'
import { Agent } from './services/agent'
import { Assistant } from './services/assistant'
import { Automations } from './services/automations'
import { thisComputer, type Computer } from './services/computer'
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
import { News } from './services/news'
import { Web } from './services/web'
import { Crm } from './services/crm'
import { Mail } from './services/mail'
import { MailStore } from './services/mail-store'
import { Store } from './services/store'
import { Vault, type SecretBox } from './services/vault'

app.setName('Asistoo')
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
let calStore: CalendarStore
let calendar: CalendarService
let news: News
let learning: Learning
let day: Day
let content: Content
let assistant: Assistant
let agent: Agent
let voice: Voice
let speaker: Speaker
let ear: Ear
let settings: Settings
let rules: Automations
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
  ? (() => { const did = ((globalThis as any).did = [] as string[]), log = async (s: string) => { did.push(s) }; return { canControl: true, apps: () => [{ name: 'Notes Sample', path: '/x/Notes Sample.app' }, { name: 'Recorder', path: '/x/Recorder.app' }], open: (p) => log(`open ${p}`), openUrl: (u) => log(`url ${u}`), quit: (a) => log(`quit ${a}`), volume: async (c) => { did.push(`volume ${c}`); return { level: 50, muted: false } }, screenOff: () => log('screen off'), showingVideo: async () => false } })()
  : thisComputer(shell)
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
  ai = new Ai(() => mailStore.setting('ai_model', 'auto'), fakeOllama, () => (voice?.prefs().ready ? '60m' : '5m'))
  models = new LocalModels(ai, ollama, (m) => mailStore.setSetting('ai_model', m), changed, fakeOllama)
  mail = new Mail(mailStore, box, ai, { changed, arrived })
  calStore = new CalendarStore(vault.db)
  calendar = new CalendarService(calStore, box, mail, { changed, open: (url) => shell.openExternal(url) }, fakeGoogle ? { auth: `${fakeGoogle}/auth`, token: `${fakeGoogle}/token`, revoke: `${fakeGoogle}/revoke`, api: fakeGoogle } : GOOGLE)
  news = new News(vault.db, new Web(fakeNews), ai, changed, undefined, fakeNews ? `${fakeNews}/hn` : undefined)
  content = new Content(vault.db, new Web(fakeNews), ai, changed, undefined, fakeNews ? `${fakeNews}/channel.xml` : null)
  learning = new Learning(vault.db)
  day = new Day(vault.db, store, calStore, learning)
  agent = new Agent(vault.db, { store, crm, mailStore, calStore, content, today: todayPage })
  assistant = new Assistant(vault.db, { agent, store, crm, mailStore, mail, calStore, calendar, learning, content, ai, computer, search: searchAll, today: todayPage, settings: () => settings }, changed, undefined, undefined, (soFar) => { if (talk && !talk.isDestroyed()) talk.webContents.send('answer', soFar) })
  rules = new Automations(vault.db, {
    store, crm, mailStore, mail, calStore, content, assistant, aiReady: async () => !!(await ai.status()).model,
    notify: (title, body, ref) => notify(title, body, () => { if (ref) tell('go', { ref }) })
  }, changed)
  settings = new Settings(vault.db, {
    store, crm, mailStore, calStore, calendar, news, content, learning, day, agent, rules,
    routines: () => assistant.routines(), saveRoutine: (r) => assistant.saveRoutine(r), removeRoutine: (id) => assistant.removeRoutine(id), places: () => assistant.places(), savePlace: (x) => assistant.savePlace(x), removePlace: (id) => assistant.removePlace(id),
    host: {
      voice: () => voice.prefs(), setVoice, knowsMe: () => ear.knowsMe(), earReady: () => ear.ready(), speech: () => voice.list().map((m) => [m.id, m.name]),
      atLogin: () => setupState().atLogin, setAtLogin, hidden: () => setupState().hidden, setHidden,
      models: async () => (await ai.status()).models, start, refresh: () => { bindTalk(); changed() }
    }
  })
  voice = new Voice(join(app.getPath('userData'), 'speech'), { get: (k) => mailStore.setting(k), set: (k, v) => mailStore.setSetting(k, v) }, startWorker('voice-worker'), changed)
  speaker = new Speaker(join(app.getPath('userData'), 'speech', 'kokoro'), () => voice.prefs(), startWorker('speak-worker'), changed)
  ear = new Ear(join(app.getPath('userData'), 'speech', 'listen'), join(app.getPath('userData'), 'speech', 'kokoro'), () => voice.prefs(), { get: (k) => mailStore.setting(k), set: (k, v) => mailStore.setSetting(k, v) }, startWorker('listen-worker'), changed)
}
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
let csvRows: string[][] = []
let win: BrowserWindow | null = null
/** The small window for talking, which can open above any other app. */
let talk: BrowserWindow | null = null
const reminders = new Set<Notification>()
let tray: Tray | null = null
/** The computer is asleep or locked, so nothing may be heard. */
let away = false, tried = 0

const tell = (channel: string, ...args: unknown[]) => { if (win && !win.isDestroyed()) win.webContents.send(channel, ...args) }
const changed = () => { tell('changed'); if (talk && !talk.isDestroyed()) talk.webContents.send('changed'); minding(); checkRules() }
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
  askAssistant: async (t) => { const r = await assistant.ask(t); goTo(r.go); setTimeout(() => void assistant.warm().catch(() => {}), 300); return r.message },
  stopAssistant: async () => assistant.stop(),
  answerAct: async (id, i, what) => goTo(await assistant.act(id, i, z.enum(['confirm', 'decline', 'undo']).parse(what))),
  clearAssistant: async () => assistant.clear(),
  agent: async () => agent.home(),
  planDay: async () => (await assistant.planDay()).message,
  takeSuggestion: async (key) => { const r = await assistant.offer(key); goTo(r.go); return r.message },
  hushSuggestion: async (key, days) => agent.hush(key, days),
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
  downloadVoice: async (id) => { void voice.download(id).catch((e: Error) => tell('error', e.message)) },
  cancelVoice: async () => voice.cancel(),
  deleteVoice: async (id) => voice.remove(id),
  readyToListen: async () => {
    voice.fresh(); wakeUp()
    return micState() === 'ok' || (process.platform === 'darwin' && micState() === 'ask' && systemPreferences.askForMediaAccess('microphone'))
  },
  hearStart: async (pcm) => voice.hearStart(pcm),
  hear: async (pcm, woken) => {
    const own = (t: string) => (woken === true ? ear.clean(t) : t)
    return own(await voice.hear(pcm, (heard) => assistant.hints(heard), (t) => assistant.simple(own(t))))
  },
  earPiece: async (id, pcm, wake) => { if (id === 'try') tried = Date.now(); return ear.piece(id, pcm, wake) },
  earDone: async (id) => ear.forgetSound(id),
  woke: async (pcm) => {
    // Saying the name in the voice setup is only practice.
    if (Date.now() - tried < 4000 || earState() !== 'on' || !(await ear.isMe(pcm, true))) return { ok: false, chime: false }
    const quiet = await quietNow()
    prepareTalk(); if (!talk!.isVisible()) placeTalk()
    return { ok: true, chime: voice.prefs().speak && !quiet }
  },
  isMe: async (pcm) => ear.isMe(pcm),
  quietNow: async () => quietNow(),
  downloadEar: async () => { void ear.download().catch((e: Error) => tell('error', e.message)) },
  cancelEar: async () => ear.cancel(),
  deleteEar: async () => ear.remove(),
  teachVoice: async (pcm, first) => ear.teach(pcm, first),
  saveVoice: async () => ear.saveMe(),
  forgetVoice: async () => ear.forgetMe(),
  saySentence: async (text) => speaker.say(text),
  downloadNatural: async () => { void speaker.download().catch((e: Error) => tell('error', e.message)) },
  cancelNatural: async () => speaker.cancel(),
  deleteNatural: async () => speaker.remove(),
  openTalk: async () => showTalk(),
  closeTalk: async () => { talk?.hide() },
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
  recallQueue: async () => learning.queue(),
  gradeRecall: async (id, g) => learning.grade(id, g),
  suggestRecall: async (id) => {
    const t = learning.get(id), text = t?.notes.trim() ?? ''
    if (text.length < 40) throw new Error('Write a few notes first, then questions can be made from them')
    return ai.questions(text.slice(-10_000))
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
  info: async () => ({ version: app.getVersion(), dataDir, lastAutoBackup: vault.lastDaily(), countryCode: crm.countryCode(), ...store.counts() }),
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
    try { vault.restore(r.filePaths[0], pw) } finally { connectData(); mail.syncAll(); calendar.syncAll(); void news.sync(); void content.sync() }
    return true
  },
  exportJson: async () => {
    const file = await save(`asistoo-export-${toDay(new Date())}.json`, [{ name: 'JSON', extensions: ['json'] }])
    if (file) writeFileSync(file, JSON.stringify({ ...store.exportAll(), ...crm.exportAll(), ...calStore.exportAll(), ...learning.exportAll(), ...content.exportAll(), ...day.exportAll(), ...news.exportAll(), ...assistant.exportAll(), ...agent.exportAll(), ...rules.exportAll() }, null, 2), { mode: 0o600 })
    return file
  },
  deleteAll: async () => { mail.stop(); calendar.stop(); news.stop(); content.stop(); assistant.stop(); rules.stop(); models.cancel(); voice.stop(); speaker.stop(); ear.stop(); vault.wipe(); connectData(); bindTalk() }
}
const READS = new Set<string>(['today', 'listTasks', 'getTask', 'tasksForNote', 'listNotes', 'getNote', 'listAreas', 'search', 'info', 'backup', 'exportJson', 'listPipelines', 'listCards', 'getCard', 'tasksForCard', 'listPeople', 'matchPeople', 'contact', 'csvOpen', 'csvExport', 'mailAccounts', 'mailCounts', 'listMail', 'getThread', 'aiDraft', 'saveDraft', 'newDraft', 'pickFiles', 'saveFile', 'mailLabels', 'mailTemplates', 'aiStatus', 'syncMail', 'calendarSetup', 'listEvents', 'getMeeting', 'eventsForPerson', 'suggestSteps', 'freeTimes', 'conflicts', 'getHours', 'syncCalendar', 'cancelGoogle', 'newsSetup', 'addNewsStarters', 'syncNews', 'listNews', 'learning', 'getTopic', 'recallQueue', 'suggestRecall', 'getDay', 'getDayTimes', 'contentSetup', 'listContent', 'getContent', 'listPosts', 'postResults', 'contentFiles', 'showContentFile', 'listSnippets', 'brainstorm', 'writeContent', 'syncChannel', 'listVideos', 'assistant', 'agent', 'stopAssistant', 'automations', 'previewRule', 'setup', 'testNotification', 'openNotificationSettings', 'localAi', 'startOllama', 'downloadModel', 'cancelModel', 'voiceSetup', 'downloadVoice', 'cancelVoice', 'readyToListen', 'hear', 'hearStart', 'earPiece', 'earDone', 'woke', 'isMe', 'quietNow', 'teachVoice', 'downloadEar', 'cancelEar', 'saySentence', 'downloadNatural', 'cancelNatural', 'openTalk', 'closeTalk', 'openRef'])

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

function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 780, minWidth: 760, minHeight: 520, show: false, title: 'Asistoo',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default', trafficLightPosition: { x: 18, y: 18 },
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, ...(unseen && { backgroundThrottling: false }) }
  })
  win.once('ready-to-show', () => show(win))
  win.on('closed', () => { win = null; if (process.platform !== 'darwin') talk?.destroy() })
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) void shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  load(win)
}

const load = (w: BrowserWindow, hash = '') => {
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) void w.loadURL(process.env.ELECTRON_RENDERER_URL + (hash && `#${hash}`))
  else void w.loadFile(join(__dirname, '../renderer/index.html'), hash ? { hash } : undefined)
}
const micState = (): 'ok' | 'ask' | 'blocked' => {
  if (process.platform === 'linux' || testing) return 'ok'
  const s = systemPreferences.getMediaAccessStatus('microphone')
  return s === 'granted' ? 'ok' : s === 'not-determined' ? 'ask' : 'blocked'
}
/** Opens the small talk window above whatever the user is doing, without bringing the whole app forward. */
/** Loads everything that talking needs, so that the first answer is as quick as the next ones. */
function wakeUp() {
  voice.warm()
  if (voice.prefs().speak) speaker.warm()
  void assistant.warm().catch(() => {})
}
function prepareTalk() {
  if (talk) return
    talk = new BrowserWindow({
      width: 480, height: 250, show: false, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, alwaysOnTop: true, skipTaskbar: true, title: 'Talk to Asistoo',
      ...(process.platform === 'darwin' && { type: 'panel' }), webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' }
    })
    talk.on('closed', () => { talk = null })
    talk.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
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
  if (s === 'off' || unseen) { tray?.destroy(); tray = null; return }
  tray ??= new Tray(picture())
  const label = s === 'on' ? `Listening for "Hey ${name}"` : s === 'paused' ? 'Listening is paused' : s === 'battery' ? 'Listening starts when plugged in' : 'Listening needs your attention'
  tray.setToolTip(`Asistoo: ${label}`)
  tray.setContextMenu(Menu.buildFromTemplate([{ label, enabled: false }, { type: 'separator' }, s === 'paused' ? { label: 'Listen again', click: () => setVoice({ pausedUntil: '' }) } : { label: 'Pause for an hour', click: () => setVoice({ pausedUntil: new Date(Date.now() + 3_600_000).toISOString() }) }, { label: 'Stop listening for the name', click: () => setVoice({ wake: false }) }, { type: 'separator' }, { label: 'Talk now', click: showTalk }, { label: 'Open Asistoo', click: showWindow }]))
}
function setVoice(p: Partial<VoicePrefs>) {
  if (p.wakeName !== undefined) ear.canBeCalled(p.wakeName.trim())
  voice.setPrefs(p); bindTalk(); changed()
}
/** A film or a call keeps the screen on. Then the answer is only shown. */
const quietNow = async () => voice.prefs().quietInVideo && (await computer.showingVideo())
function placeTalk() {
  if (!talk) return
  const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea, [w, h] = talk.getSize() as [number, number]
  talk.setPosition(Math.round(a.x + (a.width - w) / 2), Math.round(a.y + a.height - h - 40))
  show(talk)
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

let lastDay = toDay(new Date()), lastEar = ''
function tick() {
  const due = store.takeReminders()
  for (const task of due) notify(task.title, `Due ${task.dueDate === toDay(new Date()) ? 'today' : task.dueDate} at ${timeLabel(task.dueTime!)}`, () => tell('open-task', task.id))
  for (const e of calStore.takeReminders()) notify(e.title, `Starts at ${timeLabel(toTime(new Date(e.start)))}${e.people.length ? ` with ${e.people.map((p) => p.name).join(', ')}` : ''}`, () => tell('open-event', e.id))
  for (const b of agent.takeStarts()) notify(b.title, `Planned for now, until ${timeLabel(b.end)}`, () => (b.taskId ? tell('open-task', b.taskId) : tell('command', 'mail')))
  const slipped = agent.takeSlip()
  if (slipped) notify('Your plan has slipped', `${slipped} planned tasks are still open. Asistoo can plan the rest of the day again.`, () => tell('command', 'today'))
  for (const p of content.takeReminders()) notify(p.title, `Time to publish on ${p.platform}`, () => tell('open-content', p.itemId))
  const date = toDay(new Date())
  if (due.length || date !== lastDay) changed()
  lastDay = date
  const listening = earState()
  if (listening !== lastEar) { lastEar = listening; changed() }
  tellDay()
  checkRules()
  try { vault.daily() } catch (e) { console.error('Daily copy failed', e) }
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', showWindow)
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  app.on('will-quit', () => { mail?.stop(); calendar?.stop(); news?.stop(); content?.stop(); assistant?.stop(); rules?.stop(); models?.cancel(); voice?.stop(); speaker?.stop(); ear?.stop(); globalShortcut.unregisterAll(); vault.close() })
  void app.whenReady().then(() => {
    try { vault.open() } catch (e) {
      dialog.showErrorBox('Asistoo could not open your data', `${(e as Error).message}\n\nData folder: ${dataDir}`)
      return app.quit()
    }
    connectData()
    store.purgeTrash(); calStore.purge(); learning.purge(); news.purge(); content.purge(); assistant.purge(); agent.purge(); rules.purge()
    // The app needs to copy text, and the talk window needs the microphone. No camera, location or anything else.
    session.defaultSession.setPermissionRequestHandler((w, p, done, about) => done(p === 'clipboard-sanitized-write' || (p === 'media' && (w === talk?.webContents || w === win?.webContents) && 'mediaTypes' in about && !!about.mediaTypes?.length && about.mediaTypes.every((t) => t === 'audio'))))
    connect(); buildMenu(); createWindow(); bindTalk(); tick()
    setInterval(tick, 20_000)
    // Kept ready while the app is open, if the user wants that and talks to it. Sorting mail makes the AI forget its instructions, so this is repeated.
    const stayReady = () => { if (voice.prefs().ready && voice.setup().models.some((m) => m.ready) && setupState().done) wakeUp() }
    setTimeout(stayReady, 5000); setInterval(() => { if (!powerMonitor.isOnBatteryPower()) stayReady() }, 60_000)
    for (const e of ['suspend', 'lock-screen'] as const) powerMonitor.on(e as 'suspend', () => { away = true; changed() })
    for (const e of ['resume', 'unlock-screen'] as const) powerMonitor.on(e as 'resume', () => { away = false; changed() })
    for (const e of ['on-ac', 'on-battery'] as const) powerMonitor.on(e as 'on-ac', () => changed())
    minding()
    mail.syncAll()
    setInterval(() => mail.syncAll(), 180_000)
    calendar.syncAll()
    setInterval(() => calendar.syncAll(), 300_000)
    void news.sync(); void content.sync()
    setInterval(() => { void news.sync(); void content.sync() }, 600_000)
    app.on('activate', showWindow)
  })
}
