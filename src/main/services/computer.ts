import { execFile } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'

/** The only things the assistant can do to the computer. There is no way to run other commands. */
export interface Computer {
  canControl: boolean
  apps(): { name: string; path: string }[]
  open(path: string): Promise<void>
  openUrl(url: string): Promise<void>
  quit(app: string): Promise<void>
  /** Returns the volume from before, so it can be put back. */
  volume(change: number | 'up' | 'down' | 'mute' | 'unmute'): Promise<{ level: number; muted: boolean }>
  screenOff(): Promise<void>
  /** Whether another app keeps the screen on, as a film or a video call does. */
  showingVideo(): Promise<boolean>
}

const run = promisify(execFile)
/** Reads the system's own list of what keeps the screen on. Asistoo itself does not count. */
export const keepsScreenOn = (list: string) => list.split('\n').some((l) => /^\s*pid \d+\(/.test(l) && /\b(?:PreventUserIdleDisplaySleep|NoDisplaySleepAssertion)\b/.test(l) && !/^\s*pid \d+\((?:Asistoo|Electron|caffeinate|powerd|Amphetamine)/.test(l))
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

export function thisComputer(shell: { openPath(p: string): Promise<string>; openExternal(u: string): Promise<void> }): Computer {
  const mac = process.platform === 'darwin', only = () => { if (!mac) throw new Error('That works only on a Mac for now') }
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
    showingVideo: async () => mac && keepsScreenOn((await run('/usr/bin/pmset', ['-g', 'assertions'], { timeout: 3000 }).catch(() => ({ stdout: '' }))).stdout)
  }
}
