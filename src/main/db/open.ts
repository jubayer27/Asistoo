import Database from 'better-sqlite3-multiple-ciphers'
import { limits } from '../services/power'
import { migrate } from './migrations'

export type Db = InstanceType<typeof Database>

/** A device key is 32 random bytes; a password is text the user chose for a backup. */
export type Key = { raw: Buffer } | { password: string }

const keyText = (key: Key) =>
  'raw' in key ? `"x'${key.raw.toString('hex')}'"` : `'${key.password.replaceAll("'", "''")}'`

/** Opens an encrypted file. Throws when the key is wrong or the file is damaged. */
export function openEncrypted(file: string, key: Key, mustExist = false): Db {
  const db = new Database(file, { fileMustExist: mustExist })
  try {
    db.pragma("cipher='sqlcipher'")
    db.pragma(`key=${keyText(key)}`)
    db.prepare('SELECT count(*) FROM sqlite_master').get()
    return db
  } catch (e) {
    db.close()
    throw e
  }
}

/** Writes one entry of the search index, in place of the old one. */
export function putSearch(db: Db, kind: string, ref: string, title: string, body: string) {
  db.prepare('DELETE FROM search_index WHERE rowid = (SELECT row FROM search_ref WHERE kind = ? AND ref = ?)').run(kind, ref)
  const { lastInsertRowid } = db.prepare('INSERT INTO search_index (kind, ref, title, body) VALUES (?, ?, ?, ?)').run(kind, ref, title, body)
  db.prepare('INSERT OR REPLACE INTO search_ref VALUES (?, ?, ?)').run(kind, ref, lastInsertRowid)
}

export const rekey = (db: Db, key: Key) => { db.pragma(`rekey=${keyText(key)}`) }

export function openApp(file: string, key: Key): Db {
  const db = openEncrypted(file, key)
  try {
    db.pragma('journal_mode=WAL')
    // Safe together with the line above: a power cut can lose the last moment, but never damages the file.
    db.pragma('synchronous=NORMAL')
    db.pragma('temp_store=MEMORY')
    db.pragma(`cache_size=${-limits().cache * 1024}`)
    db.pragma('foreign_keys=ON')
    db.pragma('secure_delete=ON')
    migrate(db)
    return db
  } catch (e) {
    db.close()
    throw e
  }
}
