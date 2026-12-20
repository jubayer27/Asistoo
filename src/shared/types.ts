import type { AgentHome } from './agent'
import type { AssistantHome, Go, Message, Ref, Step, VoicePrefs, VoiceSetup } from './assistant'
import type { AutomationHome, Match, Ready, RuleInput } from './automations'
import type { Card, CardDetail, CardInput, Check, CsvFile, CsvPlan, CsvResult, Field, LogKind, Person, PersonInput, Pipeline, Stage } from './crm'
import type { CalEvent, CalendarSetup, EventInput, FreeDay, Hours, MeetingDetail, Rsvp } from './calendar'
import type { ContentDetail, ContentFile, ContentInput, ContentItem, ContentPrefs, ContentSetup, Post, PostInput, Snippet, Video, Writing } from './content'
import type { DayData, DayPatch, DayTimes, Grade, LearningHome, Recall, TopicDetail, TopicInput } from './learning'
import type { LocalAi, Page, SetupState, SetupStep } from './setup'
import type { NewsBox, NewsItem, NewsPrefs, NewsSetup } from './news'
import type { AccountInput, AiStatus, Draft, MailAccount, MailBox, MailCounts, MailLabel, MailTemplate, Outgoing, PickedFile, ThreadDetail, ThreadRow } from './mail'

export type Priority = 0 | 1 | 2 | 3
export type Repeat = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly'

export interface Area { id: string; name: string; color: string; position: number }

export interface Task {
  id: string
  title: string
  details: string
  priority: Priority
  dueDate: string | null // YYYY-MM-DD, local
  dueTime: string | null // HH:MM, local
  repeat: Repeat
  areaId: string | null
  noteId: string | null
  card: { id: string; name: string } | null
  /** How long it takes, if the user said so. */
  minutes: number | null
  goal: { id: string; title: string } | null
  completedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface Note {
  id: string
  title: string
  body: string
  tags: string[]
  pinned: boolean
  areaId: string | null
  createdAt: string
  updatedAt: string
}

export type TaskInput = Partial<Pick<Task, 'details' | 'priority' | 'dueDate' | 'dueTime' | 'repeat' | 'areaId' | 'noteId' | 'minutes'>> & { title: string; cardId?: string | null; goalId?: string | null }
export type TaskPatch = Partial<Omit<TaskInput, 'noteId' | 'cardId' | 'goalId'>>
export type NoteInput = Partial<Pick<Note, 'title' | 'body' | 'tags' | 'pinned' | 'areaId'>>
export type TaskFilter = 'open' | 'done'

type Level = 'late' | 'now' | 'soon'
export type AttentionItem = { reason: string; level: Level } & ({ task: Task; card?: undefined; email?: undefined } | { task?: undefined; email?: undefined; card: { id: string; name: string; detail: string; pipelineName: string } } | { task?: undefined; card?: undefined; email: { id: string; name: string; subject: string } })
export interface TodayData { attention: AttentionItem[]; upcoming: Task[]; doneToday: Task[]; agenda: CalEvent[]; noNext: { pipelineId: string; name: string; count: number }[]; otherEmails: number; recentNotes: Note[]; isEmpty: boolean }
/** Today, with the parts that come from the plan, the news and learning. */
export interface TodayPage extends TodayData { focus: Task[]; planned: boolean; reviewed: boolean; posts: Post[]; ready: Ready[]; news: NewsItem[]; learning: { due: number; studying: LearningHome['studying']; topics: number } }
export interface SearchHit { kind: 'task' | 'note' | 'card' | 'person' | 'email' | 'event' | 'topic' | 'news' | 'content'; id: string; title: string; snippet: string; done: boolean }
export interface AppInfo { version: string; dataDir: string; tasks: number; notes: number; people: number; countryCode: string; hasSample: boolean; lastAutoBackup: string | null }

/** Every call the interface can make. The preload script exposes exactly these names. */
export interface Api {
  today(): Promise<TodayPage>
  listTasks(filter: TaskFilter): Promise<Task[]>
  getTask(id: string): Promise<Task | null>
  tasksForNote(noteId: string): Promise<Task[]>
  createTask(input: TaskInput): Promise<Task>
  updateTask(id: string, patch: TaskPatch): Promise<Task>
  setTaskDone(id: string, done: boolean): Promise<Task>
  deleteTask(id: string): Promise<void>
  restoreTask(id: string): Promise<void>
  listNotes(): Promise<Note[]>
  getNote(id: string): Promise<Note | null>
  createNote(input: NoteInput): Promise<Note>
  updateNote(id: string, patch: NoteInput): Promise<Note>
  deleteNote(id: string): Promise<void>
  restoreNote(id: string): Promise<void>
  listAreas(): Promise<Area[]>
  saveArea(area: { id?: string; name: string; color: string }): Promise<Area>
  deleteArea(id: string): Promise<void>
  listPipelines(): Promise<Pipeline[]>
  createPipeline(template: string): Promise<string>
  updatePipeline(id: string, patch: { name?: string; itemName?: string; checklist?: string[] }): Promise<void>
  deletePipeline(id: string): Promise<void>
  restorePipeline(id: string): Promise<void>
  saveStage(stage: Omit<Stage, 'id'> & { id?: string }): Promise<void>
  deleteStage(id: string, moveTo: string | null): Promise<void>
  saveField(field: Omit<Field, 'id'> & { id?: string }): Promise<void>
  deleteField(id: string): Promise<void>
  reorder(what: 'stages' | 'fields' | 'pipelines', ids: string[]): Promise<void>
  listCards(pipelineId: string): Promise<Card[]>
  getCard(id: string): Promise<CardDetail | null>
  createCard(input: CardInput): Promise<string>
  moveCard(id: string, stageId: string): Promise<void>
  undoMove(id: string): Promise<void>
  setValue(cardId: string, fieldId: string, value: string): Promise<void>
  deleteCard(id: string): Promise<void>
  restoreCard(id: string): Promise<void>
  addCheck(cardId: string, name: string): Promise<void>
  setCheck(id: string, done: boolean): Promise<void>
  deleteCheck(id: string): Promise<Check>
  addLog(cardId: string, kind: LogKind, text: string): Promise<void>
  deleteLog(id: string): Promise<void>
  tasksForCard(cardId: string): Promise<Task[]>
  listPeople(): Promise<Person[]>
  matchPeople(contact: { email?: string; phone?: string }): Promise<Person[]>
  savePerson(id: string, input: PersonInput): Promise<void>
  deletePerson(id: string): Promise<void>
  restorePerson(id: string): Promise<void>
  contact(personId: string, how: 'whatsapp' | 'email' | 'call'): Promise<void>
  setCountryCode(code: string): Promise<void>
  csvOpen(): Promise<CsvFile | null>
  csvImport(plan: CsvPlan): Promise<CsvResult>
  csvExport(pipelineId: string): Promise<string | null>
  mailAccounts(): Promise<MailAccount[]>
  connectMail(input: AccountInput): Promise<void>
  updateMailAccount(id: string, patch: { name?: string; signature?: string; style?: string }): Promise<void>
  removeMailAccount(id: string): Promise<void>
  syncMail(): Promise<void>
  mailCounts(): Promise<MailCounts>
  listMail(filter: { box: MailBox; labelId?: string | null; accountId?: string | null; email?: string }): Promise<ThreadRow[]>
  getThread(id: string): Promise<ThreadDetail | null>
  openThread(id: string): Promise<void>
  archiveThread(id: string): Promise<void>
  unarchiveThread(id: string): Promise<void>
  setHandled(id: string, done: boolean): Promise<void>
  setMailLabel(id: string, labelId: string | null): Promise<void>
  summarise(id: string): Promise<void>
  aiDraft(id: string, wish: string): Promise<string>
  saveDraft(draft: Draft): Promise<void>
  newDraft(): Promise<Draft | null>
  deleteDraft(threadId: string | null): Promise<void>
  pickFiles(): Promise<PickedFile[]>
  sendMail(mail: Outgoing): Promise<void>
  saveFile(emailId: string, part: string): Promise<string | null>
  mailLabels(): Promise<MailLabel[]>
  saveMailLabel(label: Omit<MailLabel, 'id'> & { id?: string }): Promise<void>
  deleteMailLabel(id: string): Promise<void>
  mailTemplates(): Promise<MailTemplate[]>
  saveMailTemplate(t: Omit<MailTemplate, 'id'> & { id?: string }): Promise<void>
  deleteMailTemplate(id: string): Promise<void>
  aiStatus(): Promise<AiStatus>
  setAiModel(setting: string): Promise<void>
  calendarSetup(): Promise<CalendarSetup>
  chooseGoogleClient(): Promise<boolean>
  connectGoogle(): Promise<void>
  cancelGoogle(): Promise<void>
  disconnectGoogle(id: string): Promise<void>
  syncCalendar(): Promise<void>
  setCalendar(id: string, patch: { shown?: boolean; isDefault?: boolean }): Promise<void>
  listEvents(from: string, to: string): Promise<CalEvent[]>
  getMeeting(id: string): Promise<MeetingDetail | null>
  eventsForPerson(id: string): Promise<CalEvent[]>
  saveEvent(event: EventInput): Promise<string>
  deleteEvent(id: string, scope: 'one' | 'all', notify: boolean): Promise<void>
  restoreEvent(id: string, scope: 'one' | 'all'): Promise<void>
  respondEvent(id: string, answer: Rsvp): Promise<void>
  saveMeetingNotes(id: string, notes: string): Promise<void>
  suggestSteps(notes: string): Promise<string[]>
  freeTimes(o: { minutes: number; from: string; days: number }): Promise<FreeDay[]>
  conflicts(start: string, end: string, except: string | null): Promise<string[]>
  getHours(): Promise<Hours>
  setHours(hours: Hours): Promise<void>
  newsSetup(): Promise<NewsSetup>
  addNewsStarters(urls: string[]): Promise<void>
  addNewsSource(address: string): Promise<string>
  setNewsSource(id: string, patch: { name?: string; enabled?: boolean }): Promise<void>
  removeNewsSource(id: string): Promise<void>
  setNewsPrefs(prefs: NewsPrefs): Promise<void>
  syncNews(): Promise<void>
  listNews(filter: { box: NewsBox; sourceId?: string | null }): Promise<NewsItem[]>
  readNews(id: string): Promise<void>
  saveNews(id: string, on: boolean): Promise<void>
  hideNews(id: string, on: boolean): Promise<void>
  summariseNews(id: string): Promise<void>
  learning(): Promise<LearningHome>
  getTopic(id: string): Promise<TopicDetail | null>
  saveTopic(topic: TopicInput): Promise<string>
  deleteTopic(id: string): Promise<void>
  restoreTopic(id: string): Promise<void>
  addResource(topicId: string, r: { title: string; url: string }): Promise<string>
  setResource(id: string, done: boolean): Promise<void>
  deleteResource(id: string): Promise<void>
  saveRecall(card: { id?: string; topicId: string; front: string; back: string }): Promise<string>
  deleteRecall(id: string): Promise<void>
  recallQueue(): Promise<Recall[]>
  gradeRecall(id: string, grade: Grade): Promise<void>
  suggestRecall(topicId: string): Promise<{ front: string; back: string }[]>
  startStudy(topicId: string): Promise<void>
  cancelStudy(): Promise<void>
  logStudy(topicId: string, s: { minutes: number; note: string; day?: string }): Promise<string>
  deleteStudy(id: string): Promise<void>
  getDay(): Promise<DayData>
  saveDay(day: string, patch: DayPatch): Promise<void>
  getDayTimes(): Promise<DayTimes>
  setDayTimes(times: DayTimes): Promise<void>
  contentSetup(): Promise<ContentSetup>
  saveContentStage(stage: { id?: string; name: string; done: boolean }): Promise<void>
  orderContentStages(ids: string[]): Promise<void>
  deleteContentStage(id: string, moveTo: string | null): Promise<void>
  setContentPrefs(prefs: ContentPrefs): Promise<void>
  listContent(): Promise<ContentItem[]>
  getContent(id: string): Promise<ContentDetail | null>
  saveContent(item: ContentInput): Promise<string>
  deleteContent(id: string): Promise<void>
  restoreContent(id: string): Promise<void>
  savePost(post: PostInput): Promise<string>
  deletePost(id: string): Promise<void>
  publishPost(id: string, on: boolean, backTo?: string | null): Promise<string | null>
  listPosts(from: string, to: string): Promise<Post[]>
  postResults(): Promise<Post[]>
  contentFiles(): Promise<ContentFile[]>
  addContentLink(itemId: string, link: { title: string; url: string }): Promise<void>
  addContentFiles(itemId: string): Promise<number>
  showContentFile(id: string): Promise<void>
  deleteContentFile(id: string): Promise<void>
  listSnippets(): Promise<Snippet[]>
  saveSnippet(s: { id?: string; kind: string; text: string }): Promise<string>
  deleteSnippet(id: string): Promise<void>
  brainstorm(about: string): Promise<{ title: string; angle: string }[]>
  writeContent(id: string, o: { what: Writing; platform?: string; wish?: string }): Promise<string[]>
  setChannel(address: string | null): Promise<void>
  syncChannel(): Promise<void>
  listVideos(): Promise<Video[]>
  addVideo(id: string): Promise<string>
  assistant(): Promise<AssistantHome>
  askAssistant(text: string): Promise<Message>
  stopAssistant(): Promise<void>
  answerAct(messageId: string, index: number, what: 'confirm' | 'decline' | 'undo'): Promise<void>
  clearAssistant(): Promise<void>
  agent(): Promise<AgentHome>
  planDay(): Promise<Message>
  /** Carries out a suggestion. */
  takeSuggestion(key: string): Promise<Message>
  hushSuggestion(key: string, days: number): Promise<void>
  saveMemory(memory: { id?: string; text: string }): Promise<void>
  deleteMemory(id: string): Promise<void>
  saveGoal(goal: { id?: string; title: string; deadline: string | null }): Promise<void>
  finishGoal(id: string, done: boolean): Promise<void>
  deleteGoal(id: string): Promise<void>
  removeBlock(id: string): Promise<void>
  setPlanNotices(on: boolean): Promise<void>
  saveRoutine(routine: { id?: string; name: string; steps: Step[] }): Promise<string>
  deleteRoutine(id: string): Promise<void>
  savePlace(place: { id?: string; name: string; url?: string }): Promise<void>
  /** Lets the user choose files or folders, which then get a name that can be said. */
  addPlaceFiles(): Promise<number>
  deletePlace(id: string): Promise<void>
  automations(): Promise<AutomationHome>
  /** existing: also act on what matches right now, not only on what happens from here on. */
  saveRule(rule: RuleInput, existing: boolean): Promise<string>
  setRuleOn(id: string, on: boolean): Promise<void>
  deleteRule(id: string): Promise<void>
  previewRule(rule: RuleInput): Promise<Match>
  /** Returns what could not be undone, or nothing. */
  undoActivity(id: string): Promise<string>
  setup(): Promise<SetupState>
  saveSetup(step: SetupStep, done: boolean): Promise<void>
  setAtLogin(on: boolean): Promise<void>
  setHidden(pages: Page[]): Promise<void>
  /** Shows the system's question about the microphone, or opens the system settings when it was refused before. */
  allowMic(): Promise<void>
  testNotification(): Promise<void>
  openNotificationSettings(): Promise<void>
  localAi(): Promise<LocalAi>
  startOllama(): Promise<void>
  downloadModel(name: string): Promise<void>
  cancelModel(): Promise<void>
  voiceSetup(): Promise<VoiceSetup>
  setVoice(prefs: Partial<VoicePrefs>): Promise<void>
  downloadVoice(id: string): Promise<void>
  cancelVoice(): Promise<void>
  deleteVoice(id: string): Promise<void>
  /** Asks the system for the microphone and loads the speech model. */
  readyToListen(): Promise<boolean>
  /** woken: the name was said first, and is taken off again. */
  hear(pcm: ArrayBuffer, woken?: boolean): Promise<string>
  /** Whether a piece of sound is speech, and whether the name was said in it. speech is null without the listening models. */
  earPiece(stream: string, pcm: ArrayBuffer, wake: boolean): Promise<{ speech: boolean | null; woke: boolean }>
  earDone(stream: string): Promise<void>
  /** The name was heard. Shows the talk window, unless it was someone else's voice. */
  woke(pcm: ArrayBuffer): Promise<{ ok: boolean; chime: boolean }>
  isMe(pcm: ArrayBuffer): Promise<boolean>
  /** Whether a video or call is on, so that nothing is read aloud. */
  quietNow(): Promise<boolean>
  downloadEar(): Promise<void>
  cancelEar(): Promise<void>
  deleteEar(): Promise<void>
  teachVoice(pcm: ArrayBuffer, first: boolean): Promise<number>
  saveVoice(): Promise<void>
  forgetVoice(): Promise<void>
  /** The first second of a sentence, to find its language while the rest is spoken. */
  hearStart(pcm: ArrayBuffer): Promise<void>
  /** One sentence in the natural voice, or null when the computer's own voice has to read it. */
  saySentence(text: string): Promise<{ audio: ArrayBuffer; rate: number } | null>
  downloadNatural(): Promise<void>
  cancelNatural(): Promise<void>
  deleteNatural(): Promise<void>
  openTalk(): Promise<void>
  closeTalk(): Promise<void>
  /** Shows an item in the main window. */
  openRef(ref: Ref): Promise<void>
  search(query: string): Promise<SearchHit[]>
  addSample(): Promise<void>
  removeSample(): Promise<void>
  info(): Promise<AppInfo>
  backup(password: string): Promise<string | null>
  restore(password: string): Promise<boolean>
  exportJson(): Promise<string | null>
  deleteAll(): Promise<void>
}

export const API_METHODS = [
  'today', 'listTasks', 'getTask', 'tasksForNote', 'createTask', 'updateTask', 'setTaskDone', 'deleteTask', 'restoreTask',
  'listNotes', 'getNote', 'createNote', 'updateNote', 'deleteNote', 'restoreNote',
  'listAreas', 'saveArea', 'deleteArea', 'search',
  'listPipelines', 'createPipeline', 'updatePipeline', 'deletePipeline', 'restorePipeline', 'saveStage', 'deleteStage', 'saveField', 'deleteField', 'reorder',
  'listCards', 'getCard', 'createCard', 'moveCard', 'undoMove', 'setValue', 'deleteCard', 'restoreCard', 'addCheck', 'setCheck', 'deleteCheck', 'addLog', 'deleteLog', 'tasksForCard',
  'listPeople', 'matchPeople', 'savePerson', 'deletePerson', 'restorePerson', 'contact', 'setCountryCode', 'csvOpen', 'csvImport', 'csvExport',
  'calendarSetup', 'chooseGoogleClient', 'connectGoogle', 'cancelGoogle', 'disconnectGoogle', 'syncCalendar', 'setCalendar', 'listEvents', 'getMeeting', 'eventsForPerson', 'saveEvent', 'deleteEvent', 'restoreEvent', 'respondEvent', 'saveMeetingNotes',
  'suggestSteps', 'freeTimes', 'conflicts', 'getHours', 'setHours',
  'mailAccounts', 'connectMail', 'updateMailAccount', 'removeMailAccount', 'syncMail', 'mailCounts', 'listMail', 'getThread', 'openThread', 'archiveThread', 'unarchiveThread', 'setHandled', 'setMailLabel',
  'summarise', 'aiDraft', 'saveDraft', 'newDraft', 'deleteDraft', 'pickFiles', 'sendMail', 'saveFile', 'mailLabels', 'saveMailLabel', 'deleteMailLabel', 'mailTemplates', 'saveMailTemplate', 'deleteMailTemplate', 'aiStatus', 'setAiModel', 'addSample', 'removeSample',
  'newsSetup', 'addNewsStarters', 'addNewsSource', 'setNewsSource', 'removeNewsSource', 'setNewsPrefs', 'syncNews', 'listNews', 'readNews', 'saveNews', 'hideNews', 'summariseNews', 'learning', 'getTopic', 'saveTopic', 'deleteTopic', 'restoreTopic', 'addResource', 'setResource', 'deleteResource', 'saveRecall', 'deleteRecall', 'recallQueue', 'gradeRecall', 'suggestRecall', 'startStudy', 'cancelStudy', 'logStudy', 'deleteStudy', 'getDay', 'saveDay', 'getDayTimes', 'setDayTimes',
  'contentSetup', 'saveContentStage', 'orderContentStages', 'deleteContentStage', 'setContentPrefs', 'listContent', 'getContent', 'saveContent', 'deleteContent', 'restoreContent', 'savePost', 'deletePost', 'publishPost', 'listPosts', 'postResults', 'contentFiles', 'addContentLink', 'addContentFiles', 'showContentFile', 'deleteContentFile', 'listSnippets', 'saveSnippet', 'deleteSnippet', 'brainstorm', 'writeContent', 'setChannel', 'syncChannel', 'listVideos', 'addVideo',
  'setup', 'saveSetup', 'setAtLogin', 'setHidden', 'allowMic', 'testNotification', 'openNotificationSettings', 'localAi', 'startOllama', 'downloadModel', 'cancelModel',
  'automations', 'saveRule', 'setRuleOn', 'deleteRule', 'previewRule', 'undoActivity',
  'assistant', 'askAssistant', 'stopAssistant', 'answerAct', 'clearAssistant', 'agent', 'planDay', 'takeSuggestion', 'hushSuggestion', 'saveMemory', 'deleteMemory', 'saveGoal', 'finishGoal', 'deleteGoal', 'removeBlock', 'setPlanNotices', 'saveRoutine', 'deleteRoutine', 'savePlace', 'addPlaceFiles', 'deletePlace', 'voiceSetup', 'setVoice', 'downloadVoice', 'cancelVoice', 'deleteVoice', 'readyToListen', 'hear', 'hearStart', 'earPiece', 'earDone', 'woke', 'isMe', 'quietNow', 'downloadEar', 'cancelEar', 'deleteEar', 'teachVoice', 'saveVoice', 'forgetVoice', 'saySentence', 'downloadNatural', 'cancelNatural', 'deleteNatural', 'openTalk', 'closeTalk', 'openRef',
  'info', 'backup', 'restore', 'exportJson', 'deleteAll'
] as const satisfies readonly (keyof Api)[]

export type Bridge = Api & {
  onChanged(fn: () => void): () => void
  onOpenTask(fn: (id: string) => void): () => void
  onOpenEvent(fn: (id: string) => void): () => void
  onOpenEmail(fn: (id: string) => void): () => void
  onOpenContent(fn: (id: string) => void): () => void
  onGo(fn: (go: Go) => void): () => void
  onTalk(fn: () => void): () => void
  /** The answer so far, while the AI is still writing it. */
  onAnswer(fn: (soFar: string) => void): () => void
  onCommand(fn: (name: string) => void): () => void
  /** A problem with work that goes on in the background, such as a download. */
  onError(fn: (message: string) => void): () => void
}
