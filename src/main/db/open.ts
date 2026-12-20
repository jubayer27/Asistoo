import Database from 'better-sqlite3-multiple-ciphers'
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

export const rekey = (db: Db, key: Key) => { db.pragma(`rekey=${keyText(key)}`) }

export function openApp(file: string, key: Key): Db {
  const db = openEncrypted(file, key)
  try {
    db.pragma('journal_mode=WAL')
    db.pragma('foreign_keys=ON')
    db.pragma('secure_delete=ON')
    migrate(db)
    return db
  } catch (e) {
    db.close()
    throw e
  }
}
