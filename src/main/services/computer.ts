import { execFile } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { readFile, statfs } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { promisify } from 'node:util'

import type { Box } from '@shared/papers'
import { elsewhere } from './elsewhere'
export interface Screen { image: string; words: { text: string; x: number; y: number }[]; /** The part of the screen it shows. */ area?: Box }
/** The only things the assistant can do to the computer. There is no way to run other commands. */
export interface Computer {
  canControl: boolean
  apps(): { name: string; path: string }[]
  open(path: string): Promise<void>
  openUrl(url: string): Promise<void>
  quit(app: string): Promise<void>
  /** The apps with a window that are open now, without this one and the Finder. */
  running?(): Promise<string[]>
  /** Returns the volume from before, so it can be put back. */
  volume(change: number | 'up' | 'down' | 'mute' | 'unmute'): Promise<{ level: number; muted: boolean }>
  screenOff(): Promise<void>
  /** Whether another app keeps the screen on, as a film or a video call does. */
  showingVideo(): Promise<boolean>
  /** Returns the name of the player, or of the song. */
  music(what: 'play' | 'pause' | 'next' | 'previous' | 'name'): Promise<string>
  /** Returns a sentence when there is something to tell. */
  system(what: string): Promise<string>
  clipboard(): Promise<string>
  /** Types into whatever app is in front. */
  type(text: string): Promise<void>
  files(what: 'find' | 'last' | 'folder', name: string): Promise<string[]>
  /** The text of a PDF, a photo or a Word or text file. Everything is read on this computer. */
  read(path: string): Promise<string>
  /** Looks at the screen once. The picture is not kept. Places are from 0 to 1, from the top left. */
  look(): Promise<Screen>
  shortcuts(): Promise<string[]>
  shortcut(name: string): Promise<void>
  /** Moves the window in front, or the windows of these apps. */
  arrange(what: 'left' | 'right' | 'big' | 'full' | 'beside', apps: string[]): Promise<void>
  /** The files that are selected in the Finder. */
  selection?(): Promise<string[]>
  /** Shows where a file is. */
  reveal?(path: string): Promise<void>
  emptyBin?(): Promise<void>
  copy?(text: string): Promise<void>
  /** The page that is open in the browser. */
  page(): Promise<{ url: string; title: string }>
}

const run = promisify(execFile)
/** Reads the system's own list of what keeps the screen on. Asistoo itself does not count. */
export function sayBattery(list: string): string {
  const n = list.match(/(\d+)%/)?.[1], left = list.match(/(\d+):(\d+) remaining/), span = left && (Number(left[1]) || Number(left[2])) ? `${Number(left[1]) ? `${Number(left[1])} hours and ` : ''}${Number(left[2])} minutes` : ''
  if (!n) return 'This computer has no battery.'
  return `The battery is at ${n} percent${/discharging/.test(list) ? span ? `, which is enough for about ${span}` : '' : /AC Power/.test(list) ? Number(n) >= 100 ? ' and full' : /; charging/.test(list) ? ` and charging${span ? `, full in about ${span}` : ''}` : ' and plugged in' : ''}.`
}
export const keepsScreenOn = (list: string) => list.split('\n').some((l) => /^\s*pid \d+\(/.test(l) && /\b(?:PreventUserIdleDisplaySleep|NoDisplaySleepAssertion)\b/.test(l) && !/^\s*pid \d+\((?:Asistoo|Electron|caffeinate|powerd|Amphetamine)/.test(l))
/** Reads a PDF or a picture with what macOS itself has for it. A PDF without text, such as a scan, is read like a photo. */
const LOOK = `ObjC.import('Foundation'); ObjC.import('PDFKit'); ObjC.import('Vision'); ObjC.import('AppKit')
function see(h){ const r=$.VNRecognizeTextRequest.alloc.init; r.recognitionLevel=0; r.usesLanguageCorrection=true; h.performRequestsError($([r]),null); const out=[], l=r.results; if(l.isNil()) return ''; for(let i=0;i<l.count;i++){ const c=l.objectAtIndex(i).topCandidates(1); if(c.count) out.push(c.objectAtIndex(0).string.js) } return out.join('\\n') }
function run(a){ const url=$.NSURL.fileURLWithPath(a[0])
 if(/\\.pdf$/i.test(a[0])){ const d=$.PDFDocument.alloc.initWithURL(url); if(d.isNil()||d.isLocked) throw new Error('closed'); const t=(d.string.isNil()?'':d.string.js)||''; if(t.trim().length>40) return t
  const out=[]; for(let i=0;i<Math.min(10,d.pageCount);i++){ const im=d.pageAtIndex(i).thumbnailOfSizeForBox($.NSMakeSize(1800,2400),0); out.push(see($.VNImageRequestHandler.alloc.initWithDataOptions(im.TIFFRepresentation,$()))) } return out.join('\\n') }
 return see($.VNImageRequestHandler.alloc.initWithURLOptions(url,$())) }`
/** The words in a picture and where they are. */
const PLACES = `ObjC.import('Foundation'); ObjC.import('Vision')
function run(a){ const r=$.VNRecognizeTextRequest.alloc.init; r.recognitionLevel=0; r.usesLanguageCorrection=true; const h=$.VNImageRequestHandler.alloc.initWithURLOptions($.NSURL.fileURLWithPath(a[0]),$()); h.performRequestsError($([r]),null)
 const out=[], l=r.results; if(!l.isNil()) for(let i=0;i<l.count;i++){ const o=l.objectAtIndex(i), c=o.topCandidates(1), b=o.boundingBox; if(c.count) out.push({text:c.objectAtIndex(0).string.js,x:b.origin.x+b.size.width/2,y:1-b.origin.y-b.size.height/2}) } return JSON.stringify(out) }`
export const wordsIn = async (path: string): Promise<Screen['words']> => JSON.parse((await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', PLACES, path], { timeout: 30_000, maxBuffer: 8e6 })).stdout)
const osa = async (script: string, ...args: string[]) => (await run('/usr/bin/osascript', ['-e', script, ...args], { timeout: 30_000 })).stdout.trim()
const ls = (dir: string) => { try { return readdirSync(dir, { withFileTypes: true }) } catch { return [] } }
/** Programs in the folders where each system keeps them, one folder deep. */
function installed(): { name: string; path: string }[] {
  const home = homedir(), [dirs, end] = ({
    darwin: [['/Applications', join(home, 'Applications'), '/System/Applications', '/System/Library/CoreServices/Finder.app'], '.app'],
    win32: [[join(process.env.ProgramData ?? 'C:\\ProgramData', 'Microsoft\\Windows\\Start Menu\\Programs'), join(process.env.APPDATA ?? home, 'Microsoft\\Windows\\Start Menu\\Programs')], '.lnk']
  } as Record<string, [string[], string]>)[process.platform] ?? [[], '']
  const out = new Map<string, string>()
  const look = (dir: string, deep: number) => {
    if (dir.endsWith(end) && end) return void out.set(basename(dir, end), dir)
    for (const f of ls(dir)) {
      if (f.name.startsWith('.')) continue
      if (f.name.endsWith(end)) { const name = f.name.slice(0, -end.length); if (!out.has(name) && !/uninstall/i.test(name)) out.set(name, join(dir, f.name)) }
      else if (f.isDirectory() && deep) look(join(dir, f.name), deep - 1)
    }
  }
  if (end) for (const d of dirs) look(d, 1)
  return [...out].map(([name, path]) => ({ name, path })).sort((a, b) => a.name.localeCompare(b.name))
}

const MAY = (e: unknown, what: string): Error => new Error(/-1743|-25211|1002|not (?:authori[sz]ed|allowed)/i.test(String(e)) ? `Allow Asistoo ${what} in System Settings, Privacy & Security` : 'That did not work')
/** Whether any app keeps the computer awake because it plays sound or a video. */
export const playsSound = (list: string) => /audio-playing|Playing audio|Video Wake Lock|WebKit Media Playback/i.test(list)
const playing = async () => playsSound((await run('/usr/bin/pmset', ['-g', 'assertions'], { timeout: 3000 }).catch(() => ({ stdout: '' }))).stdout)
const KEYS = { lock: 'keystroke "q" using {control down, command down}', brighter: 'repeat 2 times\nkey code 144\nend repeat', dimmer: 'repeat 2 times\nkey code 145\nend repeat', paste: 'keystroke "v" using command down' }
const press = async (k: keyof typeof KEYS) => { try { await osa(`tell application "System Events"\n${KEYS[k]}\nend tell`) } catch (e) { throw MAY(e, 'under Accessibility') } }

/** Where a window goes on the screen. */
export const spot = (what: string, a: { x: number; y: number; width: number; height: number }) => { const half = Math.floor(a.width / 2); return what === 'left' ? [a.x, a.y, half, a.height] : what === 'right' ? [a.x + half, a.y, a.width - half, a.height] : [a.x, a.y, a.width, a.height] }
// The app is found by where it is stored, because its process can have another name. Names and numbers are passed as values.
const MOVE = `on run argv
set thePath to item 1 of argv
tell application "System Events"
if thePath is "" then
set p to first process whose frontmost is true
else
set p to missing value
repeat with q in (processes whose background only is false)
try
if (POSIX path of (application file of q)) starts with thePath then set p to contents of q
end try
end repeat
if p is missing value then error "not open"
end if
if (count of windows of p) is 0 then error "no window"
if item 2 of argv is "full" then
set value of attribute "AXFullScreen" of window 1 of p to true
else
set position of window 1 of p to {(item 3 of argv) as integer, (item 4 of argv) as integer}
set size of window 1 of p to {(item 5 of argv) as integer, (item 6 of argv) as integer}
end if
end tell
end run`
const BROWSERS: [string, string][] = [['Google Chrome', 'active tab'], ['Safari', 'current tab'], ['Brave Browser', 'active tab'], ['Microsoft Edge', 'active tab'], ['Arc', 'active tab']]
/** The play key of a keyboard. The system gives it to whatever plays, such as a video in the browser. */
const mediaKey = (key: number) => `ObjC.import('Cocoa'); for (const down of [0xa, 0xb]) $.CGEventPost(0, $.NSEvent.otherEventWithTypeLocationModifierFlagsTimestampWindowNumberContextSubtypeData1Data2(14, { x: 0, y: 0 }, down << 8, 0, 0, $(), 8, (${key} << 16) | (down << 8), -1).CGEvent)`
export const MEDIA = { play: 16, pause: 16, next: 17, previous: 18 }
export function thisComputer(shell: { showItemInFolder?(p: string): void; openPath(p: string): Promise<string>; openExternal(u: string): Promise<void> }, own: { read(): Promise<string>; write(text: string): Promise<void>; hide(): void; /** Keeps the app's own small window out of the picture. */ unseen(on: boolean): void; mayRecord(): boolean; area(): { x: number; y: number; width: number; height: number } }): Computer {
  const mac = process.platform === 'darwin', only = () => { if (!mac) throw new Error('That works only on a Mac for now') }
  if (process.platform === 'win32' || process.platform === 'linux') return elsewhere(process.platform, shell, own, installed)
  let list: { name: string; path: string }[] = [], read = 0
  return {
    canControl: mac,
    apps() { if (Date.now() - read > 60_000) { list = installed(); read = Date.now() } return list },
    async open(path) { const e = await shell.openPath(path); if (e) throw new Error(e) },
    openUrl: (url) => shell.openExternal(url),
    async quit(app) {
      only()
      // The name is passed as a value, never as part of the script.
      try { await osa('on run argv\nif application (item 1 of argv) is running then tell application (item 1 of argv) to quit\nend run', app) } catch (e) {
        throw new Error(/-1743|not authori[sz]ed/i.test(String(e)) ? `Allow Asistoo to control ${app} in System Settings, Privacy & Security, Automation` : `${app} did not quit`)
      }
    },
    async running() {
      only()
      // The system's own list. It needs no permission.
      const l = (await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', "ObjC.import('AppKit'); const out = [], l = $.NSWorkspace.sharedWorkspace.runningApplications; for (let i = 0; i < l.count; i++) { const a = l.objectAtIndex(i); if (a.activationPolicy == 0) out.push(ObjC.unwrap(a.localizedName)) } out.join('\\n')"], { timeout: 10_000 })).stdout
      return l.split('\n').map((x) => x.trim()).filter((x) => x && !/^(?:Finder|Asistoo|Electron)$/.test(x))
    },
    async volume(change) {
      only()
      const [level, muted] = (await osa('set v to get volume settings\nreturn ((output volume of v) as text) & "," & ((output muted of v) as text)')).split(',')
      if (!Number.isFinite(Number(level))) throw new Error('The current sound output has no volume control')
      const before = { level: Number(level), muted: muted === 'true' }
      if (change === 'mute' || change === 'unmute') await osa(`set volume ${change === 'mute' ? 'with' : 'without'} output muted`)
      else { const n = Math.round(Math.min(100, Math.max(0, change === 'up' ? before.level + 12 : change === 'down' ? before.level - 12 : change))); await osa(`set volume output volume ${n}${n ? ' without output muted' : ''}`) }
      return before
    },
    async screenOff() { only(); await run('/usr/bin/pmset', ['displaysleepnow']) },
    async music(what) {
      only()
      // Only a player that is open is asked, so that nothing starts by itself.
      const on = (await osa('set l to {}\nrepeat with n in {"Spotify", "Music"}\nif application (n as text) is running then set end of l to (n as text)\nend repeat\nset text item delimiters to ","\nreturn l as text')).split(',').filter(Boolean)
      const say = { play: 'play', pause: 'pause', next: 'next track', previous: 'previous track' }, ask = (app: string, body: string) => osa(`tell application "${app}" to ${body}`).catch((e) => { throw MAY(e, `to control ${app} under Automation`) })
      const state = async (app: string) => (await ask(app, 'return player state as text')) === 'playing'
      let app = on[0]
      for (const a of on) if (await state(a)) { app = a; break }
      // A video or song in the browser. The key also starts what is paused, so it is only pressed for "pause" when something plays.
      const browser = !app || !(await state(app)) ? await playing() : false
      if (browser && what !== 'name') { try { await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', mediaKey(MEDIA[what])], { timeout: 10_000 }) } catch (e) { throw MAY(e, 'under Accessibility') } return 'the browser' }
      if (!app) { if (what !== 'play') throw new Error('Nothing is playing'); app = 'Music' }
      if (what === 'name') { if (!(await state(app))) throw new Error('No music is playing in Spotify or Music'); return `This is ${await ask(app, 'return (name of current track) & ", by " & (artist of current track)')}.` }
      await ask(app, say[what])
      return app
    },
    async system(what) {
      only()
      switch (what) {
        case 'screenshot': {
          if (!own.mayRecord()) throw new Error('Allow Asistoo under Screen Recording in System Settings, Privacy & Security')
          own.hide(); await new Promise((r) => setTimeout(r, 250))
          const d = new Date(), two = (n: number) => String(n).padStart(2, '0'), name = `Screenshot ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} at ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.png`
          await run('/usr/sbin/screencapture', ['-x', join(homedir(), 'Desktop', name)], { timeout: 15_000 })
          return 'Took a screenshot. It is on your desktop'
        }
        case 'lock': own.hide(); await press('lock'); return ''
        case 'sleep': await run('/usr/bin/pmset', ['sleepnow']); return ''
        case 'restart': case 'shutdown': try { await osa(`tell application "System Events" to ${what === 'restart' ? 'restart' : 'shut down'}`) } catch (e) { throw MAY(e, 'to control System Events under Automation') } return ''
        case 'dark': case 'light': try { await osa(`tell application "System Events" to tell appearance preferences to set dark mode to ${what === 'dark'}`) } catch (e) { throw MAY(e, 'to control System Events under Automation') } return ''
        case 'brighter': case 'dimmer': await press(what); return ''
        case 'quiet_on': case 'quiet_off': {
          // macOS lets other apps change this only through a shortcut that the user has made.
          const on = what === 'quiet_on', l = (await run('/usr/bin/shortcuts', ['list'], { timeout: 10_000 })).stdout.split('\n').map((x) => x.trim()), mine = l.filter((x) => /do not disturb|dnd|focus/i.test(x)), name = mine.find((x) => (on ? /\bon\b|start/i : /\boff\b|stop|end/i).test(x)) ?? (on ? mine.find((x) => !/\boff\b|stop|end/i.test(x)) : undefined)
          if (!name) throw new Error(`macOS only allows this through a shortcut. Make one in the Shortcuts app with the action "Set Focus" and name it "Do Not Disturb ${on ? 'On' : 'Off'}". Then I can use it`)
          await run('/usr/bin/shortcuts', ['run', name], { timeout: 30_000 }).catch(() => { throw new Error('The shortcut did not finish') }); return ''
        }
        case 'battery': return sayBattery((await run('/usr/bin/pmset', ['-g', 'batt'])).stdout)
        case 'storage': { const s = await statfs(homedir()), gb = (n: number) => Math.round((n * s.bsize) / 1e9); return `${gb(s.bavail)} GB of ${gb(s.blocks)} GB is free.` }
        case 'wifi_on': case 'wifi_off': {
          const port = (await run('/usr/sbin/networksetup', ['-listallhardwareports'])).stdout.match(/Wi-Fi\s+Device: (\w+)/)?.[1]
          if (!port) throw new Error('This computer has no Wi-Fi')
          await run('/usr/sbin/networksetup', ['-setairportpower', port, what === 'wifi_on' ? 'on' : 'off'], { timeout: 15_000 }); return ''
        }
      }
      throw new Error('I cannot do that on this computer yet')
    },
    clipboard: () => own.read(),
    async type(text) {
      only()
      const before = await own.read()
      own.hide(); await own.write(text)
      try { await new Promise((r) => setTimeout(r, 250)); await press('paste'); await new Promise((r) => setTimeout(r, 400)) } finally { await own.write(before) }
    },
    async files(what, name) {
      const home = homedir()
      if (what === 'folder') return [name.toLowerCase() === 'home' ? home : join(home, name.charAt(0).toUpperCase() + name.slice(1).toLowerCase())]
      if (what === 'last') { const d = join(home, 'Downloads'); return ls(d).filter((f) => !f.name.startsWith('.') && !/\.(?:crdownload|download|part)$/i.test(f.name)).map((f) => join(d, f.name)).map((f) => ({ f, t: statSync(f).mtimeMs })).sort((a, b) => b.t - a.t).map((x) => x.f).slice(0, 1) }
      only()
      const words = name.split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => w && !/^(?:the|my|a|of|for|and|file)$/i.test(w)).slice(0, 6)
      if (!words.length) return []
      const out = (await run('/usr/bin/mdfind', ['-onlyin', home, words.map((w) => `kMDItemFSName == "*${w}*"cd`).join(' && ')], { timeout: 10_000, maxBuffer: 8e6 })).stdout.split('\n').filter((f) => f && !f.startsWith(join(home, 'Library')) && !/\/(?:node_modules|\.[^/]+)\//.test(f)).slice(0, 300)
      return out.map((f) => { try { return { f, t: statSync(f).mtimeMs } } catch { return { f, t: 0 } } }).sort((a, b) => b.t - a.t).map((x) => x.f)
    },
    async read(path) {
      const size = statSync(path).size, kind = extname(path).toLowerCase()
      if (size > 50_000_000) throw new Error('That file is larger than 50 MB.')
      if (/^\.(?:txt|md|csv|tsv)$/.test(kind)) return (await readFile(path, 'utf8')).slice(0, 200_000)
      only()
      if (/^\.(?:docx?|rtf|odt|html?|pages)$/.test(kind)) return (await run('/usr/bin/textutil', ['-convert', 'txt', '-stdout', path], { timeout: 30_000, maxBuffer: 8e6 })).stdout
      if (!/^\.(?:pdf|png|jpe?g|heic|heif|tiff?|webp|gif|bmp)$/.test(kind)) throw new Error('I can read PDF, photo, Word and text files.')
      return (await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', LOOK, path], { timeout: 90_000, maxBuffer: 8e6 }).catch(() => { throw new Error('This file could not be read. It may be damaged or protected with a password.') })).stdout
    },
    copy: (text) => own.write(text),
    async look() {
      only()
      if (!own.mayRecord()) throw new Error('Allow Asistoo under Screen Recording in System Settings, Privacy & Security. Then ask again')
      const dir = mkdtempSync(join(tmpdir(), 'asistoo-look-')), big = join(dir, 'a.png'), small = join(dir, 'b.jpg'), a = own.area()
      own.unseen(true)
      try {
        await new Promise((r) => setTimeout(r, 120))
        await run('/usr/sbin/screencapture', ['-x', '-R', [a.x, a.y, a.width, a.height].map(Math.round).join(','), big], { timeout: 15_000 })
        own.unseen(false)
        const [words] = await Promise.all([wordsIn(big), run('/usr/bin/sips', ['-s', 'format', 'jpeg', '-Z', '1280', big, '--out', small], { timeout: 15_000 })])
        return { image: readFileSync(small).toString('base64'), words, area: { x: a.x, y: a.y, w: a.width, h: a.height } }
      } catch { throw new Error('I could not see the screen. Allow Asistoo under Screen Recording in System Settings, Privacy & Security, and start it again') } finally { own.unseen(false); rmSync(dir, { recursive: true, force: true }) }
    },
    async shortcuts() { only(); return (await run('/usr/bin/shortcuts', ['list'], { timeout: 10_000 })).stdout.split('\n').map((x) => x.trim()).filter(Boolean) },
    async shortcut(name) { only(); await run('/usr/bin/shortcuts', ['run', name], { timeout: 120_000 }).catch(() => { throw new Error('The shortcut did not finish') }) },
    async arrange(what, apps) {
      only()
      own.hide()
      const put = async (path: string, where: string) => {
        if (path) { const e = await shell.openPath(path); if (e) throw new Error(e) }
        // An app that has just been opened needs a moment until its window is there.
        for (let i = 0; ; i++) {
          await new Promise((r) => setTimeout(r, i ? 500 : 250))
          try { return void await osa(MOVE, path, where, ...spot(where, own.area()).map(String)) } catch (e) { if (/-1743|-25211|1002|assistive|not (?:authori[sz]ed|allowed)/i.test(String(e))) throw new Error('Allow Asistoo under Accessibility in System Settings, Privacy & Security'); if (i >= (path ? 8 : 0)) throw new Error('That window could not be moved') }
        }
      }
      if (what === 'beside') { await put(apps[0]!, 'left'); await put(apps[1]!, 'right') } else await put(apps[0] ?? '', what)
    },
    async selection() { if (!mac) return []; return (await osa('tell application "Finder"\nset out to ""\nrepeat with f in (get selection)\nset out to out & POSIX path of (f as alias) & linefeed\nend repeat\nreturn out\nend tell').catch((e) => { throw MAY(e, 'to control the Finder under Automation') })).split('\n').map((x) => x.trim().replace(/(.)\/$/, '$1')).filter(Boolean) },
    async reveal(path) { shell.showItemInFolder?.(path) },
    async emptyBin() { only(); await osa('tell application "Finder" to empty trash').catch((e) => { throw MAY(e, 'to control the Finder under Automation') }) },
    async page() {
      only()
      const open = (await osa(`set l to {}\nrepeat with n in {${BROWSERS.map((b) => `"${b[0]}"`).join(', ')}}\nif application (n as text) is running then set end of l to (n as text)\nend repeat\nset text item delimiters to ","\nreturn l as text`)).split(',').filter(Boolean)
      if (!open.length) throw new Error('No browser is open')
      const front = open.length > 1 ? await osa('tell application "System Events" to return name of first process whose frontmost is true').catch(() => '') : '', app = open.find((n) => n === front) ?? open[0]!, tab = BROWSERS.find((b) => b[0] === app)![1]
      const out = await osa(`tell application "${app}"\nif (count of windows) is 0 then return ""\nreturn (URL of ${tab} of front window) & linefeed & (${app === 'Safari' ? 'name' : 'title'} of ${tab} of front window)\nend tell`).catch((e) => { throw MAY(e, `to control ${app} under Automation`) }), [url = '', ...title] = out.split('\n')
      if (!url) throw new Error('No web page is open in the browser')
      return { url, title: title.join(' ').trim() || url }
    },
    showingVideo: async () => mac && keepsScreenOn((await run('/usr/bin/pmset', ['-g', 'assertions'], { timeout: 3000 }).catch(() => ({ stdout: '' }))).stdout)
  }
}
