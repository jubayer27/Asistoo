import { parseCapture } from '@shared/capture'
import { addDays, dayLabel, fromDay, toDay } from '@shared/dates'
import { dateIn } from '@shared/work'
import type { Db } from '../db/open'
import type { MailStore } from './mail-store'
import type { Store } from './store'

/** What the local AI found in an email. The text comes from somebody else, so it is only ever written down, never carried out. */
export interface Found { todo: string; due: string; note: string }

const EMPTY = /^(?:none|no|nothing|n\/?a|null|empty|not (?:stated|given|applicable)|-+)?[.!]?$/i
/** An answer is already asked for on the Email page and in the plan of the day. */
const ANSWER = /^(?:reply|respond|answer|write back|get back|acknowledge|thank|read|review the email|check the email|wait|no action)\b/i
const words = (s: string) => new Set((s.toLowerCase().match(/\p{N}{2,}|[\p{L}\p{M}]{3,}/gu) ?? []))
/** A model can make things up. What it says has to come from the email. */
const stands = (said: string, text: string) => { const w = [...words(said)], has = words(text); return w.length > 0 && w.filter((x) => has.has(x) || [...has].some((h) => h.length > 4 && x.length > 4 && h.slice(0, 5) === x.slice(0, 5))).length >= Math.ceil(w.length / 2) }

/** The day that the email itself names as the last one. Reading it here is surer than asking a small model to count days. */
function lastDay(text: string, today: string): string | null {
  const now = fromDay(today), days = new Set<string>()
  for (const [, p] of text.slice(0, 6000).matchAll(/\b(?:by|before|until|due|no later than|deadline(?: is|:)?)\s+(?:(?:on|the|this|is|coming) ){0,2}([^.!?;\n]{3,40})/gi)) {
    const words = p!.replace(/[,()]/g, ' ').replace(/(\d)(?:st|nd|rd|th)\b/gi, '$1'), day = dateIn(words, now)?.day ?? parseCapture(`x ${words}`, now).dueDate
    if (day && day >= today && day <= addDays(today, 200)) days.add(day)
  }
  return days.size === 1 ? [...days][0]! : null
}
export function readDue(due: string, text: string, today: string): string | null {
  const said = lastDay(text, today)
  if (said) return said
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || Number.isNaN(Date.parse(due)) || new Date(`${due}T00:00:00Z`).toISOString().slice(0, 10) !== due || due < today || due > addDays(today, 400)) return null
  return new RegExp(`(?<!\\d)0?${Number(due.slice(8))}(?!\\d)`).test(text) || /\b(?:today|tonight|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day|next week|this week|end of|within|days?)\b|আজ|কাল|পরশু|বার/i.test(text) ? due : null
}

/** Turns what an email asks for into a task, and what it says into a note. Each conversation has one open task and one note. */
export function keep(p: { db: Db; store: Store; mailStore: MailStore; now?: () => Date }, threadId: string, f: Found, text: string): { task: string | null; note: string | null } {
  const t = p.mailStore.thread(threadId), out: { task: string | null; note: string | null } = { task: null, note: null }
  if (!t) return out
  const today = toDay((p.now ?? (() => new Date()))()), from = `From an email by ${t.name}: ${t.subject}`, link = (kind: string, id: string) => p.db.prepare(`INSERT OR IGNORE INTO links VALUES (?, ?, 'email', ?)`).run(kind, id, threadId)
  const linked = (kind: string, table: string, open = '') => p.db.prepare(`SELECT x.id FROM links l JOIN ${table} x ON x.id = l.from_id AND x.deleted_at IS NULL ${open} WHERE l.from_kind = ? AND l.to_kind = 'email' AND l.to_id = ? LIMIT 1`).get(kind, threadId) as { id: string } | undefined
  const todo = f.todo.replace(/^["'“-]+|["'”]+$/g, '').trim().slice(0, 160), low = todo.toLowerCase().replace(/[.!]+$/, '')
  if (!EMPTY.test(todo) && todo.length > 5 && !ANSWER.test(todo) && stands(todo, text) && !linked('task', 'tasks', 'AND x.completed_at IS NULL') && !p.store.listTasks('open').some((x) => x.title.toLowerCase() === low)) {
    const task = p.store.createTask({ title: todo.replace(/\.$/, ''), details: from, dueDate: readDue(f.due, text, today) })
    link('task', task.id); out.task = task.id
  }
  const note = f.note.slice(0, 2000)
  // Something to keep has a figure, a link or an address in it. The rest is what the summary already says.
  if (!EMPTY.test(note) && /\d|@|https?:/.test(note) && stands(note, text)) {
    const old = linked('note', 'notes'), line = `${dayLabel(today, today)}, ${today}: ${note}`
    if (!old) { const n = p.store.createNote({ title: t.subject.slice(0, 200), body: `${note}\n\n${from}, ${today}`, tags: ['email'] }); link('note', n.id); out.note = n.id }
    else { const n = p.store.getNote(old.id); if (n && !n.body.includes(note)) { p.store.updateNote(old.id, { body: `${n.body}\n\n${line.replace(/^[^,]+, /, '')}` }); out.note = old.id } }
  }
  return out
}
