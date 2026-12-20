import { mkdtempSync, readFileSync, readdirSync, rmSync, existsSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseCapture } from '@shared/capture'
import { nextDue, timeLabel } from '@shared/dates'
import { Store } from '../src/main/services/store'
import { Vault, type SecretBox } from '../src/main/services/vault'

const box: SecretBox = { available: () => true, seal: (t) => Buffer.from(t).reverse(), open: (b) => Buffer.from(b).reverse().toString() }
const NOW = new Date(2026, 11, 17, 10, 30) // a Thursday
let dir: string, vault: Vault, store: Store
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'asistoo-')); vault = new Vault(dir, box); vault.open(); store = new Store(vault.db, () => NOW) })
afterEach(() => { vault.close(); rmSync(dir, { recursive: true, force: true }) })

describe('typed capture', () => {
  const p = (s: string) => parseCapture(s, NOW)
  it('reads dates, times and priority', () => {
    expect(p('Call Rahim tomorrow at 4pm !high')).toEqual({ title: 'Call Rahim', dueDate: '2026-12-18', dueTime: '16:00', priority: 3 })
    expect(p('Pay rent 5 Jan')).toMatchObject({ title: 'Pay rent', dueDate: '2027-01-05' })
    expect(p('Meet on friday 14:30')).toMatchObject({ title: 'Meet', dueDate: '2026-12-18', dueTime: '14:30' })
    expect(p('Report thursday')).toMatchObject({ dueDate: '2026-12-24' })
    expect(p('Check in 2 weeks')).toMatchObject({ title: 'Check', dueDate: '2026-12-31' })
    expect(p('Midnight 12am')).toMatchObject({ dueTime: '00:00', dueDate: '2026-12-18' })
  })
  it('leaves ordinary words and impossible dates alone', () => {
    expect(p('Buy 3 notebooks')).toMatchObject({ title: 'Buy 3 notebooks', dueDate: null, dueTime: null })
    expect(p('Party 31 feb')).toMatchObject({ title: 'Party 31 feb', dueDate: null })
    expect(p('tomorrow').title).toBe('tomorrow')
  })
})

describe('repeats', () => {
  it('moves past today and handles month ends and weekends', () => {
    expect(nextDue('2026-12-01', 'daily', '2026-12-17')).toBe('2026-12-18')
    expect(nextDue('2026-12-17', 'weekly', '2026-12-17')).toBe('2026-12-24')
    expect(nextDue('2027-01-31', 'monthly', '2027-01-31')).toBe('2027-02-28')
    expect(nextDue('2026-12-18', 'weekdays', '2026-12-18')).toBe('2026-12-21')
    expect(nextDue('2026-12-18', 'weekdays', '2026-12-20')).toBe('2026-12-21')
    expect(nextDue('2026-12-25', 'daily', '2026-12-17')).toBe('2026-12-26')
  })
  it('creates the next task once and takes it back on reopen', () => {
    const t = store.createTask({ title: 'News', dueDate: '2026-12-17', repeat: 'daily' })
    store.setTaskDone(t.id, true); store.setTaskDone(t.id, true)
    expect(store.listTasks('open').map((x) => x.dueDate)).toEqual(['2026-12-18'])
    store.setTaskDone(t.id, false)
    expect(store.listTasks('open').map((x) => x.id)).toEqual([t.id])
  })
})

describe('tasks and notes', () => {
  it('ranks late before today before high priority, and explains why', () => {
    store.createTask({ title: 'someday' }); store.createTask({ title: 'big', priority: 3 })
    store.createTask({ title: 'today', dueDate: '2026-12-17', priority: 3 }); store.createTask({ title: 'late', dueDate: '2026-12-15' })
    store.createTask({ title: 'missed', dueDate: '2026-12-17', dueTime: '09:00' }); store.createTask({ title: 'next', dueDate: '2026-12-20' })
    const d = store.todayData()
    expect(d.attention.map((a) => [a.task!.title, a.reason])).toEqual([['late', '2 days late'], ['missed', `Was due ${timeLabel('09:00')}`], ['today', 'Due today'], ['big', 'High priority']])
    expect(d.upcoming.map((t) => t.title)).toEqual(['next'])
  })
  it('keeps dates consistent', () => {
    const t = store.createTask({ title: 'x', dueTime: '12:00' })
    expect(t.dueDate).toBe('2026-12-17')
    expect(store.updateTask(t.id, { dueDate: null })).toMatchObject({ dueDate: null, dueTime: null })
    expect(store.updateTask(t.id, { repeat: 'weekly' }).dueDate).toBe('2026-12-17')
  })
  it('rejects bad input', () => {
    expect(() => store.createTask({ title: '  ' })).toThrow()
    expect(() => store.createTask({ title: 'a', evil: 1 } as never)).toThrow()
    expect(() => store.createTask({ title: 'a', dueDate: 'soon' })).toThrow()
  })
  it('links a task to a note, and survives delete and undo', () => {
    const n = store.createNote({ title: 'Plan' }), t = store.createTask({ title: 'Do it', noteId: n.id })
    expect(store.tasksForNote(n.id).map((x) => x.id)).toEqual([t.id])
    store.deleteNote(n.id); expect(store.getTask(t.id)!.noteId).toBeNull()
    store.restoreNote(n.id); expect(store.getTask(t.id)!.noteId).toBe(n.id)
  })
  it('reminds once, and again after the time moves', () => {
    const t = store.createTask({ title: 'call', dueDate: '2026-12-17', dueTime: '10:30' })
    expect(store.takeReminders()).toHaveLength(1); expect(store.takeReminders()).toHaveLength(0)
    store.updateTask(t.id, { dueTime: '10:15' }); expect(store.takeReminders()).toHaveLength(1)
  })
  it('removes only sample records', () => {
    store.createTask({ title: 'mine' }); store.addSample(); store.addSample()
    expect(store.counts().notes).toBe(3)
    const daily = store.listTasks('open').find((t) => t.repeat === 'daily')!
    store.setTaskDone(daily.id, true)
    store.removeSample()
    expect(store.counts()).toEqual({ tasks: 1, notes: 0, people: 0, hasSample: false })
  })
})

describe('search', () => {
  it('finds parts of words, short words, tags and Bangla, and skips deleted items', () => {
    store.createNote({ title: 'ভিসা তথ্য', body: 'বিশ্ববিদ্যালয়ের কাগজ' })
    const n = store.createNote({ title: 'UK intake', body: '100% "quoted" text', tags: ['students'] })
    const titles = (q: string) => store.search(q).map((h) => h.title)
    expect(titles('বিদ্যা')).toEqual(['ভিসা তথ্য'])
    expect(titles('uk')).toEqual(['UK intake']); expect(titles('ntak')).toEqual(['UK intake'])
    expect(titles('student')).toEqual(['UK intake']); expect(titles('"quoted"')).toEqual(['UK intake'])
    expect(titles('%')).toEqual(['UK intake']); expect(titles('uk intake')).toEqual(['UK intake']); expect(titles('AND OR')).toEqual([])
    store.updateNote(n.id, { title: 'Canada' }); expect(titles('uk')).toEqual([])
    store.deleteNote(n.id); expect(titles('canada')).toEqual([])
  })
})

describe('vault', () => {
  it('keeps data unreadable on disk and opens it again', () => {
    store.createNote({ title: 'SECRETWORD' }); vault.close()
    for (const f of readdirSync(dir).filter((f) => f.startsWith('asistoo.db'))) expect(readFileSync(join(dir, f)).includes('SECRETWORD')).toBe(false)
    vault.open(); expect(new Store(vault.db).listNotes()[0]!.title).toBe('SECRETWORD')
  })
  it('restores a password backup on another computer', () => {
    store.createTask({ title: 'keep me' })
    const file = join(dir, 'my.asistoo-backup'); vault.backup(file, "pa'ss word")
    const dir2 = mkdtempSync(join(tmpdir(), 'asistoo-')), other = new Vault(dir2, box); other.open()
    new Store(other.db).createTask({ title: 'old' })
    expect(() => other.restore(file, 'wrong password')).toThrow(/password/)
    expect(new Store(other.db).listTasks('open')[0]!.title).toBe('old')
    other.restore(file, "pa'ss word")
    expect(new Store(other.db).listTasks('open').map((t) => t.title)).toEqual(['keep me'])
    other.close(); other.open(); expect(new Store(other.db).counts().tasks).toBe(1)
    other.close(); rmSync(dir2, { recursive: true, force: true })
  })
  it('never replaces a missing key while data exists', () => {
    vault.close(); renameSync(join(dir, 'key.bin'), join(dir, 'k'))
    expect(() => vault.open()).toThrow(/missing/); expect(existsSync(join(dir, 'key.bin'))).toBe(false)
  })
  it('keeps seven daily copies', () => {
    for (let i = 1; i <= 9; i++) vault.daily(new Date(2026, 0, i))
    expect(readdirSync(vault.backupDir).sort()).toHaveLength(7); expect(readdirSync(vault.backupDir).sort()[0]).toBe('2026-01-03.db')
  })
  it('wipes everything', () => {
    store.createTask({ title: 'x' }); vault.daily(); vault.wipe()
    expect(new Store(vault.db).counts().tasks).toBe(0); expect(vault.lastDaily()).toBeNull()
  })
})
