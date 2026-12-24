import type { Db } from '../db/open'

type Row = Record<string, any>
/** Everything that counts as configuration, with what identifies a row. cols: only these columns belong to it, and rows are never added or removed. */
const TABLES: { name: string; key: string[]; cols?: string[] }[] = [
  { name: 'settings', key: ['key'] }, { name: 'areas', key: ['id'] }, { name: 'pipelines', key: ['id'] }, { name: 'stages', key: ['id'] }, { name: 'fields', key: ['id'] }, { name: 'card_values', key: ['card_id', 'field_id'] },
  { name: 'labels', key: ['id'] }, { name: 'templates', key: ['id'] }, { name: 'news_sources', key: ['id'] }, { name: 'content_stages', key: ['id'] }, { name: 'topics', key: ['id'] }, { name: 'rules', key: ['id'] }, { name: 'routines', key: ['id'] }, { name: 'places', key: ['id'] },
  { name: 'tasks', key: ['id'], cols: ['area_id'] }, { name: 'notes', key: ['id'], cols: ['area_id'] }, { name: 'threads', key: ['id'], cols: ['label_id'] }, { name: 'cards', key: ['id'], cols: ['stage_id'] }, { name: 'content_items', key: ['id'], cols: ['stage_id'] },
  { name: 'accounts', key: ['id'], cols: ['name', 'signature', 'style'] }, { name: 'calendars', key: ['id'], cols: ['shown', 'is_default'] }
]
const all = (db: Db, t: (typeof TABLES)[number]) => new Map((db.prepare(`SELECT ${t.cols ? [...t.key, ...t.cols].join(', ') : '*'} FROM ${t.name}${t.name === 'settings' ? " WHERE key NOT IN ('voice_me', 'cloud', 'cloud_sent')" : ''}`).all() as Row[]).map((r) => [t.key.map((k) => r[k]).join('|'), r]))
export type Change = { table: string; was: Row | null; now: Row | null }
export type Picture = Map<string, Map<string, Row>>
/** names: look only at these tables, for work during which other things may change by themselves. */
export const picture = (db: Db, names?: string[]): Picture => new Map(TABLES.filter((t) => !names || names.includes(t.name)).map((t) => [t.name, all(db, t)]))

/** What is different since the picture was taken. */
export function changes(db: Db, before: Picture): Change[] {
  return TABLES.filter((t) => before.has(t.name)).flatMap((t) => {
    const was = before.get(t.name)!, now = all(db, t), out: Change[] = []
    for (const [k, r] of now) { const o = was.get(k); if (!o ? !t.cols : Object.keys(r).some((c) => r[c] !== o[c])) out.push({ table: t.name, was: o ?? null, now: r }) }
    if (!t.cols) for (const [k, o] of was) if (!now.has(k)) out.push({ table: t.name, was: o, now: null })
    return out
  })
}
const object = (v: unknown): Row | null => { try { const o = typeof v === 'string' && v.startsWith('{') ? JSON.parse(v) : null; return o && typeof o === 'object' ? o : null } catch { return null } }
/** The value to go back to, or undefined when it was changed again since. Settings that are kept together are compared one by one. */
function back(was: unknown, now: unknown, current: unknown): unknown {
  if (current === now) return was
  const [w, n, c] = [object(was), object(now), object(current)]
  if (!w || !n || !c) return undefined
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b), keys = Object.keys({ ...w, ...n }).filter((k) => !same(w[k], n[k]) && same(c[k], n[k]))
  return keys.length ? JSON.stringify({ ...c, ...Object.fromEntries(keys.map((k) => [k, w[k]])) }) : undefined
}
/** Takes changes back. What was changed again since then stays as it is. Returns whether everything could be taken back. */
export function revert(db: Db, list: Change[]): boolean {
  let whole = true
  const known = new Map(TABLES.map((t) => [t.name, t]))
  db.transaction(() => {
    db.pragma('defer_foreign_keys = ON')
    const at = (t: (typeof TABLES)[number], r: Row) => ({ sql: t.key.map((k) => `${k} = ?`).join(' AND '), args: t.key.map((k) => r[k]) })
    for (const c of list) {
      const t = known.get(c.table)
      if (!t || !c.was || c.now) continue
      const cols = Object.keys(c.was)
      db.prepare(`INSERT OR IGNORE INTO ${t.name} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((k) => c.was![k]))
    }
    for (const c of list) {
      const t = known.get(c.table)
      if (!t || !c.was || !c.now) continue
      const w = at(t, c.now), current = db.prepare(`SELECT * FROM ${t.name} WHERE ${w.sql}`).get(...w.args) as Row | undefined
      const set = Object.keys(c.was).filter((k) => c.was![k] !== c.now![k]).map((k): [string, unknown] => [k, current && back(c.was![k], c.now![k], current[k])])
      const cols = set.filter(([, v]) => v !== undefined)
      if (cols.length < set.length) whole = false
      if (cols.length) db.prepare(`UPDATE ${t.name} SET ${cols.map(([k]) => `${k} = ?`).join(', ')} WHERE ${w.sql}`).run(...cols.map(([, v]) => v), ...w.args)
    }
    for (const c of [...list].reverse()) {
      const t = known.get(c.table)
      if (!t || c.was || !c.now) continue
      const w = at(t, c.now)
      // Settings that are kept together may hold something else by now.
      if (t.name === 'settings' && (db.prepare(`SELECT value FROM settings WHERE ${w.sql}`).get(...w.args) as Row | undefined)?.value !== c.now.value) { whole = false; continue }
      db.prepare(`DELETE FROM ${t.name} WHERE ${w.sql}`).run(...w.args)
    }
  })()
  return whole
}
