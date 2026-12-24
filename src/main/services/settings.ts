import type { CloudState } from '@shared/cloud'
import type { Db } from '../db/open'
import { CORNERS, LANGUAGES, LOOKS, SHORTCUTS, distance, readWhen, type Go, type Routine, type VoicePrefs } from '@shared/assistant'
import { ACTIONS, ANYONE, TRIGGERS, canDo, describe, hasDays, type Do, type RuleInput } from '@shared/automations'
import { KINDS, readHours, readTime, sayHours } from '@shared/config'
import { FIELD_TYPES, TEMPLATES, type Field, type Pipeline, type Stage } from '@shared/crm'
import { timeLabel } from '@shared/dates'
import type { TopicStatus } from '@shared/learning'
import { PAGES, type Page } from '@shared/setup'
import { HUMOUR, STYLES } from '@shared/companion'
import { SPEEDS, VOICES } from '@shared/speaking'
import { PATIENCE } from '@shared/wake'
import { town } from '@shared/everyday'
import type { Agent } from './agent'
import type { Automations } from './automations'
import type { CalendarService } from './calendar'
import type { CalendarStore } from './calendar-store'
import { changes, picture, revert, type Change } from './config-undo'
import type { Content } from './content'
import type { Crm } from './crm'
import type { Day } from './day'
import { LIVELY } from '@shared/habits'
import type { Habits } from './habits'
import { CURRENCIES } from '@shared/money'
import { MAIL_DAYS } from '@shared/mail'
import { POWERS } from '@shared/power'
import type { Money } from './money'
import type { Learning } from './learning'
import type { MailStore } from './mail-store'
import type { News } from './news'
import type { Store } from './store'

/** What only the running app can do. */
export interface Host {
  voice(): VoicePrefs; setVoice(p: Partial<VoicePrefs>): void; knowsMe(): boolean; earReady(): boolean
  speech(): [id: string, name: string][]
  atLogin(): boolean | null; setAtLogin(on: boolean): void; power(): string; setPower(p: string): void; setMailPrefs(p: { days?: number; tasks?: boolean }): void; hidden(): Page[]; setHidden(p: Page[]): void
  phone?: { page(): boolean; setPage(on: boolean): Promise<void>; tasks(): boolean; setTasks(on: boolean): Promise<void> }
  models(): Promise<string[]>
  cloud?: { state(): CloudState; set(x: { on?: boolean; uses?: CloudState['uses'] }): Promise<void> }
  /** Things to start, such as a download. */
  start(what: Task): void | Promise<void>
  /** After an undo has changed stored settings directly. */
  refresh(): void
}
export type Task = 'ear' | 'natural' | 'speech' | 'ollama' | 'ai' | 'mail' | 'calendar' | 'news' | 'channel' | 'notification'
export interface SettingsParts {
  store: Store; crm: Crm; mailStore: MailStore; calStore: CalendarStore; calendar: CalendarService; news: News; content: Content; learning: Learning; money: Money; day: Day; agent: Agent; habits?: Habits; rules: Automations; host: Host
  routines(): Routine[]; removeRoutine(id: string): void; saveRoutine(r: Omit<Routine, 'id'> & { id?: string }): string
  places(): { id: string; name: string; url: string; isFile: boolean }[]; removePlace(id: string): void; savePlace(p: { id?: string; name: string; url?: string }): void
}
export interface ConfigPlan { args?: Record<string, unknown>; ask: string; said: string; ask_first?: boolean; run(): Promise<{ undo?: { do: 'config'; args: unknown[] }; go?: Go; note?: string } | void> }
/** Nothing in the app has this name, so the request may have been about something else. */
export class NotASetting extends Error {}

interface Setting {
  name: string; also?: string[]; group: string
  /** Which functions of the app this replaces. Checked by a test, so that no setting is left without a voice. */
  api: string
  /** The present value in words. */
  now(): string
  /** Reads what was said. Returns the new value in words and how to set it, or throws with what is possible. */
  read(v: string): { to: string; set(): void | Promise<void>; go?: Go } | Promise<{ to: string; set(): void | Promise<void>; go?: Go }>
  can: string
  /** Asks first, because this would be unpleasant if it was misheard. */
  careful?: (to: string) => boolean
  /** The whole sentence, when "Set X to Y" would sound wrong. */
  say?: (to: string) => [ask: string, done: string]
  /** Kept outside the database, so undo needs the old value. */
  outside?: boolean
  tables?: string[]
}

const PAGE_NAMES: Record<Page, string> = { assistant: 'Assistant', tasks: 'Tasks', notes: 'Notes', people: 'People', mail: 'Email', calendar: 'Calendar', content: 'Content', news: 'News', learning: 'Learning', projects: 'Projects', money: 'Money', automations: 'Automations' }
const PAGE_ALSO: Partial<Record<Page, string[]>> = { mail: ['mail', 'inbox'], people: ['contacts', 'pipelines'], learning: ['study', 'courses'], projects: ['project'], money: ['finance', 'finances', 'expenses', 'finance tracker'], automations: ['rules'], content: ['video', 'videos'], assistant: ['chat'] }
const COLORS: Record<string, string> = { blue: '#3b82f6', green: '#22a06b', red: '#e5484d', orange: '#f08c2e', yellow: '#e2b203', purple: '#8b5cf6', pink: '#e45c9c', grey: '#7d8590', gray: '#7d8590', teal: '#14a3a8', brown: '#a0694b', black: '#33383f' }
const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']
const TENS: Record<string, number> = { thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90 }
const FILL = new Set('the a an my your our of for to in on at is are and or be do i you me it with when setting settings option page tab menu please'.split(' '))
const plain = (s: string) => s.toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}\p{M}' ]+/gu, ' ').replace(/\s+/g, ' ').trim()
const stem = (w: string) => w.replace(/'s$/, '').replace(/(?<=\w{3})(?:ing|es|s)$/, '')
const wordsOf = (s: string) => { const all = plain(s).split(' ').map(stem).filter(Boolean), l = all.filter((w) => !FILL.has(w)); return l.length ? l : all }
const close = (a: string, b: string) => a === b || (a.length > 3 && b.length > 3 && distance(a, b) <= (Math.min(a.length, b.length) > 6 ? 2 : 1))
const list = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] ?? 'nothing')
const q = (s: string) => `"${s.length > 90 ? `${s.slice(0, 88)}…` : s}"`
/** The whole number in a sentence, also as a word. */
export function readNumber(v: string): number | null {
  const s = plain(v), d = s.match(/\d+/)
  if (d) return Number(d[0])
  for (const w of s.split(' ')) { const i = NUMBERS.indexOf(w); if (i >= 0) return i; if (TENS[w]) return TENS[w]! + Math.max(0, NUMBERS.indexOf(s.split(' ')[s.split(' ').indexOf(w) + 1] ?? '')) }
  return /\b(a|an)\b/.test(s) ? 1 : null
}
const minutesIn = (v: string) => { const n = /\bhalf an? hour\b/i.test(v) ? 30 : readNumber(v); return n === null ? null : /\bhours?\b/i.test(v) && !/half an? hour/i.test(v) ? n * 60 + (/\band a half\b/i.test(v) ? 30 : 0) : n }
const daysIn = (v: string) => { const n = readNumber(v); return n === null ? null : /\bweeks?\b/i.test(v) ? n * 7 : n }
const OFF = /^(?:off|no|none|never|false|stop|disable[d]?|nothing|empty|clear|remove|nobody|no limit|unlimited)$/i

/** Every setting of the app under a name that can be said. The screens and the voice change the same things in the same way. */
export class Settings {
  constructor(private db: Db, private p: SettingsParts, private now: () => Date = () => new Date()) {}

  private flip(name: string, group: string, api: string, get: () => boolean, set: (on: boolean) => void | Promise<void>, o: Partial<Setting> = {}): Setting {
    return { name, group, api, now: () => (get() ? 'on' : 'off'), can: 'on or off', ...o, read: (v) => {
      const s = plain(v), on = /^(?:on|yes|true|enabled?|show|start|sure|1|always)$/.test(s) ? true : OFF.test(s) || /^(?:hide|0|not)$/.test(s) ? false : null
      if (on === null) throw new Error(`Should ${name} be on or off?`)
      return { to: on ? 'on' : 'off', set: () => set(on) }
    } }
  }
  private pick<T>(name: string, group: string, api: string, options: () => [T, string][], get: () => T, set: (v: T) => void | Promise<void>, o: Partial<Setting> & { words?: [RegExp, T][] } = {}): Setting {
    const { words, ...rest } = o, label = (v: T) => options().find((x) => x[0] === v)?.[1] ?? String(v)
    return { name, group, api, now: () => label(get()), can: list(options().map((x) => x[1])), ...rest, read: (v) => {
      const all = options(), said = words?.find(([r]) => r.test(v))?.[1], hit = said !== undefined ? all.find((x) => x[0] === said) : this.best(v, all, (x) => [x[1], String(x[0])])
      if (!hit) throw new Error(`You can choose ${list(all.map((x) => x[1]))}.`)
      return { to: hit[1], set: () => set(hit[0]) }
    } }
  }
  private count(name: string, group: string, api: string, unit: string, range: [number, number], get: () => number | null, set: (n: number | null) => void | Promise<void>, o: Partial<Setting> & { none?: string } = {}): Setting {
    const { none, ...rest } = o, read = unit === 'minutes' ? minutesIn : unit === 'days' ? daysIn : readNumber, say = (n: number | null) => (n === null ? none! : `${n} ${n === 1 ? unit.replace(/s$/, '') : unit}`)
    return { name, group, api, now: () => say(get()), can: `${range[0]} to ${range[1]} ${unit}${none ? `, or ${none}` : ''}`, ...rest, read: (v) => {
      const n = none && OFF.test(plain(v)) ? null : OFF.test(plain(v)) && range[0] === 0 ? 0 : read(v)
      if (n === null && !(none && OFF.test(plain(v)))) throw new Error(`How many ${unit}? It can be ${range[0]} to ${range[1]}.`)
      if (n !== null && (n < range[0] || n > range[1])) throw new Error(`${name} can be ${range[0]} to ${range[1]} ${unit}.`)
      return { to: say(n), set: () => set(n) }
    } }
  }
  private words(name: string, group: string, api: string, get: () => string, set: (v: string) => void | Promise<void>, o: Partial<Setting> = {}): Setting {
    return { name, group, api, now: () => get().trim() || 'empty', can: 'any text', ...o, read: (v) => {
      const t = /^(?:nothing|empty|clear)$/i.test(v.trim()) ? '' : v.trim().replace(/\s*\bnew line\b[,.]?\s*/gi, '\n')
      return { to: t ? q(t) : 'empty', set: () => set(t) }
    } }
  }
  private act(name: string, group: string, api: string, what: Task, done: string, o: Partial<Setting> = {}): Setting {
    return { name, group, api, now: () => '', can: 'say it to start it', ...o, read: () => ({ to: '', set: () => this.p.host.start(what) }), say: () => [name.charAt(0).toUpperCase() + name.slice(1), done], outside: true }
  }

  all(): Setting[] {
    const p = this.p, h = p.host, v = () => h.voice(), out: Setting[] = [], hours = () => p.calStore.hours()
    const voice = (patch: Partial<VoicePrefs>) => h.setVoice(patch)
    // Voice
    out.push(
      this.flip('listen for your name', 'Voice', 'setVoice', () => v().wake, (on) => { if (on && !h.earReady()) throw new Error('The listening models are needed for that. Say "download the listening models"'); voice({ wake: on, ...(on && { pausedUntil: '' }) }) }, { also: ['listening for my name', 'wake word', 'always listening', 'always active voice'] }),
      { name: 'pause listening', also: ['listening pause'], group: 'Voice', api: 'setVoice', can: 'for example "1 hour" or "until 6 pm"', now: () => (v().pausedUntil && Date.parse(v().pausedUntil) > this.now().getTime() ? `until ${timeLabel(clock(new Date(v().pausedUntil)))}` : 'off'),
        read: (s) => {
          if (OFF.test(plain(s))) return { to: 'off', set: () => voice({ pausedUntil: '' }) }
          const m = /\b(min|minutes?|hours?)\b/i.test(s) ? minutesIn(s) : null, w = m ? null : readTime(s.replace(/^until /i, ''), this.now()), d = m || w ? null : readWhen(s, this.now())
          const until = m ? new Date(this.now().getTime() + m * 60_000) : w ? at(this.now(), w) : d ? new Date(`${d.day}T${d.time ?? '08:00'}`) : null
          if (!until || until <= this.now()) throw new Error('For how long? For example one hour, or until 6 pm.')
          const same = until.toDateString() === this.now().toDateString(), to = `${same ? '' : `${until.toLocaleDateString('en-GB', { weekday: 'long' })} at `}${timeLabel(clock(until))}`
          return { to, set: () => voice({ pausedUntil: until.toISOString() }) }
        }, say: (to) => (to === 'off' ? ['Listen again', `Listening for "Hey ${v().wakeName}" again`] : [`Pause listening until ${to}`, `I stop listening until ${to}`]) },
      this.words('your name', 'Voice', 'setVoice', () => v().wakeName, (s) => voice({ wakeName: s, ...(h.earReady() && { wake: true, pausedUntil: '' }) }), { also: ['wake name', 'assistant name', 'name of the assistant', 'name you listen to'], can: 'one or two words in English letters', say: (to) => [`Change my name to ${to.replaceAll('"', '')}`, h.earReady() ? `My name is ${to.replaceAll('"', '')} now. Just say ${to.replaceAll('"', '')} and what you need` : `Say "Hey ${to.replaceAll('"', '')}" from now on`] }),
      this.flip('online look-up', 'Voice', 'saveCompanion', () => !!p.mailStore.setting('online', ''), (on) => p.mailStore.setSetting('online', on ? 'yes' : ''), { also: ['weather', 'weather and exchange rates', 'look things up online'], careful: (to) => to === 'on' }),
      this.pick('character', 'Voice', 'saveCompanion', () => STYLES.map((s): [string, string] => [s[0], s[1]]), () => p.mailStore.setting('style', 'plain'), (x) => p.mailStore.setSetting('style', x), { also: ['personality', 'your character', 'way you talk', 'style'], words: [[/butler|formal|polite/i, 'butler'], [/friend|cheer|buddy|casual|relaxed/i, 'buddy'], [/short|dry|brief/i, 'dry'], [/clear|normal|standard|plain/i, 'plain']] }),
      this.pick('humour', 'Voice', 'saveCompanion', () => HUMOUR.map((s): [string, string] => [s[0], s[1]]), () => p.mailStore.setting('humour', 'none'), (x) => p.mailStore.setSetting('humour', x), { also: ['humor', 'jokes'], words: [[/\b(?:no|none|off|never)\b/i, 'none'], [/lot|more|very|full/i, 'lots'], [/some|little|bit|on\b/i, 'some']] }),
      this.words('what you call me', 'Voice', 'saveCompanion', () => p.mailStore.setting('call_me', ''), (x) => p.mailStore.setSetting('call_me', x.replace(/[^\p{L}\p{M} .'-]/gu, '').slice(0, 30)), { also: ['my name', 'how you address me'], can: 'a name or a word such as Boss' }),
      this.count('break after', 'Voice', 'saveCompanion', 'minutes', [30, 240], () => Number(p.mailStore.setting('break_after', '120')) || null, (n) => p.mailStore.setSetting('break_after', String(n ?? 0)), { none: 'never', also: ['suggest breaks', 'break reminder', 'breaks', 'remind me to take breaks'] }),
      this.pick('hints', 'Voice', 'saveCompanion', () => LIVELY.map((l): [string, string] => [l[0], l[1]]), () => p.mailStore.setting('hints', 'normal'), (x) => p.mailStore.setSetting('hints', x), { also: ['how often you speak up', 'hints by itself', 'own suggestions', 'tips'], words: [[/\b(?:off|never|none|no)\b/i, 'off'], [/\b(?:quiet|urgent|less|fewer|rarely)\b/i, 'quiet'], [/\b(?:lively|often|more|many)\b/i, 'lively'], [/\b(?:normal|usual|now and then|on)\b/i, 'normal']] }),
      this.flip('learn my habits', 'Voice', 'setHabitsOn', () => p.mailStore.setting('learn_habits', 'on') === 'on', (on) => p.habits?.setOn(on), { also: ['learn how i work', 'habit learning', 'learning from my work'], careful: (to) => to === 'off' }),
      this.flip('web answers', 'Voice', 'saveCompanion', () => !!p.mailStore.setting('web_answers', ''), (on) => p.mailStore.setSetting('web_answers', on ? 'yes' : ''), { also: ['answers from the web', 'web research', 'reading web pages'], careful: (to) => to === 'on' }),
      { name: 'my city', also: ['city for the weather', 'weather city', 'where i live'], group: 'Voice', api: 'setVoice', can: 'the name of a larger city', now: () => p.mailStore.setting('city', '') || 'from the time zone of the computer', read: (s) => { if (OFF.test(plain(s))) return { to: 'the one of the time zone', set: () => p.mailStore.setSetting('city', '') }; const t = town(s.replace(/^in /i, '')); if (!t) throw new Error(`I do not know ${s.trim()} yet. Name a larger city near it.`); return { to: t.name, set: () => p.mailStore.setSetting('city', t.name) } } },
      this.pick('currency', 'Money', 'setCurrency', () => CURRENCIES.map((c): [string, string] => [c[0], c[1]]), () => p.money.currency(), (x) => p.money.setCurrency(x), { also: ['my currency', 'money currency', 'currency for expenses'], words: CURRENCIES.map((c): [RegExp, string] => [new RegExp(`\\b(?:${c[0]}|${c[2].replace(/s$/, '')}s?)\\b`, 'i'), c[0]]).sort((a, b) => b[0].source.length - a[0].source.length) }),
      this.flip('only react to my voice', 'Voice', 'setVoice', () => v().mine, (on) => voice({ mine: on }), { also: ['voice check', 'my voice only', 'recognise my voice'], careful: (to) => to === 'off' }),
      this.flip('listen only when plugged in', 'Voice', 'setVoice', () => v().pluggedOnly, (on) => voice({ pluggedOnly: on }), { also: ['save battery', 'only when charging'] }),
      this.pick('talk window', 'Voice', 'setVoice', () => LOOKS, () => v().look, (x) => voice({ look: x as VoicePrefs['look'] }), { also: ['size of the talk window', 'talk window size', 'voice window', 'small window', 'talking window'], words: [[/\b(small|smaller|tiny|compact|less|minimi[sz]e)/i, 'small'], [/\b(normal|big|bigger|large|larger|wide|wider)/i, 'normal']] }),
      this.pick('talk window place', 'Voice', 'setVoice', () => CORNERS, () => v().corner, (x) => voice({ corner: x as VoicePrefs['corner'] }), { also: ['place of the talk window', 'position of the talk window', 'corner of the talk window', 'talk window corner', 'talk window position'], words: [[/\btop|above|up\b/i, 'top'], [/\bleft\b/i, 'left'], [/\b(middle|cent(?:er|re))\b/i, 'middle'], [/\bright|bottom\b/i, 'right']] }),
      this.pick('wait when i pause', 'Voice', 'setVoice', () => PATIENCE, () => v().patience, (n) => voice({ patience: n }), { also: ['pause length', 'patience', 'waiting time'], words: [[/\b(long|longer|more|slow)/i, 2.5], [/\b(short|shorter|less|quick)/i, 1], [/normal|usual/i, 1.6]] }),
      this.flip('stay quiet during videos and calls', 'Voice', 'setVoice', () => v().quietInVideo, (on) => voice({ quietInVideo: on }), { also: ['quiet in videos', 'silent during films', 'quiet during movies'] }),
      this.flip('read answers aloud', 'Voice', 'setVoice', () => v().speak, (on) => voice({ speak: on }), { also: ['spoken answers', 'speak answers', 'speech', 'read aloud'] }),
      { ...this.pick('speaking speed', 'Voice', 'setVoice', () => SPEEDS, () => v().speed, (n) => voice({ speed: n }), { also: ['speed', 'voice speed', 'reading speed'] }), read: (s) => {
        const i = SPEEDS.findIndex((x) => x[0] === v().speed), to = /slow/i.test(s) ? Math.max(0, i - 1) : /fastest|maximum/i.test(s) ? SPEEDS.length - 1 : /fast|quick/i.test(s) ? Math.min(SPEEDS.length - 1, i + 1) : /normal|usual/i.test(s) ? 1 : -1
        if (to < 0) throw new Error(`You can choose ${list(SPEEDS.map((x) => x[1]))}.`)
        if (to === i && !/normal|usual/i.test(s)) throw new Error(`This is already the ${to ? 'fastest' : 'slowest'} speed.`)
        return { to: SPEEDS[to]![1].toLowerCase(), set: () => voice({ speed: SPEEDS[to]![0] }) }
      } },
      this.pick('voice', 'Voice', 'setVoice', () => [...VOICES.map((x): [string, string] => [x[0], x[1]]), ['system', "The computer's own voice"]], () => v().voice, (s) => voice({ voice: s }), { also: ['speaking voice', 'voice you use'] }),
      this.flip('listen again after an answer', 'Voice', 'setVoice', () => v().follow, (on) => voice({ follow: on }), { also: ['keep the conversation going', 'follow up', 'follow ups'] }),
      this.flip('keep speech ready', 'Voice', 'setVoice', () => v().ready, (on) => voice({ ready: on }), { also: ['keep models in memory', 'fast start'] }),
      this.pick('talk shortcut', 'Voice', 'setVoice', () => SHORTCUTS.map((s): [string, string] => [s[0], process.platform === 'darwin' ? s[1] : s[2]]), () => v().shortcut, (s) => voice({ shortcut: s }), { also: ['shortcut', 'hotkey', 'keyboard shortcut'], words: [[/\boff|none\b/i, ''], [/shift/i, SHORTCUTS[0]![0]], [/(control|ctrl).*(alt|option)|(alt|option).*(control|ctrl)/i, SHORTCUTS[2]![0]], [/alt|option/i, SHORTCUTS[1]![0]]] }),
      { name: 'languages i speak', also: ['language', 'languages', 'spoken language', 'speech language'], group: 'Voice', api: 'setVoice', can: `one or two of ${LANGUAGES.length} languages, such as English and Bangla`, now: () => list(v().languages.map((l) => LANGUAGES.find((x) => x[0] === l)![1])),
        read: (s) => { const t = s.replace(/\bbengali\b/i, 'Bangla'), l = LANGUAGES.filter((x) => new RegExp(`\\b${x[1]}\\b`, 'i').test(t)); if (!l.length) throw new Error(`Which language? I know ${list(LANGUAGES.map((x) => x[1]))}.`); return { to: list(l.map((x) => x[1])), set: () => voice({ languages: l.map((x) => x[0]) }) } } },
      this.pick('speech recognition', 'Voice', 'setVoice', () => h.speech(), () => v().model, (s) => voice({ model: s }), { also: ['speech model', 'recognition', 'listening quality', 'accuracy'] }),
      this.act('download the listening models', 'Voice', 'downloadEar', 'ear', 'Downloading the listening models', { also: ['download the wake word', 'listening models'], careful: () => true }),
      this.act('download the natural voice', 'Voice', 'downloadNatural', 'natural', 'Downloading the natural voice', { also: ['natural voice'], careful: () => true }),
      this.act('download the speech model', 'Voice', 'downloadVoice', 'speech', 'Downloading the speech model you chose', { careful: () => true }),
      this.act('download the local ai', 'AI', 'downloadModel', 'ai', 'Downloading the recommended local AI', { also: ['download the ai model', 'install the ai'], careful: () => true }),
      this.act('start the local ai', 'AI', 'startOllama', 'ollama', 'Starting the local AI', { also: ['start ollama'] }),
      this.act('check for new email', 'Email', 'syncMail', 'mail', 'Checking your email', { also: ['sync email', 'refresh email', 'check email now'] }),
      this.act('sync the calendar', 'Calendar', 'syncCalendar', 'calendar', 'Checking your calendar', { also: ['refresh calendar', 'update calendar'] }),
      this.act('check for news', 'News', 'syncNews', 'news', 'Looking for new stories', { also: ['refresh news', 'update news', 'sync news'] }),
      this.act('check the youtube channel', 'Content', 'syncChannel', 'channel', 'Checking your channel', { also: ['refresh channel', 'sync channel'] }),
      this.act('test notifications', 'App', 'testNotification', 'notification', 'You should see a notification now', { also: ['test reminders'] }))
    // App
    out.push(this.pick('power use', 'App', 'setPower', () => POWERS.map((x): [string, string] => [x[0], x[1]]), () => h.power(), (x) => h.setPower(x), { also: ['performance', 'speed of the app', 'memory use', 'battery use', 'light mode of the app', 'how much of the computer you use'], words: [[/auto|fit|normal|usual/i, 'auto'], [/light|low|less|little|small|sav/i, 'light'], [/balance|medium|middle/i, 'balanced'], [/full|high|fast|max|more/i, 'full']] }))
    if (h.atLogin() !== null) out.push(this.flip('open at login', 'App', 'setAtLogin', () => !!h.atLogin(), (on) => h.setAtLogin(on), { also: ['start at login', 'start automatically', 'open automatically', 'open when i start my computer'], outside: true }))
    for (const page of PAGES) out.push(this.flip(`${PAGE_NAMES[page].toLowerCase()} page`, 'Menu', 'setHidden', () => !h.hidden().includes(page), (on) => h.setHidden(on ? h.hidden().filter((x) => x !== page) : [...h.hidden(), page]), {
      also: [...[PAGE_NAMES[page], ...(PAGE_ALSO[page] ?? [])].map((n) => `${n} in the menu`), ...(PAGE_ALSO[page] ?? []).map((n) => `${n} page`)], say: (to) => (to === 'on' ? [`Show ${PAGE_NAMES[page]} in the menu`, `${PAGE_NAMES[page]} is in the menu again`] : [`Hide ${PAGE_NAMES[page]} from the menu`, `${PAGE_NAMES[page]} is hidden from the menu. Nothing in it is deleted`]) }))
    for (const [which, label, also] of [['morning', 'morning plan reminder', ['morning reminder', 'morning plan', 'plan my day reminder', 'morning time']], ['evening', 'evening review reminder', ['evening reminder', 'evening review', 'review reminder', 'evening time']]] as const) out.push({
      name: label, also: [...also], group: 'Reminders', api: 'setDayTimes', can: 'a time, or off', now: () => { const t = p.day.times()[which]; return t ? timeLabel(t) : 'off' },
      read: (s) => {
        const put = (t: string | null) => () => p.day.setTimes({ ...p.day.times(), [which]: t })
        if (OFF.test(plain(s))) return { to: 'off', set: put(null) }
        if (/^on$/i.test(plain(s))) return { to: timeLabel(which === 'morning' ? '08:30' : '18:00'), set: put(which === 'morning' ? '08:30' : '18:00') }
        let t = readTime(s, this.now())
        if (t && which === 'evening' && t < '12:00' && !/\b[ap]\.?m\b|morning/i.test(s)) t = `${Number(t.slice(0, 2)) + 12}:${t.slice(3)}`
        if (!t) throw new Error('At what time? For example half past 8, or off.')
        return { to: timeLabel(t), set: put(t) }
      } })
    out.push({
      name: 'spoken briefing', also: ['daily briefing', 'morning briefing', 'briefing time', 'read my briefing'], group: 'Reminders', api: 'setBriefing', can: 'a time, or off', now: () => { const t = p.day.briefingAt(); return t ? timeLabel(t) : 'off' },
      read: (s) => {
        if (OFF.test(plain(s))) return { to: 'off', set: () => p.day.setBriefingAt(null) }
        const t = /^on$/i.test(plain(s)) ? '08:30' : readTime(s, this.now())
        if (!t) throw new Error('At what time? For example 8:30, or off.')
        return { to: timeLabel(t), set: () => p.day.setBriefingAt(t) }
      } })
    if (h.phone) out.push(
      this.flip('phone page', 'Phone', 'setPhonePage', () => h.phone!.page(), (on) => h.phone!.setPage(on), { also: ['page for my phone', 'phone in the same wifi'], outside: true, careful: (to) => to === 'on' }),
      this.flip('reminders on my phone', 'Phone', 'setPhoneTasks', () => h.phone!.tasks(), (on) => h.phone!.setTasks(on), { also: ['apple reminders', 'tasks on my phone', 'phone reminders', 'iphone reminders'], outside: true, careful: (to) => to === 'on' }))
    out.push(this.flip('plan notices', 'Reminders', 'setPlanNotices', () => p.agent.tells(), (on) => p.agent.setTells(on), { also: ['tell me what is next', 'planning notifications', 'plan notifications'] }))
    // Calendar
    out.push(
      { name: 'work hours', also: ['working hours', 'office hours', 'business hours', 'days i work'], group: 'Calendar', api: 'setHours', can: 'for example "10 to 7, not on Friday"', now: () => sayHours(hours()), read: (s) => { const n = readHours(s, hours()); if (!n) throw new Error('Say it like this: 10 to 7, not on Friday.'); return { to: sayHours(n), set: () => p.calStore.setHours(n) } } },
      this.count('time between meetings', 'Calendar', 'setHours', 'minutes', [0, 120], () => hours().buffer, (n) => p.calStore.setHours({ ...hours(), buffer: n! }), { also: ['buffer', 'break between meetings', 'gap between meetings'] }),
      this.count('notice before a meeting', 'Calendar', 'setHours', 'hours', [0, 168], () => hours().notice, (n) => p.calStore.setHours({ ...hours(), notice: n! }), { also: ['shortest notice', 'minimum notice'] }),
      this.count('meeting reminder', 'Calendar', 'setHours', 'minutes', [0, 120], () => hours().remind, (n) => p.calStore.setHours({ ...hours(), remind: n! }), { also: ['remind me before meetings', 'calendar reminder', 'meeting reminders', 'reminder before meetings'] }))
    const cals = p.calStore.calendars()
    for (const c of cals) out.push(this.flip(`show the ${c.name} calendar`, 'Calendar', 'setCalendar', () => p.calStore.calendars().find((x) => x.id === c.id)!.shown, (on) => p.calendar.setCalendar(c.id, { shown: on }), { also: [`${c.name} calendar`], tables: ['calendars'] }))
    if (cals.filter((c) => c.writable).length > 1) out.push(this.pick('calendar for new events', 'Calendar', 'setCalendar', () => cals.filter((c) => c.writable).map((c): [string, string] => [c.id, c.name]), () => p.calStore.calendars().find((c) => c.isDefault)?.id ?? '', (s) => p.calendar.setCalendar(s, { isDefault: true }), { also: ['default calendar', 'usual calendar', 'main calendar'], tables: ['calendars'] }))
    // People
    out.push({ name: 'country code', also: ['phone country code', 'phone code'], group: 'People', api: 'setCountryCode', can: 'up to 4 digits', now: () => (p.crm.countryCode() ? `+${p.crm.countryCode()}` : 'empty'), read: (s) => { const d = spell(s); if (!d && !OFF.test(plain(s))) throw new Error('Which numbers? For example 880.'); return { to: d ? `+${d}` : 'empty', set: () => p.crm.setCountryCode(d) } } })
    for (const l of p.crm.listPipelines()) {
      out.push(this.words(`what is in ${l.name}`, 'Pipelines', 'updatePipeline', () => l.itemName, (s) => p.crm.updatePipeline(l.id, { itemName: s }), { also: [`${l.name} item name`, `name of one item in ${l.name}`], can: 'one word, such as student' }))
      for (const s of l.stages) if (s.kind === 'open') out.push(this.count(`time limit of ${s.name} in ${l.name}`, 'Pipelines', 'saveStage', 'days', [1, 365], () => s.limitDays, (n) => p.crm.saveStage({ ...s, limitDays: n }), { none: 'no limit', also: [`${s.name} limit`, `time limit for ${s.name}`, `limit of the ${s.name} stage`, `${s.name} time limit`] }))
      for (const f of l.fields) {
        out.push(this.flip(`show ${f.name} on the cards of ${l.name}`, 'Pipelines', 'saveField', () => f.onCard, (on) => p.crm.saveField({ ...f, onCard: on }), { also: [`${f.name} on cards`, `show ${f.name} on the card`] }),
          this.pick<Field['type']>(`type of ${f.name} in ${l.name}`, 'Pipelines', 'saveField', (): [Field['type'], string][] => FIELD_TYPES, () => f.type, (t) => p.crm.saveField({ ...f, type: t }), { also: [`${f.name} field type`, `type of the ${f.name} field`], careful: () => true, words: [[/link|web/i, 'url'], [/yes/i, 'check'], [/choice|list/i, 'select']] }))
        if (f.type === 'select') out.push(this.words(`choices of ${f.name} in ${l.name}`, 'Pipelines', 'saveField', () => f.options.join(', '), (s) => p.crm.saveField({ ...f, options: items(s) }), { also: [`${f.name} choices`, `${f.name} options`], can: 'the choices one after another' }))
        if (f.type === 'date') out.push(this.pick(`remind me about ${f.name} in ${l.name}`, 'Pipelines', 'saveField', () => [['off', 'Off'], ['always', 'Always'], ...l.stages.map((s): [string, string] => [s.id, `Until ${s.name}`])], () => f.remind, (s) => p.crm.saveField({ ...f, remind: s }), { also: [`${f.name} reminder`], words: [[/^(on|yes|always)$/i, 'always'], [/^(off|no|never)$/i, 'off']] }))
      }
    }
    for (const a of p.store.listAreas()) out.push({ name: `colour of ${a.name}`, also: [`color of ${a.name}`, `${a.name} colour`, `${a.name} color`], group: 'Areas', api: 'saveArea', can: list(Object.keys(COLORS).filter((c) => c !== 'gray')), now: () => Object.keys(COLORS).find((c) => COLORS[c] === a.color.toLowerCase()) ?? a.color, read: (s) => { const c = Object.keys(COLORS).find((x) => new RegExp(`\\b${x}\\b`, 'i').test(s)); if (!c) throw new Error(`You can choose ${list(Object.keys(COLORS).filter((x) => x !== 'gray'))}.`); return { to: c, set: () => void p.store.saveArea({ id: a.id, name: a.name, color: COLORS[c]! }) } } })
    // Email
    const accounts = p.mailStore.accounts()
    if (accounts.length) out.push(
      this.pick('days of email', 'Email', 'setMailPrefs', () => MAIL_DAYS.map((n): [string, string] => [String(n), `${n} days`]), () => String(p.mailStore.days()), (n) => h.setMailPrefs({ days: Number(n) }), { also: ['how much email is kept', 'email history', 'how far back email goes', 'old emails'] }),
      this.flip('tasks from email', 'Email', 'setMailPrefs', () => p.mailStore.makesTasks(), (on) => h.setMailPrefs({ tasks: on }), { also: ['make tasks from email', 'notes from email', 'tasks and notes from email', 'email tasks'] }))
    for (const a of accounts) {
      const of = accounts.length > 1 ? ` of ${a.email}` : ''
      out.push(
        this.words(`name on my emails${of}`, 'Email', 'updateMailAccount', () => p.mailStore.account(a.id).name, (s) => p.mailStore.updateAccount(a.id, { name: s }), { also: [`my name${of}`, `sender name${of}`] }),
        this.words(`email signature${of}`, 'Email', 'updateMailAccount', () => p.mailStore.account(a.id).signature, (s) => p.mailStore.updateAccount(a.id, { signature: s }), { also: [`signature${of}`], can: 'any text. Say "new line" for a new line' }),
        this.words(`email writing style${of}`, 'Email', 'updateMailAccount', () => p.mailStore.account(a.id).style, (s) => p.mailStore.updateAccount(a.id, { style: s }), { also: [`email style${of}`, `how replies are written${of}`, `reply style${of}`], can: 'any wish, such as short and friendly' }))
    }
    for (const l of p.mailStore.labels()) {
      const save = (x: { hint?: string; pipelineId?: string | null }) => p.mailStore.saveLabel({ id: l.id, name: l.name, hint: l.hint, pipelineId: l.pipelineId, ...x })
      out.push(this.words(`what belongs in the ${l.name} label`, 'Email', 'saveMailLabel', () => l.hint, (s) => save({ hint: s }), { also: [`${l.name} label description`, `meaning of ${l.name}`, `${l.name} label hint`] }),
        this.pick(`pipeline of the ${l.name} label`, 'Email', 'saveMailLabel', () => [['', 'None'], ...p.crm.listPipelines().map((x): [string, string] => [x.id, x.name])], () => l.pipelineId ?? '', (s) => save({ pipelineId: s || null })))
    }
    for (const t of p.mailStore.templates()) out.push(this.words(`text of the ${t.name} template`, 'Email', 'saveMailTemplate', () => t.body, (s) => p.mailStore.saveTemplate({ ...t, body: s }), { also: [`${t.name} template text`] }))
    // AI
    out.push({ name: 'ai model', also: ['local ai', 'ai', 'language model', 'assistant model'], group: 'AI', api: 'setAiModel', can: 'automatic, off, or the name of a model on this computer', now: () => { const s = p.mailStore.setting('ai_model', 'auto'); return s === 'auto' ? 'automatic' : s }, careful: (to) => to === 'off',
      read: async (s) => {
        const set = (m: string) => () => p.mailStore.setSetting('ai_model', m)
        if (/^(auto\w*|on|best|recommended)$/i.test(plain(s))) return { to: 'automatic', set: set('auto') }
        if (OFF.test(plain(s))) return { to: 'off', set: set('off') }
        const all = await h.models(), flat = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, ''), hits = all.filter((m) => flat(m).includes(flat(s)) || flat(s).includes(flat(m)))
        if (hits.length !== 1) throw new Error(`You can choose automatic, off${all.length ? `, ${list(all)}` : ''}.`)
        return { to: hits[0]!, set: set(hits[0]!) }
      } })
    if (h.cloud) {
      const c = h.cloud
      out.push(this.flip('cloud ai', 'AI', 'setCloud', () => c.state().on, (on) => c.set({ on }), { also: ['cloud', 'online ai', 'big ai', 'cloud models', 'nvidia'], outside: true, careful: (to) => to === 'on' }))
      for (const [k, name, also] of [['questions', 'cloud ai for general questions', 'cloud questions'], ['web', 'cloud ai for web research', 'cloud research'], ['writing', 'cloud ai for videos and posts', 'cloud writing']] as const)
        out.push(this.flip(name, 'AI', 'setCloud', () => c.state().uses[k], (on) => c.set({ uses: { ...c.state().uses, [k]: on } }), { also: [also], outside: true, careful: (to) => to === 'on' }))
    }
    // News
    out.push(this.flip('news summaries', 'News', 'setNewsPrefs', () => p.news.prefs().summaries, (on) => p.news.setPrefs({ ...p.news.prefs(), summaries: on }), { also: ['summaries of news', 'short news'] }))
    for (const s of p.news.sources()) out.push(this.flip(`news from ${s.name}`, 'News', 'setNewsSource', () => p.news.sources().find((x) => x.id === s.id)!.enabled, (on) => p.news.setSource(s.id, { enabled: on }), { also: [`${s.name} news`, `${s.name} source`], tables: ['news_sources'] }))
    // Content
    out.push(this.words('content writing style', 'Content', 'setContentPrefs', () => p.content.prefs().voice, (s) => p.content.setPrefs({ ...p.content.prefs(), voice: s }), { also: ['my content voice', 'post writing style', 'how my posts sound', 'script style'], can: 'any wish, such as simple words and short sentences' }),
      { ...this.words('youtube channel', 'Content', 'setChannel', () => p.content.setup().channel?.name ?? '', (s) => p.content.setChannel(s ? s.replace(/\s+/g, '') : null), { also: ['my channel', 'channel'], can: 'the address of the channel, or off', tables: ['settings'] }), careful: (to) => to === 'empty' })
    for (const s of p.content.stages()) out.push(this.flip(`${s.name} counts as finished`, 'Content', 'saveContentStage', () => s.done, (on) => p.content.saveStage({ id: s.id, name: s.name, done: on }), { also: [`content stage ${s.name} is finished`] }))
    for (const x of p.content.prefs().platforms) {
      const put = (patch: object) => p.content.setPrefs({ ...p.content.prefs(), platforms: p.content.prefs().platforms.map((y) => (y.name === x.name ? { ...y, ...patch } : y)) })
      out.push(this.count(`longest post on ${x.name}`, 'Content', 'setContentPrefs', 'characters', [1, 1_000_000], () => x.limit, (n) => put({ limit: n }), { none: 'no limit', also: [`${x.name} character limit`, `${x.name} limit`] }),
        this.words(`address for posting on ${x.name}`, 'Content', 'setContentPrefs', () => x.url, (s) => put({ url: link(s) }), { also: [`${x.name} address`, `${x.name} link`], can: 'a web address' }))
    }
    // Learning
    for (const t of p.learning.home().topics) out.push(
      this.count(`weekly time for ${t.name}`, 'Learning', 'saveTopic', 'minutes', [0, 6000], () => t.weeklyMinutes, (n) => void p.learning.save({ id: t.id, weeklyMinutes: n! }), { also: [`${t.name} weekly goal`, `study time for ${t.name}`, `${t.name} time`] }),
      this.words(`goal of ${t.name}`, 'Learning', 'saveTopic', () => t.goal, (s) => void p.learning.save({ id: t.id, goal: s }), { also: [`${t.name} goal`, `learning goal for ${t.name}`] }),
      this.pick<TopicStatus>(`status of ${t.name}`, 'Learning', 'saveTopic', (): [TopicStatus, string][] => [['active', 'Active'], ['paused', 'Paused'], ['done', 'Done']], () => t.status, (s) => void p.learning.save({ id: t.id, status: s }), { also: [`${t.name} status`], words: [[/pause|hold/i, 'paused'], [/done|finish|complete/i, 'done'], [/active|start|resume|on/i, 'active']] }))
    // Automations
    for (const r of p.rules.rules()) out.push(this.flip(`automation ${r.name}`, 'Automations', 'setRuleOn', () => r.on, (on) => p.rules.setOn(r.id, on), { also: [`${r.name} rule`, `${r.name} automation`, r.name] }))
    return out
  }

  /** Things that only work with the hands of the user, with the page where they are done. */
  static readonly HANDS: { words: RegExp; page: string; say: string; api: string[] }[] = [
    { words: /^(?:erase|delete|remove|wipe) (?:everything|all(?: of)?(?: my| the)? data|my data|all)$/i, page: 'settings', say: 'Erasing everything needs your own hands. It is at the bottom of Settings.', api: ['deleteAll'] },
    { words: /^(?:restore|back ?up|export|make a back ?up|create a back ?up)\b/i, page: 'settings', say: 'A backup needs a password and a place to save it, so that is done by hand in Settings.', api: ['backup', 'restore', 'exportJson'] },
    { words: /^(?:connect|disconnect|set up|sign in to|log in to)\b.*\b(?:gmail|google|e-?mail|calendar)\b|^(?:add|remove|delete) (?:my |a |an |another |the |new )*(?:gmail|google|e-?mail)(?: calendar)?(?: account| address)$/i, page: 'setup', say: 'Signing in to an account needs your own hands. The steps are on this page.', api: ['connectMail', 'removeMailAccount', 'chooseGoogleClient', 'connectGoogle', 'cancelGoogle', 'disconnectGoogle'] },
    { words: /^(?:connect|disconnect|add|remove|delete|set up|change)\b.*\b(?:cloud|nvidia|groq|cerebras|open ?router|api key)\b/i, page: 'settings', say: 'A key is private, so you paste or remove it by hand. It is under Cloud AI in Settings.', api: ['connectCloud', 'forgetCloud', 'clearCloudSent'] },
    { words: /^(?:allow|give|grant|fix)\b.*\b(?:permissions?|microphone|notifications?)\b/i, page: 'setup', say: 'Your computer asks you for permissions itself, so you have to allow them by hand. This page shows what is missing.', api: ['allowMic', 'openNotificationSettings'] },
    { words: /^(?:teach|learn|train|forget|delete|remove)\b.*\bmy voice(?: profile| print)?$/i, page: 'assistant', say: 'Open Voice on this page. There you read five sentences, or delete your voice profile.', api: ['teachVoice', 'saveVoice', 'forgetVoice'] },
    { words: /^(?:add|choose) (?:a |an |some |my |new )*(?:files?|folders?)\b/i, page: 'assistant', say: 'Files and folders are chosen by hand, under Names on this page.', api: ['addPlaceFiles'] },
    { words: /^import\b/i, page: 'people', say: 'The file to import is chosen by hand on this page.', api: ['csvOpen', 'csvImport', 'csvExport'] },
    { words: /^(?:delete|remove|uninstall)\b.*\b(?:models?|natural voice)$/i, page: 'assistant', say: 'Models are deleted under Voice on this page.', api: ['deleteVoice', 'deleteNatural', 'deleteEar', 'cancelVoice', 'cancelNatural', 'cancelEar', 'cancelModel'] },
    { words: /^(?:add|remove|delete|load|show)\b.*\b(?:sample|example) (?:data|items)$/i, page: 'settings', say: 'The sample data is added and removed in Settings.', api: ['addSample', 'removeSample'] },
    { words: /\bset ?up guide$/i, page: 'setup', say: 'Here is the setup guide.', api: ['saveSetup'] }
  ]
  hands(said: string) { return Settings.HANDS.find((x) => x.words.test(said.trim().replace(/[.!?]+$/, '').replace(/^(?:(?:please|can you|could you|i want to|i would like to|how (?:do|can) i|help me(?: to)?|let'?s)\s+)+/i, ''))) ?? null }

  /** The entry whose names fit best. Null when none does, or when two fit equally well. */
  private best<T>(said: string, all: T[], names: (x: T) => string[]): T | null { const r = this.rank(said, all, names); return r.length === 1 || (r[0] && r[1]!.score < r[0].score) ? r[0]!.x : null }
  private rank<T>(said: string, all: T[], names: (x: T) => string[]): { x: T; score: number }[] {
    const want = wordsOf(said), flat = plain(said)
    return all.map((x) => ({ x, score: Math.max(...names(x).map((n) => {
      if (plain(n) === flat) return 3
      const have = wordsOf(n)
      // Every word that was said has to belong to the name. Of the name, words may be missing.
      if (!want.every((w) => have.some((y) => close(w, y)))) return 0
      const exact = want.filter((w) => have.includes(w)).length / want.length
      return want.length / have.length + exact * 0.01 + (want.length === have.length ? 1 : 0)
    })) })).filter((r) => r.score >= 0.34).sort((a, b) => b.score - a.score)
  }
  find(said: string): Setting {
    const r = this.rank(said, this.all(), (s) => [s.name, ...(s.also ?? [])])
    if (!r.length) throw new NotASetting(`I could not find a setting called ${q(said)}. Say "what can I change" to hear them.`)
    const top = r.filter((x) => x.score > r[0]!.score - 0.001)
    if (top.length > 1) throw new Error(`Which one do you mean: ${top.slice(0, 4).map((x) => x.x.name).join(', or ')}?`)
    return top[0]!.x
  }
  private async recorded(run: () => void | Promise<void>, tables?: string[]): Promise<Change[]> { const before = picture(this.db, tables); await run(); return changes(this.db, before) }

  async change(name: string, value: string): Promise<ConfigPlan> {
    const s = this.find(name), r = await s.read(value), [ask, said] = s.say?.(r.to) ?? (/^(on|off)$/.test(r.to) ? [`Turn ${r.to} ${s.name}`, `${s.name.charAt(0).toUpperCase() + s.name.slice(1)} is ${r.to} now`] : [`Set ${s.name} to ${r.to}`, `${s.name.charAt(0).toUpperCase() + s.name.slice(1)}: ${r.to}`])
    return { ask, said, ask_first: s.careful?.(r.to), run: async () => {
      const was = s.now(), list = await this.recorded(() => r.set(), s.outside ? [] : s.tables)
      return s.outside ? (was ? { undo: { do: 'config', args: [[], s.name, was] } } : undefined) : list.length && this.find(s.name).now() !== was ? { undo: { do: 'config', args: [list, s.name, was, this.find(s.name).now()] } } : { note: '. It was like that already' }
    } }
  }
  /** Returns what could not be taken back, if anything. */
  async undo(list: Change[], name?: string, was?: string, became?: string): Promise<string | void> {
    const before = async () => (await this.find(name!).read(was!)).set()
    if (!list.length) return name ? before() : undefined
    let whole: boolean
    try { whole = revert(this.db, list) } catch { throw new Error('It is in use by now, so it stays. Remove it by its name instead.') }
    this.p.crm.reindex(list.filter((c) => c.table === 'card_values').map((c) => (c.was ?? c.now)!.card_id))
    this.p.host.refresh()
    if (whole) return
    // Kept together with something that changed since: then only this one goes back.
    try { if (name && this.find(name).now() === became) return await before() } catch { /* told below */ }
    return 'Part of it was changed again since, so that part stays as it is.'
  }

  // Lists: things that can be added, renamed, moved and removed
  private entries(kind: string): { id: string; name: string; in?: Pipeline }[] {
    const p = this.p, each = <T>(f: (l: Pipeline) => T[]) => p.crm.listPipelines().flatMap(f)
    switch (kind) {
      case 'area': return p.store.listAreas()
      case 'pipeline': return p.crm.listPipelines()
      case 'stage': return each((l) => l.stages.map((s) => ({ id: s.id, name: s.name, in: l })))
      case 'field': return each((l) => l.fields.map((s) => ({ id: s.id, name: s.name, in: l })))
      case 'document': return each((l) => l.checklist.map((s) => ({ id: s, name: s, in: l })))
      case 'label': return p.mailStore.labels()
      case 'template': return p.mailStore.templates()
      case 'source': return p.news.sources()
      case 'interest': return p.news.prefs().interests.map((x) => ({ id: x, name: x }))
      case 'muted': return p.news.prefs().muted.map((x) => ({ id: x, name: x }))
      case 'topic': return p.learning.home().topics
      case 'content_stage': return p.content.stages()
      case 'format': return p.content.prefs().formats.map((x) => ({ id: x, name: x }))
      case 'platform': return p.content.prefs().platforms.map((x) => ({ id: x.name, name: x.name }))
      case 'routine': return p.routines()
      case 'rule': return p.rules.rules()
      case 'name': return p.places()
      default: throw new Error(`I can change ${list(Object.values(KINDS).map((k) => `${k[0]}s`))}.`)
    }
  }
  private board(where: string | undefined): Pipeline {
    const all = this.p.crm.listPipelines()
    if (!all.length) throw new Error('There is no pipeline yet. Say "add a students pipeline" first.')
    const hit = where ? this.best(where, all, (l) => [l.name, l.itemName]) : all.length === 1 ? all[0]! : null
    if (!hit) throw new Error(`In which pipeline: ${all.map((l) => l.name).join(', or ')}?`)
    return hit
  }
  private entry(kind: string, name: string, where?: string) {
    const all = this.entries(kind), board = where && all.some((x) => x.in) ? this.board(where) : null, l = board ? all.filter((x) => x.in!.id === board.id) : all
    const r = this.rank(name, l, (x) => [x.name]), top = r.filter((x) => x.score > r[0]!.score - 0.001)
    if (!r.length) throw new NotASetting(`I could not find the ${KINDS[kind]![0]} ${q(name)}.${all.length ? ` There is ${list(l.slice(0, 8).map((x) => x.name))}.` : ''}`)
    if (top.length > 1) throw new Error(`Which one do you mean: ${top.slice(0, 4).map(({ x }) => `${x.name}${x.in ? ` in ${x.in.name}` : ''}`).join(', or ')}?`)
    return top[0]!.x
  }
  async list(a: { action?: unknown; kind?: unknown; name?: unknown; to?: unknown; in?: unknown; after?: unknown; detail?: unknown }, heard = ''): Promise<ConfigPlan> {
    const p = this.p, t = (x: unknown) => String(x ?? '').trim(), action = t(a.action), said = t(a.kind).toLowerCase().replaceAll('_', ' '), named = Object.keys(KINDS).find((k) => k.replaceAll('_', ' ') === said || KINDS[k]!.includes(said.replace(/s$/, ''))) ?? '', name = t(a.name), to = t(a.to), where = t(a.in) || undefined, after = t(a.after), detail = t(a.detail)
    // "The label Students should be called Applicants": the user's own word for it counts more than what the AI made of it.
    const own = [...new Set(Object.keys(KINDS).filter((k) => KINDS[k]!.some((x) => new RegExp(`\\b${x}s?\\b`, 'i').test(heard))))], kind = own.length === 1 && named && own[0] !== named && !(own[0] === 'stage' && named === 'content_stage') ? own[0]! : named
    if (!kind) this.entries(kind)
    if (!name) throw new Error(`What is the name of the ${KINDS[kind]![0]}?`)
    const what = KINDS[kind]![0]!, done = (ask: string, saidDone: string, run: () => void | Promise<void>, o: Partial<ConfigPlan> & { tables?: string[] } = {}): ConfigPlan => ({ args: { ...a, kind }, ask, said: saidDone, ask_first: o.ask_first, run: async () => { const l = await this.recorded(run, o.tables); return l.length ? { undo: { do: 'config', args: [l] } } : { note: '. It was like that already' } } })
    const twice = () => { if (this.entries(kind).some((x) => plain(x.name) === plain(name) && (!x.in || x.in.id === (where || p.crm.listPipelines().length === 1 ? this.board(where).id : '')))) throw new Error(`There is already a ${what} called ${q(name)}.`) }
    const order = (l: { id: string }[], moved: string, behind: string) => { const ids = l.map((x) => x.id).filter((x) => x !== moved); ids.splice(ids.indexOf(behind) + 1, 0, moved); return ids }
    if (action === 'add') {
      twice()
      const add = (run: () => void | Promise<void>, extra = '', o: Partial<ConfigPlan> & { tables?: string[] } = {}) => done(`Add the ${what} ${q(name)}${extra}`, `Added the ${what} ${q(name)}${extra}`, run, o)
      switch (kind) {
        case 'area': return add(() => { const used = p.store.listAreas().map((x) => x.color.toLowerCase()); p.store.saveArea({ name, color: COLORS[detail.toLowerCase()] ?? Object.values(COLORS).find((c) => !used.includes(c)) ?? COLORS.blue! }) })
        case 'pipeline': {
          const like = detail || name, key = Object.keys(TEMPLATES).find((k) => k !== 'blank' && this.best(like, [TEMPLATES[k]!], (x) => [x.name, x.itemName, k])) ?? 'blank', stages = TEMPLATES[key]!.stages.map((s) => s[0])
          return add(() => { const id = p.crm.createPipeline(key); if (p.crm.listPipelines().find((l) => l.id === id)!.name !== name) p.crm.updatePipeline(id, { name }) }, ` with the stages ${list(stages)}`, { ask_first: true })
        }
        case 'stage': {
          const l = this.board(where), behind = after ? this.best(after, l.stages, (s) => [s.name]) : null
          if (after && !behind) throw new Error(`${l.name} has no stage called ${q(after)}. It has ${list(l.stages.map((s) => s.name))}.`)
          const type: Stage['kind'] = /won|success/i.test(detail) ? 'won' : /lost/i.test(detail) ? 'lost' : 'open'
          return add(() => {
            p.crm.saveStage({ pipelineId: l.id, name, kind: type, limitDays: null })
            const now = p.crm.listPipelines().find((x) => x.id === l.id)!.stages, made = now.find((s) => !l.stages.some((x) => x.id === s.id))!
            if (behind) p.crm.reorder('stages', order(now, made.id, behind.id))
          }, ` to ${l.name}${behind ? ` after ${behind.name}` : ''}`)
        }
        case 'field': {
          const l = this.board(where), type = (FIELD_TYPES.find(([k, n]) => k === detail.toLowerCase() || n.toLowerCase() === detail.toLowerCase())?.[0] ?? (/date|deadline|birthday|expires/i.test(name) ? 'date' : 'text')) as Field['type']
          if (type === 'select') throw new Error('Add it as text first, then say its choices on the pipeline page.')
          return add(() => p.crm.saveField({ pipelineId: l.id, name, type, options: [], onCard: false, remind: type === 'date' ? 'always' : 'off' }), ` to ${l.name}${type === 'text' ? '' : ` as a ${FIELD_TYPES.find((x) => x[0] === type)![1].toLowerCase()}`}`)
        }
        case 'document': { const l = this.board(where); return add(() => p.crm.updatePipeline(l.id, { checklist: [...l.checklist, name] }), ` to the checklist of ${l.name}`) }
        case 'label': return add(() => p.mailStore.saveLabel({ name, hint: detail, pipelineId: null }), detail ? ` for ${detail}` : '')
        case 'template': if (!detail) throw new Error('What should the template say?'); return add(() => p.mailStore.saveTemplate({ name, body: detail }), `: ${q(detail)}`)
        case 'source': { const address = link(detail || name); return add(async () => void await p.news.addSource(address), '', { tables: ['news_sources'] }) }
        case 'interest': case 'muted': { const key = kind === 'interest' ? 'interests' : 'muted' as const; return { ...done(kind === 'interest' ? `Show more news about ${name}` : `Hide news about ${name}`, kind === 'interest' ? `You will see more news about ${name}` : `News about ${name} is hidden`, () => p.news.setPrefs({ ...p.news.prefs(), [key]: [...p.news.prefs()[key], name] })) } }
        case 'topic': return add(() => void p.learning.save({ name, goal: detail }))
        case 'content_stage': {
          const all = p.content.stages(), behind = after ? this.best(after, all, (s) => [s.name]) : all.filter((s) => !s.done).at(-1)
          if (!behind) throw new Error(`There is no content stage called ${q(after)}.`)
          return add(() => { p.content.saveStage({ name, done: false }); const now = p.content.stages(), made = now.find((s) => !all.some((x) => x.id === s.id))!; p.content.orderStages(order(now, made.id, behind.id)) }, after ? ` after ${behind.name}` : '')
        }
        case 'format': return add(() => p.content.setPrefs({ ...p.content.prefs(), formats: [...p.content.prefs().formats, name] }))
        case 'platform': { const url = detail ? link(detail) : `https://www.${name.toLowerCase().replace(/[^a-z0-9]/g, '')}.com/`; return add(() => p.content.setPrefs({ ...p.content.prefs(), platforms: [...p.content.prefs().platforms, { name, url, limit: null }] }), `, which opens ${url}`) }
        case 'name': { const url = link(detail); return add(() => p.savePlace({ name, url }), ` for ${url}`) }
        default: throw new Error(kind === 'rule' ? 'Say what should happen and when, for example: when an email from the website form arrives, prepare a reply.' : 'Say the steps, for example: make a routine called Start work that opens Email and opens my calendar.')
      }
    }
    const e = this.entry(kind, name, where), place = e.in ? ` in ${e.in.name}` : ''
    if (action === 'rename') {
      if (!to) throw new Error('What should the new name be?')
      const run = (): void | Promise<void> => {
        switch (kind) {
          case 'area': return void p.store.saveArea({ id: e.id, name: to, color: p.store.listAreas().find((x) => x.id === e.id)!.color })
          case 'pipeline': return p.crm.updatePipeline(e.id, { name: to })
          case 'stage': return p.crm.saveStage({ ...e.in!.stages.find((s) => s.id === e.id)!, name: to })
          case 'field': return p.crm.saveField({ ...e.in!.fields.find((s) => s.id === e.id)!, name: to })
          case 'document': return p.crm.updatePipeline(e.in!.id, { checklist: e.in!.checklist.map((x) => (x === e.name ? to : x)) })
          case 'label': { const l = p.mailStore.labels().find((x) => x.id === e.id)!; return p.mailStore.saveLabel({ id: l.id, name: to, hint: l.hint, pipelineId: l.pipelineId }) }
          case 'template': return p.mailStore.saveTemplate({ ...p.mailStore.templates().find((x) => x.id === e.id)!, name: to })
          case 'source': return p.news.setSource(e.id, { name: to })
          case 'interest': return p.news.setPrefs({ ...p.news.prefs(), interests: p.news.prefs().interests.map((x) => (x === e.name ? to : x)) })
          case 'muted': return p.news.setPrefs({ ...p.news.prefs(), muted: p.news.prefs().muted.map((x) => (x === e.name ? to : x)) })
          case 'topic': return void p.learning.save({ id: e.id, name: to })
          case 'content_stage': return p.content.saveStage({ id: e.id, name: to, done: p.content.stages().find((x) => x.id === e.id)!.done })
          case 'format': return p.content.setPrefs({ ...p.content.prefs(), formats: p.content.prefs().formats.map((x) => (x === e.name ? to : x)) })
          case 'platform': return p.content.setPrefs({ ...p.content.prefs(), platforms: p.content.prefs().platforms.map((x) => (x.name === e.name ? { ...x, name: to } : x)) })
          case 'routine': return void p.saveRoutine({ ...p.routines().find((x) => x.id === e.id)!, name: to })
          case 'rule': { const { id, when, only, steps } = p.rules.rules().find((x) => x.id === e.id)!; return void p.rules.save({ id, name: to, when, only, steps }) }
          case 'name': return p.savePlace({ id: e.id, name: to })
        }
      }
      return done(`Rename the ${what} ${q(e.name)}${place} to ${q(to)}`, `The ${what} ${q(e.name)}${place} is now ${q(to)}`, run)
    }
    if (action === 'move') {
      const all = kind === 'content_stage' ? p.content.stages() : kind === 'stage' ? e.in!.stages : kind === 'field' ? e.in!.fields : kind === 'pipeline' ? p.crm.listPipelines() : null
      if (!all) throw new Error('Only stages, fields and pipelines have an order.')
      const first = /^(first|start|beginning|the start|the beginning)$/i.test(after), behind = first ? null : this.best(after, all as { id: string; name: string }[], (s) => [s.name])
      if ((!behind && !first) || behind?.id === e.id) throw new Error(`After which one? There is ${list(all.map((x) => x.name))}.`)
      const ids = order(all, e.id, behind?.id ?? '')
      return done(`Move the ${what} ${q(e.name)}${place} ${behind ? `after ${behind.name}` : 'to the start'}`, `Moved the ${what} ${q(e.name)}${place} ${behind ? `after ${behind.name}` : 'to the start'}`, () => (kind === 'content_stage' ? p.content.orderStages(ids) : p.crm.reorder(kind === 'stage' ? 'stages' : kind === 'field' ? 'fields' : 'pipelines', ids)))
    }
    if (action !== 'remove') throw new Error('I can add, rename, move and remove.')
    let note = ''
    const target = kind === 'stage' ? (() => {
      const i = e.in!.stages.findIndex((s) => s.id === e.id), wish = to || after, hit = wish ? this.best(wish, e.in!.stages, (s) => [s.name]) : e.in!.stages[i - 1] ?? e.in!.stages[i + 1]
      if (!hit || hit.id === e.id) throw new Error('Where should its cards go?')
      const n = p.crm.listCards(e.in!.id).filter((c) => c.stageId === e.id).length
      if (n) note = `. Its ${n === 1 ? 'card moves' : `${n} cards move`} to ${hit.name}`
      return hit.id
    })() : kind === 'content_stage' ? (() => { const all = p.content.stages(), i = all.findIndex((s) => s.id === e.id), hit = all[i - 1] ?? all[i + 1]; if (hit && all[i]!.count) note = `. Its content moves to ${hit.name}`; return hit?.id ?? null })() : null
    if (kind === 'pipeline') { const n = p.crm.listPipelines().find((l) => l.id === e.id)!.cards; if (n) note = `. Its ${n === 1 ? 'card' : `${n} cards`} will be hidden with it` }
    if (kind === 'field') { const n = (this.db.prepare('SELECT count(*) AS n FROM card_values WHERE field_id = ?').get(e.id) as { n: number }).n; if (n) note = `. ${n} ${n === 1 ? 'card has' : 'cards have'} something in it` }
    const run = (): void | Promise<void> => {
      switch (kind) {
        case 'area': return p.store.deleteArea(e.id)
        case 'pipeline': return p.crm.deletePipeline(e.id)
        case 'stage': return p.crm.deleteStage(e.id, target)
        case 'field': return p.crm.deleteField(e.id)
        case 'document': return p.crm.updatePipeline(e.in!.id, { checklist: e.in!.checklist.filter((x) => x !== e.name) })
        case 'label': return p.mailStore.deleteLabel(e.id)
        case 'template': return p.mailStore.deleteTemplate(e.id)
        case 'source': return p.news.removeSource(e.id)
        case 'interest': return p.news.setPrefs({ ...p.news.prefs(), interests: p.news.prefs().interests.filter((x) => x !== e.name) })
        case 'muted': return p.news.setPrefs({ ...p.news.prefs(), muted: p.news.prefs().muted.filter((x) => x !== e.name) })
        case 'topic': return p.learning.remove(e.id)
        case 'content_stage': return p.content.removeStage(e.id, target)
        case 'format': return p.content.setPrefs({ ...p.content.prefs(), formats: p.content.prefs().formats.filter((x) => x !== e.name) })
        case 'platform': return p.content.setPrefs({ ...p.content.prefs(), platforms: p.content.prefs().platforms.filter((x) => x.name !== e.name) })
        case 'routine': return p.removeRoutine(e.id)
        case 'rule': return p.rules.remove(e.id)
        case 'name': return p.removePlace(e.id)
      }
    }
    return done(`Remove the ${what} ${q(e.name)}${place}${note}`, `Removed the ${what} ${q(e.name)}${place}`, run, { ask_first: !['interest', 'muted'].includes(kind) })
  }
  /** Which functions of the app the lists stand for. */
  static readonly LISTS = ['saveArea', 'deleteArea', 'createPipeline', 'updatePipeline', 'deletePipeline', 'restorePipeline', 'saveStage', 'deleteStage', 'saveField', 'deleteField', 'reorder', 'saveMailLabel', 'deleteMailLabel', 'saveMailTemplate', 'deleteMailTemplate', 'addNewsSource', 'addNewsStarters', 'removeNewsSource', 'setNewsPrefs', 'saveTopic', 'deleteTopic', 'restoreTopic', 'saveContentStage', 'orderContentStages', 'deleteContentStage', 'setContentPrefs', 'saveRoutine', 'deleteRoutine', 'savePlace', 'deletePlace', 'saveRule', 'deleteRule']

  /** An automation from a sentence that the AI has taken apart. Always asks first, with the rule in words. */
  rule(a: Record<string, unknown>, heard = ''): ConfigPlan {
    const p = this.p, t = (k: string) => String(a[k] ?? '').trim(), kind = TRIGGERS.find(([k]) => k === t('start'))?.[0]
    if (!kind) throw new Error(`When should it start? For example when ${list(TRIGGERS.slice(0, 4).map((x) => x[1].charAt(0).toLowerCase() + x[1].slice(1)))}.`)
    const pipelines = p.crm.listPipelines(), stages = pipelines.flatMap((l) => l.stages.map((s) => ({ ...s, board: l }))), labels = p.mailStore.labels(), templates = p.mailStore.templates()
    const stageOf = (s: string) => { const hit = this.best(s, stages, (x) => [x.name, `${x.name} in ${x.board.name}`]); if (!hit) throw new Error(`Which stage? There is ${list([...new Set(stages.map((x) => x.name))])}.`); return hit }
    const boardOf = (s: string) => this.board(s || undefined)
    const stage = /^(stage|stuck)$/.test(kind) || (kind === 'quiet' && t('stage')) ? this.best(t('stage') || '-', stages, (x) => [x.name, `${x.name} in ${x.board.name}`]) ?? ((l) => (l.length === 1 ? l[0]! : stageOf(t('stage') || '-')))(stages.filter((x) => new RegExp(`\\b${x.name.replace(/[^\p{L}\p{N} ]/gu, '.')}\\b`, 'iu').test(heard))) : null
    const board = stage?.board ?? (kind === 'quiet' || kind === 'date' ? boardOf(t('pipeline')) : null)
    const dates = board?.fields.filter((f) => f.type === 'date') ?? [], field = kind === 'date' ? (dates.length === 1 ? dates[0]! : this.best(t('field') || t('words'), dates, (f) => [f.name])) : null
    if (kind === 'date' && !field) throw new Error(dates.length ? `Which date: ${dates.map((f) => f.name).join(', or ')}?` : `${board!.name} has no date field yet.`)
    const days = daysIn(t('days')) ?? (kind === 'date' ? 14 : 3), from = (['anyone', 'known', 'new', 'form'] as const).find((x) => x === t('from')) ?? 'anyone'
    const raw = Array.isArray(a.steps) ? (a.steps as Record<string, unknown>[]) : []
    const steps = raw.map((s): Do => {
      const what = String(s.do ?? ''), text = String(s.text ?? '').trim(), act = ACTIONS.find(([k]) => k === what)?.[0]
      if (!act) throw new Error(`I can ${list(ACTIONS.map((x) => x[1].charAt(0).toLowerCase() + x[1].slice(1)))}.`)
      if (!canDo(kind, act)) throw new Error(`"${ACTIONS.find(([k]) => k === act)![1]}" does not work with this start.`)
      if (act === 'draft') { const tpl = this.best(text, templates, (x) => [x.name]); return { do: act, wish: tpl ? '' : text, templateId: tpl?.id ?? null } }
      if (act === 'task') return { do: act, text: text || 'Reply to {name}', inDays: Math.max(0, daysIn(String(s.days ?? '')) ?? 0) }
      if (act === 'card') return { do: act, pipelineId: boardOf(text).id }
      if (act === 'stage') return { do: act, stageId: stageOf(text).id }
      if (act === 'label') { const l = this.best(text, labels, (x) => [x.name]); if (!l) throw new Error(`Which label? There is ${list(labels.map((x) => x.name))}.`); return { do: act, labelId: l.id } }
      return { do: act, text: text || 'Something needs your attention' }
    })
    if (!steps.length) throw new Error('What should happen then?')
    const rule: RuleInput = { name: t('name').slice(0, 80) || 'Rule made by voice', when: { kind, days: hasDays(kind) ? days : 3, pipelineId: board?.id ?? null, stageId: stage?.id ?? null, fieldId: field?.id ?? null }, only: { ...ANYONE, from, words: t('words') }, steps }
    const text = describe(rule, { pipelines, labels, templates }).replace(/\.$/, '')
    return { args: { ...a, ...(stage && { stage: `${stage.name} in ${stage.board.name}` }) }, ask: `Make the automation ${q(rule.name)}: ${text}`, said: `Made the automation ${q(rule.name)}: ${text}`, ask_first: true, run: async () => ({ undo: { do: 'config', args: [await this.recorded(() => void p.rules.save(rule))] } }) }
  }

  routine(a: Record<string, unknown>): ConfigPlan {
    const name = String(a.name ?? '').trim(), steps = (Array.isArray(a.steps) ? (a.steps as Record<string, unknown>[]) : []).map((s): Routine['steps'][number] => {
      const kind = String(s.kind ?? s.do ?? ''), text = String(s.text ?? '').trim()
      if (kind === 'volume' || kind === 'wait') return { kind, n: readNumber(String(s.n ?? text)) ?? 0 }
      if (kind === 'open' || kind === 'quit' || kind === 'task') return { kind, text }
      throw new Error('A routine can open things, quit apps, set the volume, add tasks and wait.')
    })
    if (!name) throw new Error('What is the routine called?')
    if (!steps.length) throw new Error('What should the routine do?')
    const label = `the routine ${q(name)}: ${list(steps.map((s) => ('n' in s ? (s.kind === 'volume' ? `volume ${s.n}` : `wait ${s.n} seconds`) : s.kind === 'task' ? `add the task ${q(s.text)}` : `${s.kind} ${s.text}`)))}`
    return { ask: `Make ${label}`, said: `Made ${label}`, run: async () => ({ undo: { do: 'config', args: [await this.recorded(() => void this.p.saveRoutine({ name, steps }))] } }) }
  }

  // Telling what there is
  /** In words, for the user or for the AI. */
  info(about: string): { text: string; found: boolean } {
    const all = this.all()
    if (!about.trim()) return { found: true, text: `You can change almost everything by saying it: how I listen and speak, your work hours and reminders, what is in the menu, areas, pipelines with their stages and fields, email labels, templates and signature, news, content stages, learning topics, routines and automations. For example: "speak slower", "my work hours are 10 to 7, not on Friday", "hide the news page", "add a stage called Interview after Documents". Passwords, sign-ins, permissions and backups need your own hands.` }
    const kind = Object.keys(KINDS).find((k) => KINDS[k]!.some((x) => [x, `${x}s`].includes(plain(about).replace(/^(?:my|the) /, ''))))
    if (kind) { const l = this.entries(kind), many = `${KINDS[kind]![0]}${l.length === 1 ? '' : 's'}`; return { found: true, text: l.length ? `You have ${l.length} ${many}: ${list(l.slice(0, 20).map((x) => `${x.name}${x.in && this.p.crm.listPipelines().length > 1 ? ` (${x.in.name})` : ''}`))}.` : `You have no ${KINDS[kind]![0]}s yet.` } }
    const want = wordsOf(about), score = (s: Setting) => Math.max(...[s.name, ...(s.also ?? []), s.group].map((n) => { const have = wordsOf(n); return want.filter((w) => have.some((y) => close(w, y))).length / want.length + (want.length / have.length) * 0.1 }))
    const hits = all.map((s) => ({ s, n: score(s) })).filter((x) => x.n >= 0.5).sort((x, y) => y.n - x.n), top = hits.filter((x) => x.n >= hits[0]!.n - 0.35).slice(0, 8).map((x) => x.s)
    if (!top.length) return { found: false, text: `I could not find a setting about ${q(about)}. The groups are ${list([...new Set(all.map((s) => s.group))])}.` }
    const one = top[0]!
    if (top.length === 1 || hits[0]!.n > 1.05) return { found: true, text: `${one.name.charAt(0).toUpperCase() + one.name.slice(1)}${one.now() ? `: ${one.now()}` : ''}. Possible: ${one.can}.` }
    return { found: true, text: top.map((s) => `${s.name}${s.now() ? `: ${s.now().slice(0, 80)}` : ''}`).join('; ') + '.' }
  }

  // Setting up by talking
  guide(): { key: string; ask: string; setting: string }[] {
    const p = this.p
    return [
      { key: 'hours', setting: 'work hours', ask: `When do you work? Now it is ${sayHours(p.calStore.hours())}.` },
      { key: 'morning', setting: 'morning plan reminder', ask: 'At what time should I remind you to plan your day?' },
      { key: 'evening', setting: 'evening review reminder', ask: 'And at what time should I ask you to look back on the day?' },
      { key: 'language', setting: 'languages i speak', ask: 'Which one or two languages do you speak to me?' },
      { key: 'name', setting: 'your name', ask: `What do you want to call me? Now it is ${p.host.voice().wakeName}.` },
      { key: 'code', setting: 'country code', ask: 'What is the country code of most phone numbers you save?' },
      ...(p.crm.listPipelines().length ? [] : [{ key: 'pipeline', setting: '', ask: `Who do you want to keep track of: ${list(Object.values(TEMPLATES).filter((t) => t.name !== 'New pipeline').map((t) => t.name.toLowerCase())).replace(' and ', ', or ')}?` }]),
      ...(p.mailStore.accounts().length ? [{ key: 'sign', setting: p.mailStore.accounts().length > 1 ? `email signature of ${p.mailStore.accounts()[0]!.email}` : 'email signature', ask: 'What should stand at the end of your emails?' }] : [])
    ]
  }
}

const pad = (n: number) => String(n).padStart(2, '0')
const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
/** The next time the clock shows this. "Until 6" in the afternoon means the evening. */
function at(now: Date, t: string): Date { const d = new Date(now), [h, m] = t.split(':').map(Number) as [number, number]; d.setHours(h, m, 0, 0); if (d <= now && h < 12) d.setHours(h + 12); if (d <= now) { d.setDate(d.getDate() + 1); d.setHours(h) } return d }
/** Digits, also when they are said one by one. */
const spell = (s: string) => { const d = s.replace(/\D/g, ''); return d || plain(s).split(' ').flatMap((w) => { const i = NUMBERS.indexOf(w === 'oh' ? 'zero' : w); return i >= 0 && i < 10 ? [i] : [] }).join('') }
const items = (s: string) => s.split(/\s*(?:,|;|\band\b)\s*/i).map((x) => x.trim()).filter(Boolean)
/** "example dot com" as an address. */
function link(s: string): string {
  const t = s.trim().replace(/\s+dot\s+/gi, '.').replace(/\s+slash\s+/gi, '/').replace(/\s+/g, ''), url = /^https?:/i.test(t) ? t : `https://${t}`
  if (!URL.canParse(url) || !new URL(url).hostname.includes('.')) throw new Error('Which address? For example bbc dot com.')
  return url
}
