import { expect, it } from 'vitest'
import { Ai } from '../src/main/services/ai'
import { readDue } from '../src/main/services/mail-tasks'
// Asks the real local AI: AI=1 node scripts/test.mjs mail-ai
const LABELS = [['Students', 'Students who want to study abroad'], ['Partners', 'Agencies and companies'], ['Other', 'Anything else']].map(([name, hint]) => ({ id: name!, name: name!, hint: hint! })), today = '2026-12-21'
const CASES: [text: string, todo: RegExp | null, due: string | null, note: RegExp | null][] = [
  ['Subject: Contract\nAna Sample: Hi Sam, please sign the partner agreement and send it back by 23 December. Our commission is 12% per student.', /sign|agreement|send/i, '2026-12-23', /12/],
  ['Subject: Fees\nNadia Sample: Hello, how much is the application fee for nursing in Canada?', null, null, null],
  ['Subject: Invoice 4471\nBright Hosting: Your invoice 4471 of RM 240 is due tomorrow. Please transfer it to account 5550123.', /pay|transfer|invoice/i, '2026-12-22', /240|4471|555/],
  ['Subject: Thanks\nLi Sample: Thank you so much for your help yesterday! Have a nice week.', null, null, null],
  ['Subject: Documents\nMe: Could you send me your passport copy?\nRahim Sample: Yes, I will send it tonight.', null, null, null],
  ['Subject: Webinar\nDana Sample: The webinar is confirmed. Please prepare ten slides about visas and book the meeting room before Friday.', /slides|room/i, '2026-12-25', null]
]
it.skipIf(!process.env.AI)('finds what has to be done, and leaves the rest', async () => {
  const ai = new Ai(() => 'auto'), wrong: string[] = []
  for (const [text, todo, due, note] of CASES) {
    const f = (await ai.sort(text, LABELS, today))?.found; console.error(JSON.stringify({ about: text.slice(9, 22), ...f }))
    const day = readDue(f?.due ?? '', text, today), task = f?.todo && !/^(reply|respond|answer|wait)/i.test(f.todo) ? f.todo : ''
    if (todo ? !todo.test(task) : task) wrong.push(`${text.slice(9, 30)}: todo "${task}"`)
    if (todo && due && day !== due) wrong.push(`${text.slice(9, 30)}: due ${f?.due}`)
    if (note && !note.test(f?.note ?? '')) wrong.push(`${text.slice(9, 30)}: note "${f?.note}"`)
  }
  expect(wrong).toEqual([])
}, 110_000)
