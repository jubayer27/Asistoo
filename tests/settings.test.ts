import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { quick, type VoicePrefs } from '@shared/assistant'
import { DEFAULT_HOURS } from '@shared/calendar'
import { configure, readHours, readTime } from '@shared/config'
import type { Page } from '@shared/setup'
import { API_METHODS } from '@shared/types'
import { openApp, type Db } from '../src/main/db/open'
import { Agent } from '../src/main/services/agent'
import type { ChatMessage } from '../src/main/services/ai'
import { Assistant, type Parts } from '../src/main/services/assistant'
import { Automations } from '../src/main/services/automations'
import { CalendarStore } from '../src/main/services/calendar-store'
import { Content } from '../src/main/services/content'
import { Crm } from '../src/main/services/crm'
import { Day } from '../src/main/services/day'
import { Habits } from '../src/main/services/habits'
import { Learning } from '../src/main/services/learning'
import { Money } from '../src/main/services/money'
import { MailStore } from '../src/main/services/mail-store'
import { News } from '../src/main/services/news'
import { Settings, type SettingsParts } from '../src/main/services/settings'
import { Store } from '../src/main/services/store'
import { Voice } from '../src/main/services/voice'
import { Web } from '../src/main/services/web'

let dir: string, db: Db, a: Assistant, s: Settings, p: SettingsParts, replies: ChatMessage[], login: boolean, started: string[]
const now = new Date(2026, 11, 17, 10, 0)
const call = (name: string, args: object = {}): ChatMessage => ({ role: 'assistant', content: '', tool_calls: [{ function: { name, arguments: args as Record<string, unknown> } }] })
const pipe = (name = 'Students') => p.crm.listPipelines().find((l) => l.name === name)!
const last = () => a.home().messages.at(-1)!
const ask = async (t: string) => (await a.ask(t)).message.text
const value = (name: string) => s.find(name).now()
const onPhone = { page: false, tasks: false }
const farAi = { on: false, uses: { questions: true, web: true, writing: false } }
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }); replies = []; login = false; started = []
  const clock = () => now, store = new Store(db, clock), crm = new Crm(db, store, clock), mailStore = new MailStore(db, clock), calStore = new CalendarStore(db, clock), learning = new Learning(db, clock), nothing = () => {}
  const ai = { chat: async () => { const r = replies.shift(); if (!r) throw new Error('Ollama is not running on this computer'); return r }, status: async () => ({ model: null }) } as unknown as Parts['ai']
  const content = new Content(db, new Web(), ai, nothing, clock), news = new News(db, new Web(), ai, nothing, clock)
  const calendar = { setCalendar: (id: string, x: object) => calStore.setCalendar(id, x) } as unknown as SettingsParts['calendar'], today = () => ({}) as ReturnType<Parts['today']>
  const agent = new Agent(db, { store, crm, mailStore, calStore, content, today }, clock), habits = new Habits(db, { store, crm, mailStore, calStore }, clock), day = new Day(db, store, calStore, learning, clock)
  const voice = new Voice(dir, { get: (k) => mailStore.setting(k), set: (k, v) => mailStore.setSetting(k, v) }, () => ({ post: nothing, on: nothing, kill: nothing }), nothing)
  const parts = { habits, agent, store, crm, mailStore, calStore, calendar, learning, content, ai, computer: { apps: () => [], volume: async () => ({ level: 1, muted: false }) }, mail: {}, search: () => [], today, settings: () => s } as unknown as Parts
  a = new Assistant(db, parts, nothing, clock, async () => {})
  const rules = new Automations(db, { store, crm, mailStore, calStore, content, assistant: a, aiReady: async () => false, notify: nothing } as any, nothing, clock)
  p = { habits, store, crm, mailStore, calStore, calendar, news, content, learning, money: new Money(db, { get: (k) => mailStore.setting(k), set: (k, v) => mailStore.setSetting(k, v) }, clock), day, agent, rules, routines: () => a.routines(), removeRoutine: (x) => a.removeRoutine(x), saveRoutine: (r) => a.saveRoutine(r), places: () => a.places(), savePlace: (x) => a.savePlace(x), removePlace: (x) => a.removePlace(x),
    host: { cloud: { state: () => ({ on: farAi.on, uses: farAi.uses }) as any, set: async (x) => { Object.assign(farAi, x) } }, phone: { page: () => onPhone.page, setPage: async (on) => { onPhone.page = on }, tasks: () => onPhone.tasks, setTasks: async (on) => { onPhone.tasks = on } }, voice: () => voice.prefs(), setVoice: (x: Partial<VoicePrefs>) => voice.setPrefs(x), knowsMe: () => false, earReady: () => true, speech: () => voice.list().map((m) => [m.id, m.name]), setMailPrefs: (x) => { if (x.days) mailStore.setDays(x.days); if (x.tasks !== undefined) mailStore.setSetting('mail_tasks', x.tasks ? 'on' : 'off') }, power: () => mailStore.setting('power', 'auto'), setPower: (x) => mailStore.setSetting('power', x), atLogin: () => login, setAtLogin: (on) => { login = on }, hidden: () => JSON.parse(mailStore.setting('hidden', '[]')) as Page[], setHidden: (x) => mailStore.setSetting('hidden', JSON.stringify(x)), models: async () => ['qwen3.5:4b', 'qwen3.5:0.8b'], start: (t) => { started.push(t) }, refresh: nothing } }
  s = new Settings(db, p, clock)
  crm.createPipeline('students')
})
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
/** One of everything, so that every kind of setting is there. */
const fill = () => {
  db.prepare("INSERT INTO accounts (id, email, name, signature, style, imap_host, imap_port, smtp_host, smtp_port, sync_from, created_at) VALUES ('acc', 'me@example.com', 'Me', '', '', 'h', 1, 'h', 1, '', '')").run()
  p.mailStore.saveTemplate({ name: 'Welcome', body: 'Hello' }); p.learning.save({ name: 'Node' }); db.prepare("INSERT INTO news_sources (id, name, url, created_at) VALUES ('src', 'BBC', 'https://bbc.com/feed', '')").run()
  p.crm.saveField({ pipelineId: pipe().id, name: 'Deadline', type: 'date', options: [], onCard: false, remind: 'off' }); p.crm.saveField({ pipelineId: pipe().id, name: 'Level', type: 'select', options: ['Bachelor', 'Master'], onCard: false, remind: 'off' })
  p.rules.save({ name: 'Slow reply', when: { kind: 'unanswered', days: 2, pipelineId: null, stageId: null, fieldId: null }, only: { from: 'anyone', pipelineId: null, labelId: null, words: '' }, steps: [{ do: 'task', text: 'Reply', inDays: 0 }] })
}

describe('every setting by voice', () => {
  /** What is not a setting: the records themselves, reading, and work that a screen does for itself. */
  const DATA = `getSchedule saveSlot deleteSlot restoreSlot scheduleOff scheduleOn spaces getSpace openedSpace buildSpace saveSpace deleteSpace restoreSpace saveSpacePart moveSpacePart deleteSpacePart restoreSpacePart saveSpaceGroup saveSpaceItem deleteSpaceItem restoreSpaceItem tickSpaceItem papers askPapers projects getProject saveProject deleteProject restoreProject savePart deletePart addProjectLog deleteProjectLog projectReport recording startRecording stopRecording recordPiece recordHears makeSubtitles phone pairPhone stopPairing forgetPhone getBriefing hands endHands handsAllowed attachments attachFiles openAttachment showAttachment removeAttachment today companion unwatchPage speaking listTasks getTask tasksForNote createTask updateTask setTaskDone deleteTask restoreTask listNotes getNote createNote updateNote deleteNote restoreNote listAreas search listPipelines listCards getCard createCard moveCard undoMove setValue deleteCard restoreCard addCheck setCheck deleteCheck addLog deleteLog tasksForCard
    listPeople matchPeople savePerson deletePerson restorePerson contact calendarSetup listEvents getMeeting mailPrefs eventsForPerson saveEvent deleteEvent restoreEvent respondEvent saveMeetingNotes suggestSteps freeTimes conflicts getHours mailAccounts mailCounts listMail getThread openThread archiveThread unarchiveThread setHandled setMailLabel summarise aiDraft saveDraft newDraft deleteDraft pickFiles sendMail saveFile mailLabels mailTemplates aiStatus cloud
    newsSetup listNews readNews saveNews hideNews summariseNews money saveMoney deleteMoney restoreMoney moneyExport learning getTopic addResource setResource deleteResource saveRecall deleteRecall recallQueue gradeRecall suggestRecall works saveWork deleteWork restoreWork planWork addWorkSteps recallFrom notesFrom startStudy cancelStudy logStudy deleteStudy getDay saveDay getDayTimes contentSetup listContent getContent saveContent deleteContent restoreContent savePost deletePost publishPost listPosts postResults contentFiles addContentLink addContentFiles showContentFile deleteContentFile listSnippets saveSnippet deleteSnippet brainstorm writeContent listVideos addVideo
    setup localAi automations previewRule undoActivity assistant askAssistant stopAssistant answerAct clearAssistant learned saveSkill deleteSkill setLesson deleteLesson readDocument agent planDay takeSuggestion hushSuggestion usedSuggestion habits setHabit answerCheck saveMemory deleteMemory saveGoal finishGoal deleteGoal removeBlock voiceSetup readyToListen hear hearSoFar hearStart earPiece earDone woke isMe quietNow saySentence openTalk closeTalk talkSize openRef info`.split(/\s+/)
  it('knows every function of the app: a setting, a list, for the hands, or not a setting', () => {
    fill()
    const said = new Set([...s.all().map((x) => x.api), ...Settings.LISTS, ...Settings.HANDS.flatMap((h) => h.api)])
    expect(API_METHODS.filter((m) => !said.has(m) && !DATA.includes(m))).toEqual([])
    expect([...said].filter((m) => !(API_METHODS as readonly string[]).includes(m))).toEqual([])
    expect(DATA.filter((m) => said.has(m))).toEqual([])
  })
  it('covers every voice preference', () => {
    const before = p.host.voice(), names = ['listen for your name', 'your name', 'only react to my voice', 'listen only when plugged in', 'wait when i pause', 'stay quiet during videos and calls', 'read answers aloud', 'speaking speed', 'voice', 'listen again after an answer', 'keep speech ready', 'talk shortcut', 'languages i speak', 'speech recognition', 'pause listening', 'talk window', 'talk window place']
    expect(names.every((n) => s.find(n).name === n)).toBe(true); expect(names).toHaveLength(Object.keys(before).length)
  })
  it('changes and takes back each of them', async () => {
    fill()
    const tries = ['butler', 'off', 'on', 'paused', '45 minutes', '7', 'long', 'fastest', 'Michael', 'Alt Space', 'Bangla', 'Quick', 'Euro', 'Yen', 'Nova', '11 to 4', '9:45', 'red', 'Students', 'always', 'number', 'https://example.com/x', '880', 'qwen3.5:0.8b', 'normal', 'left', 'Some words']
    const missed: string[] = []
    for (const x of s.all().filter((y) => y.now() !== '' && y.name !== 'youtube channel')) {
      const was = value(x.name)
      let ok = false
      for (const t of tries) {
        try {
          const plan = await s.change(x.name, t), r = await plan.run()
          if (value(x.name) === was) continue
          expect(r && r.undo, x.name).toBeTruthy()
          const [l, n, w, b] = (r as { undo: { args: any[] } }).undo.args
          await s.undo(l, n, w, b); expect(value(x.name), x.name).toBe(was); ok = true; break
        } catch (e) { if ((e as Error).name === 'AssertionError') throw e }
      }
      if (!ok) missed.push(x.name)
    }
    expect(missed).toEqual(['my city', 'Published counts as finished']); expect(s.all().length).toBeGreaterThan(80)
  }, 90_000)
  it('says what is possible when it does not understand the value', async () => {
    await expect(s.change('speaking speed', 'purple')).rejects.toThrow(/Slower, Normal, Faster and Fastest/); await expect(s.change('meeting reminder', '900 minutes')).rejects.toThrow(/0 to 120/)
    await expect(s.change('colour of the moon', 'blue')).rejects.toThrow(/could not find/)
  })
})

describe('understanding the request without AI', () => {
  const set = (setting: string, v: string) => ({ tool: 'change_setting', args: { setting, value: v } })
  it.each([['Speak slower', set('speaking speed', 'slower')], ['hide the news page', set('news page', 'off')], ['Show the news page in the menu', set('news page', 'on')], ['Stop listening for an hour', set('pause listening', 'an hour')], ['Change your name to nova', set('your name', 'Nova')], ['My work hours are 10 to 7, not on Friday', set('work hours', '10 to 7, not on Friday')], ["I don't work on Fridays", set('work hours', 'not on Fridays')],
    ['Open at login', set('open at login', 'on')], ['turn off the news summaries', set('news summaries', 'off')], ['Set my country code to 880', set('country code', '880')],
    ['Add a stage called Interview after Documents', { tool: 'change_list', args: { action: 'add', kind: 'stage', name: 'Interview', after: 'Documents' } }], ['add a date field called Passport expiry to students', { tool: 'change_list', args: { action: 'add', kind: 'field', detail: 'date', name: 'Passport expiry', in: 'students' } }],
    ['Rename the stage Offer to Offer received', { tool: 'change_list', args: { action: 'rename', kind: 'stage', name: 'Offer', to: 'Offer received' } }], ['Remove the label Spam', { tool: 'change_list', args: { action: 'remove', kind: 'label', name: 'Spam' } }], ['Move the stage Visa after Applied', { tool: 'change_list', args: { action: 'move', kind: 'stage', name: 'Visa', after: 'Applied' } }],
    ['Can you stop reading the answers out', set('read answers aloud', 'off')], ['what can I change', { tool: 'settings_info', args: { about: '' } }], ['What did you change today?', { tool: 'settings_info', args: { about: 'changed' } }], ['Set me up', { tool: 'guide', args: {} }]])('%s', (t, want) => expect(quick(t, now)).toEqual(want))
  // Ordinary requests that share words with settings.
  it.each([['Add a task to check the stage', 'add_task'], ['Turn off the screen', 'screen_off'], ['Set the volume to 30', 'volume'], ['Remind me to change the label on Friday', 'add_task'], ['Move my meeting to Friday', 'move_event'], ['Open the calendar', 'open'], ['Call Nadia about the visa tomorrow at 5', 'add_task'], ['mark the visa video as done', 'finish_task'], ['Delete the task label the files', 'delete_task'], ['What is my day like', 'answer']])('%s stays %s', (t, tool) => expect(quick(t, now)).toMatchObject({ tool }))
  it.each(['Move Rahim to Contacted', 'create a course outline for my students', 'add a document for Rahim', 'I am interested in this job', 'remove Rahim from the list', 'move on to the next topic'])('%s is no setting', (t) => expect(configure(t)).toBe(null))
  it('reads times and work hours', () => {
    expect(readTime('half past 8', now)).toBe('08:30'); expect(readTime('7:15 pm', now)).toBe('19:15'); expect(readTime('purple', now)).toBe(null)
    const h = readHours('10 to 7, not on Friday', { ...DEFAULT_HOURS })!
    expect(h.days).toEqual([null, ['10:00', '19:00'], ['10:00', '19:00'], ['10:00', '19:00'], ['10:00', '19:00'], null, null])
    expect(readHours('Sunday to Thursday from 9 to 5:30', DEFAULT_HOURS)!.days.map((d) => d?.join())).toEqual(['09:00,17:30', '09:00,17:30', '09:00,17:30', '09:00,17:30', '09:00,17:30', undefined, undefined])
    expect(readHours('whenever', DEFAULT_HOURS)).toBe(null)
  })
})

describe('changing the app by talking', () => {
  it('changes, says so, and undoes', async () => {
    expect(await ask('My work hours are 10 to 7, not on Friday')).toMatch(/^Work hours: Monday to Thursday, 10:00 am to 7:00 pm\.$/i)
    expect(await ask('undo')).toBe('Undone.'); expect(p.calStore.hours()).toEqual(DEFAULT_HOURS)
    expect(await ask('turn on the only react to my voice')).toMatch(/already/)
  })
  it('asks before something big, and before its voice check goes off', async () => {
    expect(await ask('turn off only react to my voice')).toBe('Shall I do this? Turn off only react to my voice'); expect(p.host.voice().mine).toBe(true)
    await ask('yes'); expect(p.host.voice().mine).toBe(false)
    p.crm.createCard({ pipelineId: pipe().id, person: { name: 'Nadia' } } as any)
    expect(await ask('Remove the stage Enquiry')).toMatch(/Shall I do this\? Remove the stage "Enquiry" in Students\. Its card moves to Counselling/)
    expect(pipe().stages).toHaveLength(8); await ask('yes'); expect(pipe().stages).toHaveLength(7)
    await ask('undo'); expect(pipe().stages[0]!.name).toBe('Enquiry'); expect(p.crm.listCards(pipe().id)[0]!.stageId).toBe(pipe().stages[0]!.id)
  })
  it('keeps what was typed in a field when the field comes back', async () => {
    const card = p.crm.createCard({ pipelineId: pipe().id, person: { name: 'Nadia' } } as any), f = pipe().fields.find((x) => x.name === 'Budget')!
    p.crm.setValue(card, f.id, '20000'); await ask('Remove the field Budget'); await ask('yes'); expect(p.crm.getCard(card)!.values[f.id]).toBeUndefined()
    await ask('undo'); expect(p.crm.getCard(card)!.values[f.id]).toBe('20000'); expect(p.store.search('20000')).toHaveLength(1)
  })
  it('puts new stages in the right place', async () => {
    expect(await ask('Add a stage called Interview after Documents')).toBe('Added the stage "Interview" to Students after Documents.')
    expect(pipe().stages.map((x) => x.name).slice(2, 5)).toEqual(['Documents', 'Interview', 'Applied'])
    await ask('move the stage Interview after Visa'); expect(pipe().stages.map((x) => x.name).slice(5, 7)).toEqual(['Visa', 'Interview'])
    p.crm.createPipeline('partners'); expect(await ask('add a stage called Trial')).toMatch(/In which pipeline: Students, or B2B partners\?/)
  })
  it('undo leaves what was changed again since, also inside one group of settings', async () => {
    await ask('Speak slower'); const id = last().id; p.host.setVoice({ voice: 'bella' })
    await a.act(id, 0, 'undo'); expect(p.host.voice()).toMatchObject({ speed: 1, voice: 'bella' })
    await ask('Set my country code to 880'); const mid = last().id; p.crm.setCountryCode('44'); await a.act(mid, 0, 'undo'); expect(p.crm.countryCode()).toBe('44')
  })
  it('does not change settings because of what someone else wrote', async () => {
    await ask('My work hours are 9 to 6'); db.prepare('UPDATE assistant_messages SET outside = 1').run()
    replies.push(call('change_setting', { setting: 'email page', value: 'off' }))
    expect(await ask('Please handle the latest message')).toMatch(/^Shall I do this\?/); expect(p.host.hidden()).toEqual([])
  })
  it('lets the AI make an automation, and asks first with the rule in words', async () => {
    replies.push(call('make_automation', { name: 'Documents follow-up', start: 'stuck', stage: 'Documents', days: 5, steps: [{ do: 'task', text: 'Ask {name} for the documents' }, { do: 'notify', text: 'Documents are late' }] }))
    expect(await ask('When a student stays in Documents for five days, add a task and tell me')).toBe('Shall I do this? Make the automation "Documents follow-up": When a student stays in Documents for 5 days, add the task "Ask {name} for the documents" and show a notification')
    await ask('yes'); expect(p.rules.rules()).toMatchObject([{ name: 'Documents follow-up', on: true, problem: '' }]); await ask('undo'); expect(p.rules.rules()).toEqual([])
    replies.push(call('make_routine', { name: 'Start work', steps: [{ kind: 'open', text: 'Email' }, { kind: 'volume', text: '20' }] }), { role: 'assistant', content: 'Done.' })
    expect(await ask('Make a routine called start work that opens email and sets the volume to 20')).toBe('Made the routine "Start work": open Email and volume 20.')
  })
  it('never changes anything because of a question, and trusts the word the user used', async () => {
    replies.push(call('change_list', { action: 'rename', kind: 'stage', name: 'Enquiry', to: 'Applicants' }), { role: 'assistant', content: 'It is empty.' })
    expect(await ask('Which signature is on my emails?')).toBe('It is empty.'); expect(pipe().stages[0]!.name).toBe('Enquiry')
    replies.push(call('change_list', { action: 'rename', kind: 'stage', name: 'Finance', to: 'Money' })); p.mailStore.saveLabel({ name: 'Finance x', hint: '', pipelineId: null })
    expect(await ask('The label Finance x should be called Money')).toMatch(/^The email label/)
    replies.push(call('make_automation', { name: 'Slow', start: 'stuck', days: 5, steps: [{ do: 'task', text: 'Call {name}' }] }))
    expect(await ask('Whenever a student stays in documents for more than five days remind me to call them')).toMatch(/stays in Documents for 5 days/); await ask('yes'); expect(p.rules.rules()).toHaveLength(1)
  })
  it('opens the right page for what needs hands', async () => {
    expect((await a.ask('Delete all my data')).go).toEqual({ page: 'settings' }); expect((await a.ask('connect my gmail')).go).toEqual({ page: 'setup' }); expect((await a.ask('Teach you my voice')).go).toEqual({ page: 'assistant' })
    for (const t of ['add a call with Nadia to my calendar', 'add the files Nadia sent to her card', 'write an email to allow more time', 'what is important']) expect(s.hands(t), t).toBe(null)
  })
  it('tells what can be changed, what it is now, and what was changed', async () => {
    expect(await ask('What can I change?')).toMatch(/work hours/); expect(await ask('What are my work hours?')).toMatch(/Monday to Friday, 9:00 am to 5:00 pm/i); expect(await ask('What are my areas?')).toMatch(/^You have/)
    expect(await ask('What did you change today?')).toBe('I have not changed anything today.'); await ask('Speak faster'); expect(await ask('What did you change today?')).toMatch(/one thing: Speaking speed: faster/)
  })
  it('asks first before a download and starts it', async () => { await ask('download the natural voice'); expect(started).toEqual([]); await ask('yes'); expect(started).toEqual(['natural']) })
  it('sets the app up by asking', async () => {
    expect(await ask('Set me up')).toMatch(/When do you work\?/)
    expect(await ask('10 to 6')).toMatch(/Monday to Friday, 10:00 am to 6:00 pm\. At what time should I remind you/i)
    expect(await ask('banana')).toMatch(/At what time\? .* remind you to plan your day\?$/)
    expect(await ask('8')).toMatch(/8:00 am\. And at what time/i); expect(await ask('at 7')).toMatch(/7:00 pm/i)
    expect(await ask('English and Bangla')).toMatch(/What do you want to call me/); expect(await ask('I want to call you Nova')).toMatch(/My name is Nova.*country code/); expect(await ask('skip')).toMatch(/^OK\. That was everything/)
    expect(p.host.voice()).toMatchObject({ languages: ['en', 'bn'], wakeName: 'Nova' }); expect(p.day.times()).toEqual({ morning: '08:00', evening: '19:00' }); expect(p.mailStore.setting('guide', '')).toBe('')
    await ask('Set me up'); expect(await ask('Remind me to buy milk tomorrow')).toMatch(/Added the task/); expect(p.mailStore.setting('guide', '')).toBe('')
    await ask('Set me up'); expect(await ask('stop')).toMatch(/^OK/)
  })
})
