import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { toDay } from '@shared/dates'
import { migrate } from '../db/migrations'
import { openApp, openEncrypted, rekey, type Db, type Key } from '../db/open'

/** Wraps the operating system's secure storage, so tests can supply their own. */
export interface SecretBox { available(): boolean; seal(text: string): Buffer; open(data: Buffer): string }

const KEEP_DAILY = 7
const dropDb = (file: string) => { for (const end of ['', '-wal', '-shm', '-journal']) rmSync(file + end, { force: true }) }

/** Owns the data folder: the key, the live database, and every copy of it. */
export class Vault {
  db!: Db
  private key!: { raw: Buffer }
  readonly file: string
  private keyFile: string
  readonly backupDir: string

  constructor(private dir: string, private box: SecretBox) {
    this.file = join(dir, 'asistoo.db')
    this.keyFile = join(dir, 'key.bin')
    this.backupDir = join(dir, 'backups')
  }

  open() {
    mkdirSync(this.backupDir, { recursive: true, mode: 0o700 })
    if (!this.box.available()) throw new Error('Secure storage is not available on this computer, so your data cannot be protected.')
    if (existsSync(this.keyFile)) this.key = { raw: Buffer.from(this.box.open(readFileSync(this.keyFile)), 'hex') }
    else {
      // Making a new key next to existing data would lock that data away for good.
      if (existsSync(this.file)) throw new Error('The key for your data is missing. Nothing was changed. Restore the file key.bin, or move the data folder away and restore a backup.')
      this.key = { raw: randomBytes(32) }
      writeFileSync(this.keyFile, this.box.seal(this.key.raw.toString('hex')), { mode: 0o600 })
    }
    // A restore that stopped halfway leaves only the previous copy: put it back.
    if (!existsSync(this.file) && existsSync(this.previous)) renameSync(this.previous, this.file)
    this.db = openApp(this.file, this.key)
  }

  private get previous() { return join(this.dir, 'before-restore.db') }

  close() { if (this.db?.open) this.db.close() }

  private copyTo(file: string, key?: Key) {
    const tmp = `${file}.part`
    dropDb(tmp)
    try {
      this.db.prepare('VACUUM INTO ?').run(tmp)
      if (key) {
        const copy = openEncrypted(tmp, this.key, true)
        try { rekey(copy, key) } finally { copy.close() }
      }
      const check = openEncrypted(tmp, key ?? this.key, true)
      try { if (check.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('The backup copy did not pass its check') } finally { check.close() }
      renameSync(tmp, file)
    } finally { dropDb(tmp) }
  }

  /** A portable backup, locked with the user's password instead of this computer's key. */
  backup(file: string, password: string) {
    if (password.length < 8) throw new Error('Use a password of at least 8 characters')
    this.copyTo(file, { password })
  }

  restore(file: string, password: string) {
    const incoming = join(this.dir, 'incoming.db')
    dropDb(incoming)
    let source: Db
    try { source = openEncrypted(file, { password }, true) } catch { throw new Error('That password does not open this backup, or the file is damaged') }
    try {
      if (!source.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'tasks'`).get()) throw new Error('This file is not an Asistoo backup')
      source.prepare('VACUUM INTO ?').run(incoming)
    } finally { source.close() }
    try {
      const copy = openEncrypted(incoming, { password }, true)
      try {
        if (copy.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('This backup is damaged')
        migrate(copy)
        rekey(copy, this.key)
      } finally { copy.close() }
      openEncrypted(incoming, this.key, true).close()
    } catch (e) { dropDb(incoming); throw e }

    this.db.pragma('wal_checkpoint(TRUNCATE)')
    this.db.close()
    dropDb(this.previous)
    renameSync(this.file, this.previous)
    for (const end of ['-wal', '-shm']) rmSync(this.file + end, { force: true })
    try {
      renameSync(incoming, this.file)
      this.db = openApp(this.file, this.key)
    } catch (e) {
      dropDb(this.file)
      renameSync(this.previous, this.file)
      this.db = openApp(this.file, this.key)
      throw e
    }
  }

  private dailies() {
    return existsSync(this.backupDir) ? readdirSync(this.backupDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort() : []
  }
  lastDaily(): string | null {
    const last = this.dailies().at(-1)
    return last ? statSync(join(this.backupDir, last)).mtime.toISOString() : null
  }
  /** One copy a day, for mistakes and file damage. It uses this computer's key, so it does not replace a real backup. */
  daily(now = new Date()) {
    const file = join(this.backupDir, `${toDay(now)}.db`)
    if (existsSync(file)) return
    this.copyTo(file)
    for (const old of this.dailies().slice(0, -KEEP_DAILY)) rmSync(join(this.backupDir, old))
  }

  /** Gives space back that is no longer used, when there is a lot of it. */
  tidy() {
    const n = (k: string) => this.db.pragma(k, { simple: true }) as number, free = n('freelist_count')
    if (free * n('page_size') < 8e6 || free < n('page_count') / 4) return
    this.db.exec('VACUUM'); this.db.pragma('wal_checkpoint(TRUNCATE)')
  }
  /** Removes everything, including copies and the key, then starts empty. */
  wipe() {
    this.close()
    dropDb(this.file)
    dropDb(this.previous)
    rmSync(this.backupDir, { recursive: true, force: true })
    rmSync(this.keyFile, { force: true })
    this.open()
  }
}
