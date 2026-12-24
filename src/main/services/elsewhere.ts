import { execFile } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { readFile, statfs } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { promisify } from 'node:util'
import { inflateRawSync } from 'node:zlib'
import type { Computer } from './computer'

export type Runner = (file: string, args: string[], env?: Record<string, string>) => Promise<string>
type Shell = { showItemInFolder?(p: string): void; openPath(p: string): Promise<string>; openExternal(u: string): Promise<void> }
type Own = { read(): Promise<string>; write(text: string): Promise<void>; hide(): void; area(): { x: number; y: number; width: number; height: number } }
const real: Runner = async (file, args, env) => (await promisify(execFile)(file, args, { timeout: 30_000, maxBuffer: 8e6, windowsHide: true, env: { ...process.env, ...env } })).stdout.trim()
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), NOT = 'That is not possible on this computer yet', ls = (d: string) => { try { return readdirSync(d, { withFileTypes: true }) } catch { return [] } }
const stamp = () => { const d = new Date(), two = (n: number) => String(n).padStart(2, '0'); return `Screenshot ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} at ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.png` }

/** Parts of Windows that have no command of their own. */
const USER = `Add-Type -Name U -Namespace A -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern IntPtr PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'\n`
const AUDIO = `Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IVol { int a(); int b(); int c(); int d(); int SetMasterVolumeLevelScalar(float l, Guid g); int e(); int GetMasterVolumeLevelScalar(out float l); int f(); int g(); int h(); int i(); int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, Guid g); int GetMute(out bool m); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IDev { int Activate(ref Guid id, int c, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IEnum { int f(); int GetDefaultAudioEndpoint(int flow, int role, out IDev d); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Enumerator { }
public class Vol { static IVol V() { IDev d; Marshal.ThrowExceptionForHR(((IEnum)(new Enumerator())).GetDefaultAudioEndpoint(0, 1, out d)); Guid id = typeof(IVol).GUID; object o; Marshal.ThrowExceptionForHR(d.Activate(ref id, 23, IntPtr.Zero, out o)); return (IVol)o; }
 public static float Level { get { float l; V().GetMasterVolumeLevelScalar(out l); return l; } set { V().SetMasterVolumeLevelScalar(value, Guid.Empty); } }
 public static bool Mute { get { bool m; V().GetMute(out m); return m; } set { V().SetMute(value, Guid.Empty); } } }
'@
`
/** The programs of a Linux desktop. The path is the name by which the system starts one. */
export function linuxApps(dirs = [join(homedir(), '.local/share/applications'), '/usr/share/applications', '/var/lib/flatpak/exports/share/applications', '/var/lib/snapd/desktop/applications']) {
  const out = new Map<string, string>()
  for (const d of dirs) for (const f of ls(d)) if (f.name.endsWith('.desktop')) {
    let t = ''
    try { t = readFileSync(join(d, f.name), 'utf8').split(/\n\[/)[0]! } catch { continue }
    const name = t.match(/^Name=(.+)$/m)?.[1]?.trim()
    if (name && !/^(?:NoDisplay|Hidden)=true/m.test(t) && !out.has(name)) out.set(name, `app:${basename(f.name, '.desktop')}`)
  }
  return [...out].map(([name, path]) => ({ name, path })).sort((a, b) => a.name.localeCompare(b.name))
}
/** The words of a Word document. It is a zip file, and the text is in one part of it. */
export function wordText(b: Buffer): string {
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])), bad = () => new Error('This file could not be read. It may be damaged or protected with a password.')
  if (end < 0) throw bad()
  for (let n = b.readUInt16LE(end + 10), at = b.readUInt32LE(end + 16); n > 0; n--) {
    const long = b.readUInt16LE(at + 28), name = b.toString('utf8', at + 46, at + 46 + long)
    if (name === 'word/document.xml') {
      const h = b.readUInt32LE(at + 42), from = h + 30 + b.readUInt16LE(h + 26) + b.readUInt16LE(h + 28), raw = b.subarray(from, from + b.readUInt32LE(at + 20)), xml = (b.readUInt16LE(at + 10) === 8 ? inflateRawSync(raw, { maxOutputLength: 50_000_000 }) : raw).toString('utf8')
      return xml.replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*>|<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim()
    }
    at += 46 + long + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32)
  }
  throw bad()
}
/** Files whose name holds all the words, newest first. */
export function findNames(home: string, words: string[], most = 40_000): string[] {
  const out: { f: string; t: number }[] = [], todo = [home], low = words.map((w) => w.toLowerCase()); let seen = 0
  while (todo.length && seen < most) for (const d = todo.shift()!, l = ls(d), i = { n: 0 }; i.n < l.length && seen < most; i.n++, seen++) {
    const x = l[i.n]!, f = join(d, x.name)
    if (x.name.startsWith('.') || /^(?:node_modules|AppData|Library|snap)$/.test(x.name)) continue
    if (low.every((w) => x.name.toLowerCase().includes(w))) { try { out.push({ f, t: statSync(f).mtimeMs }) } catch { /* it is gone */ } }
    if (x.isDirectory()) todo.push(f)
  }
  return out.sort((a, b) => b.t - a.t).map((x) => x.f).slice(0, 300)
}

/** What Windows and Linux can do, with what comes with them. Names and texts reach a script only as values, never as part of it. */
export function elsewhere(system: 'win32' | 'linux', shell: Shell, own: Own, apps: () => { name: string; path: string }[], run: Runner = real, home = homedir()): Computer {
  const win = system === 'win32', ps = (script: string, env: Record<string, string> = {}) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference='Stop'\n${script}`], env)
  /** The first of these programs that is there does it. */
  const first = async (tries: [string, string[]][], need: string) => { for (const [f, a] of tries) try { return await run(f, a) } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('That did not work') } throw new Error(`This needs the program ${need}. Install it with the software manager of your system`) }
  const key = (k: number) => ps(`${USER}[A.U]::keybd_event(${k},0,0,[UIntPtr]::Zero); [A.U]::keybd_event(${k},0,2,[UIntPtr]::Zero)`)
  const settings = async (page: string, what: string) => { await shell.openExternal(`ms-settings:${page}`); return `Windows does not let apps change ${what}, so I opened its settings.` }
  let list: { name: string; path: string }[] = [], read = 0
  const open = async (path: string) => { if (path.startsWith('app:')) return void await run('gtk-launch', [path.slice(4)]); const e = await shell.openPath(path); if (e) throw new Error(e) }
  return {
    canControl: true,
    apps() { if (Date.now() - read > 60_000) { list = win ? apps() : linuxApps(); read = Date.now() } return list },
    open, openUrl: (u) => shell.openExternal(u),
    async quit(app) {
      if (win) { if ((await ps(`$n=$env:A_APP; $l=@(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.Description -eq $n -or $_.ProcessName -eq $n -or ($_.Description -and $n.StartsWith($_.Description)) -or ($n -and $_.Description -like ('*'+[WildcardPattern]::Escape($n)+'*'))) }); $l | ForEach-Object { [void]$_.CloseMainWindow() }; $l.Count`, { A_APP: app })) === '0') throw new Error(`${app} is not open`) } else await first([['wmctrl', ['-c', app]]], 'wmctrl')
    },
    async running() {
      const l = win ? await ps('Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { if ($_.Description) { $_.Description } else { $_.ProcessName } } | Sort-Object -Unique') : (await first([['wmctrl', ['-lx']]], 'wmctrl')).split('\n').map((x) => x.trim().split(/\s+/)[2]?.split('.').at(-1) ?? '').join('\n')
      return [...new Set(l.split(/\r?\n/).map((x) => x.trim()).filter((x) => x && !/^(?:Asistoo|Electron|Windows Explorer|Explorer|TextInputHost|ApplicationFrameHost|Application Frame Host|N\/A)$/i.test(x)))]
    },
    async volume(change) {
      const [level, muted] = win ? (await ps(`${AUDIO}[math]::Round([Vol]::Level*100); [Vol]::Mute`)).split(/\s+/) : [(await first([['pactl', ['get-sink-volume', '@DEFAULT_SINK@']]], 'pactl')).match(/(\d+)%/)?.[1], /yes/.test(await run('pactl', ['get-sink-mute', '@DEFAULT_SINK@'])) ? 'True' : 'False']
      if (!Number.isFinite(Number(level))) throw new Error('The current sound output has no volume control')
      const before = { level: Number(level), muted: muted === 'True' }
      if (change === 'mute' || change === 'unmute') { const on = change === 'mute'; await (win ? ps(`${AUDIO}[Vol]::Mute=$${on}`) : run('pactl', ['set-sink-mute', '@DEFAULT_SINK@', on ? '1' : '0'])) }
      else { const n = Math.round(Math.min(100, Math.max(0, change === 'up' ? before.level + 12 : change === 'down' ? before.level - 12 : change))); await (win ? ps(`${AUDIO}[Vol]::Level=${n / 100}${n ? '; [Vol]::Mute=$false' : ''}`) : run('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `${n}%`])) }
      return before
    },
    async screenOff() { await (win ? ps(`${USER}[void][A.U]::PostMessage([IntPtr]0xffff,0x112,[IntPtr]0xF170,[IntPtr]2)`) : first([['xset', ['dpms', 'force', 'off']]], 'xset')) },
    async music(what) {
      if (win) { if (what === 'name') throw new Error(NOT); await key({ play: 0xb3, pause: 0xb3, next: 0xb0, previous: 0xb1 }[what]); return '' }
      const r = await first([['playerctl', what === 'name' ? ['metadata', '--format', '{{title}}, by {{artist}}'] : [what]]], 'playerctl')
      return what === 'name' ? `This is ${r}.` : ''
    },
    async system(what) {
      switch (what) {
        case 'storage': { const s = await statfs(home), gb = (n: number) => Math.round((n * s.bsize) / 1e9); return `${gb(s.bavail)} GB of ${gb(s.blocks)} GB is free.` }
        case 'screenshot': {
          own.hide(); await wait(250); const f = join(home, 'Desktop', stamp())
          if (win) await ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save((Join-Path ([Environment]::GetFolderPath('Desktop')) $env:A_FILE))`, { A_FILE: basename(f) })
          else await first([['gnome-screenshot', ['-f', f]], ['spectacle', ['-b', '-n', '-o', f]], ['grim', [f]], ['scrot', [f]]], 'gnome-screenshot')
          return 'Took a screenshot. It is on your desktop'
        }
        case 'lock': own.hide(); await (win ? run('rundll32.exe', ['user32.dll,LockWorkStation']) : run('loginctl', ['lock-session'])); return ''
        case 'sleep': await (win ? run('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']) : run('systemctl', ['suspend'])); return ''
        case 'restart': case 'shutdown': await (win ? run('shutdown.exe', [what === 'restart' ? '/r' : '/s', '/t', '5']) : run('systemctl', [what === 'restart' ? 'reboot' : 'poweroff'])); return ''
        case 'dark': case 'light': {
          if (win) for (const v of ['AppsUseLightTheme', 'SystemUsesLightTheme']) await run('reg.exe', ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', '/v', v, '/t', 'REG_DWORD', '/d', what === 'light' ? '1' : '0', '/f'])
          else await first([['gsettings', ['set', 'org.gnome.desktop.interface', 'color-scheme', what === 'dark' ? 'prefer-dark' : 'default']]], 'gsettings')
          return ''
        }
        case 'brighter': case 'dimmer': {
          const step = what === 'brighter' ? 15 : -15
          if (win) await ps(`$n=(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness | Select-Object -First 1).CurrentBrightness; $m=Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods | Select-Object -First 1; Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{Timeout=[uint32]1; Brightness=[byte][math]::Max(5,[math]::Min(100,$n+(${step})))} | Out-Null`).catch(() => { throw new Error('This screen does not let apps change its brightness') })
          else await first([['brightnessctl', ['set', what === 'brighter' ? '15%+' : '15%-']]], 'brightnessctl')
          return ''
        }
        case 'battery': {
          const [n, on] = win ? (await ps('$b=Get-CimInstance Win32_Battery | Select-Object -First 1; if ($b) { "$($b.EstimatedChargeRemaining) $($b.BatteryStatus -ne 1)" }')).split(/\s+/) : (() => { const d = ls('/sys/class/power_supply').find((x) => /^BAT/.test(x.name)); if (!d) return []; const at = (f: string) => readFileSync(join('/sys/class/power_supply', d.name, f), 'utf8').trim(); return [at('capacity'), String(at('status') !== 'Discharging')] })()
          return n ? `The battery is at ${n} percent${/true/i.test(on ?? '') ? ' and plugged in' : ''}.` : 'This computer has no battery.'
        }
        case 'wifi_on': case 'wifi_off': if (win) return settings('network-wifi', 'Wi-Fi'); await first([['nmcli', ['radio', 'wifi', what === 'wifi_on' ? 'on' : 'off']]], 'nmcli'); return ''
        case 'quiet_on': case 'quiet_off': if (win) return settings('notifications', 'Do Not Disturb'); await first([['gsettings', ['set', 'org.gnome.desktop.notifications', 'show-banners', String(what === 'quiet_off')]]], 'gsettings'); return ''
      }
      throw new Error(NOT)
    },
    clipboard: () => own.read(), copy: (t) => own.write(t),
    async type(text) {
      const before = await own.read()
      own.hide(); await own.write(text)
      try { await wait(250); await (win ? ps(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^v')`) : first([['xdotool', ['key', '--clearmodifiers', 'ctrl+v']], ['wtype', ['-M', 'ctrl', 'v', '-m', 'ctrl']]], 'xdotool')); await wait(400) } finally { await own.write(before) }
    },
    async files(what, name) {
      if (what === 'folder') return [name.toLowerCase() === 'home' ? home : join(home, name.charAt(0).toUpperCase() + name.slice(1).toLowerCase())]
      if (what === 'last') { const d = join(home, 'Downloads'); return ls(d).filter((f) => !f.name.startsWith('.') && !/\.(?:crdownload|download|part|tmp)$/i.test(f.name)).map((f) => join(d, f.name)).map((f) => ({ f, t: statSync(f).mtimeMs })).sort((a, b) => b.t - a.t).map((x) => x.f).slice(0, 1) }
      const words = name.split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => w && !/^(?:the|my|a|of|for|and|file)$/i.test(w)).slice(0, 6)
      return words.length ? findNames(home, words) : []
    },
    async read(path) {
      if (statSync(path).size > 50_000_000) throw new Error('That file is larger than 50 MB.')
      const kind = extname(path).toLowerCase()
      if (/^\.(?:txt|md|csv|tsv)$/.test(kind)) return (await readFile(path, 'utf8')).slice(0, 200_000)
      if (kind === '.docx') return wordText(await readFile(path)).slice(0, 200_000)
      if (kind === '.pdf' && !win) return first([['pdftotext', [path, '-']]], 'pdftotext')
      throw new Error(win ? 'On Windows I can read Word and text files. PDF files and photos work only on a Mac for now.' : 'I can read PDF, Word and text files here.')
    },
    look: async () => { throw new Error('Looking at the screen works only on a Mac for now') }, shortcuts: async () => [], shortcut: async () => { throw new Error('Shortcuts are only on a Mac') },
    page: async () => { throw new Error('Reading the open web page works only on a Mac for now') }, showingVideo: async () => false, selection: async () => [],
    async arrange(what, names) {
      own.hide()
      const a = own.area(), half = Math.floor(a.width / 2), spot = (w: string) => w === 'left' ? [a.x, a.y, half, a.height] : w === 'right' ? [a.x + half, a.y, a.width - half, a.height] : [a.x, a.y, a.width, a.height]
      const put = async (path: string, w: string) => {
        if (path) { await open(path); await wait(1500) }
        const s = spot(w).map(Math.round)
        if (win) await ps(`${USER}$h=[A.U]::GetForegroundWindow(); [void][A.U]::ShowWindow($h,${w === 'full' ? 3 : 9}); ${w === 'full' ? '' : `[void][A.U]::SetWindowPos($h,[IntPtr]::Zero,${s.join(',')},0x44)`}`)
        else { await first([['wmctrl', ['-r', ':ACTIVE:', '-b', `${w === 'full' ? 'add' : 'remove'},${w === 'full' ? 'fullscreen' : 'maximized_vert,maximized_horz'}`]]], 'wmctrl'); if (w !== 'full') await run('wmctrl', ['-r', ':ACTIVE:', '-e', `0,${s.join(',')}`]) }
      }
      if (what === 'beside') { await put(names[0]!, 'left'); await put(names[1]!, 'right') } else await put(names[0] ?? '', what)
    },
    async reveal(path) { shell.showItemInFolder?.(path) },
    async emptyBin() { await (win ? ps('Clear-RecycleBin -Force -ErrorAction SilentlyContinue') : run('gio', ['trash', '--empty'])) }
  }
}
