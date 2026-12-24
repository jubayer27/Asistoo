import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { elsewhere, findNames, linuxApps, wordText } from '../src/main/services/elsewhere'

let dir: string, ran: { file: string; args: string[]; env?: Record<string, string> }[], answers: Record<string, string>, copied: string[], missing: string[], urls: string[]
const make = (system: 'win32' | 'linux') => elsewhere(system, { openPath: async () => '', openExternal: async (u) => { urls.push(u) } }, { read: async () => 'before', write: async (t) => { copied.push(t) }, hide: () => {}, area: () => ({ x: 0, y: 0, width: 1000, height: 800 }) }, () => [{ name: 'Notepad', path: 'C:\\n.lnk' }], async (file, args, env) => { if (missing.includes(file)) throw Object.assign(new Error('no'), { code: 'ENOENT' }); ran.push({ file, args, env }); return answers[Object.keys(answers).find((k) => `${file} ${args.join(' ')}`.includes(k)) ?? ''] ?? '' }, dir)
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'asistoo-')); ran = []; answers = {}; copied = []; missing = []; urls = [] })
afterEach(() => rmSync(dir, { recursive: true, force: true }))
/** A Word file as small as it can be. */
const docx = (xml: string) => { const n = Buffer.from('word/document.xml'), d = deflateRawSync(Buffer.from(xml)), h = Buffer.alloc(30), c = Buffer.alloc(46), e = Buffer.alloc(22); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(n.length, 26); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 10); e.writeUInt32LE(30 + n.length + d.length, 16); return Buffer.concat([h, n, d, c, n, e]) }

describe('Windows', () => {
  it('gives a name to the script only as a value', async () => {
    answers = { CloseMainWindow: '1' }; const evil = "Notepad'; Remove-Item C:\\ -Recurse; '"
    await make('win32').quit(evil)
    expect(ran[0]!.args.join(' ')).not.toContain('Remove-Item'); expect(ran[0]!.env).toEqual({ A_APP: evil })
    answers = { CloseMainWindow: '0' }; await expect(make('win32').quit('Paint')).rejects.toThrow('not open')
  })
  it('changes the volume and tells what it was', async () => {
    answers = { 'Round(': '40\nFalse' }
    expect(await make('win32').volume('up')).toEqual({ level: 40, muted: false }); expect(ran.at(-1)!.args.at(-1)).toContain('[Vol]::Level=0.52')
  })
  it('opens the settings where Windows allows nothing else', async () => { expect(await make('win32').system('wifi_off')).toMatch(/does not let apps change Wi-Fi/); expect(urls).toEqual(['ms-settings:network-wifi']) })
  it('lists the open apps without itself', async () => { answers = { 'Sort-Object': 'Asistoo\r\nNotepad\r\nWindows Explorer\r\nGoogle Chrome' }; expect(await make('win32').running!()).toEqual(['Notepad', 'Google Chrome']) })
  it('puts back what was copied after typing', async () => { await make('win32').type('Hello'); expect(copied).toEqual(['Hello', 'before']) })
  it('tells the battery', async () => { answers = { Win32_Battery: '80 True' }; expect(await make('win32').system('battery')).toBe('The battery is at 80 percent and plugged in.'); answers = {}; expect(await make('win32').system('battery')).toBe('This computer has no battery.') })
})
describe('Linux', () => {
  it('uses the first program that is there, and names what is missing', async () => {
    missing = ['gnome-screenshot', 'spectacle']; await make('linux').system('screenshot'); expect(ran[0]!.file).toBe('grim')
    missing = ['playerctl']; await expect(make('linux').music('play')).rejects.toThrow('needs the program playerctl')
  })
  it('finds the apps by the names people see', () => {
    writeFileSync(join(dir, 'org.a.desktop'), '[Desktop Entry]\nName=Files\nExec=x\n[Desktop Action new]\nName=New'); writeFileSync(join(dir, 'b.desktop'), '[Desktop Entry]\nName=Hidden one\nNoDisplay=true')
    expect(linuxApps([dir])).toEqual([{ name: 'Files', path: 'app:org.a' }])
  })
  it('starts one of them', async () => { await make('linux').open('app:org.a'); expect(ran[0]).toMatchObject({ file: 'gtk-launch', args: ['org.a'] }) })
})
describe('files on any computer', () => {
  it('finds them by name and leaves out what is not the user\'s', () => { mkdirSync(join(dir, 'Documents')); mkdirSync(join(dir, 'node_modules')); writeFileSync(join(dir, 'Documents/Visa form Nadia.docx'), ''); writeFileSync(join(dir, 'node_modules/visa.txt'), ''); expect(findNames(dir, ['visa']).map((x) => x.split(/[\\/]/).at(-1))).toEqual(['Visa form Nadia.docx']) })
  it('reads a Word document', () => { expect(wordText(docx('<w:p><w:t>Hello &amp; welcome</w:t></w:p><w:p><w:t>Second line</w:t></w:p>'))).toBe('Hello & welcome\nSecond line'); expect(() => wordText(Buffer.from('nothing'))).toThrow('could not be read') })
})
// On a real Windows or Linux computer, in the cloud. It only asks things and changes nothing that stays.
describe.runIf(process.env.REAL_COMPUTER && process.platform === 'win32')('a real Windows computer', () => {
  const c = () => elsewhere('win32', { openPath: async () => '', openExternal: async () => {} }, { read: async () => '', write: async () => {}, hide: () => {}, area: () => ({ x: 0, y: 0, width: 1000, height: 800 }) }, () => [])
  it('answers', async () => { expect(await c().system('battery')).toMatch(/battery/); expect(await c().system('storage')).toMatch(/GB is free/); expect(Array.isArray(await c().running!())).toBe(true) }, 60_000)
  it('understands the sound script, also without a sound device', async () => { await c().volume(30).catch((e: Error) => expect(e.message).not.toMatch(/CS\d{4}|ParserError/)) }, 60_000)
  it('understands the window and dark mode scripts', async () => { await c().system('dark'); await c().system('light'); await c().arrange('left', []).catch((e: Error) => expect(e.message).not.toMatch(/CS\d{4}|ParserError/)) }, 60_000)
})
