// Compares two local AI models on harder work with known answers. Skipped unless MODELS names them, separated by commas. Results go to OUT.
import { appendFileSync } from 'node:fs'
import { it } from 'vitest'
import { Ai } from '../src/main/services/ai'

const CALL = 'Good talk. She has paid the deposit and sent me the passport, but the transcript is still at the school and she will get it by Wednesday. I promised to ask the university about the hostel, and I must send her the fee list on Friday. Her brother may also apply but that is not sure. She wants to start in September and not in January any more.'
const LETTER = 'EXAMPLE UNIVERSITY\nDate: 3 December 2026\nDear Nadia Sample (born 4 May 2004),\nWe are pleased to offer you a place in the Bachelor of Computing. To accept, return the signed form no later than 15 January 2027. The first instalment of RM 5,400 is payable by 1 February 2027; the rest, RM 12,600, in two equal parts on 1 June and 1 October 2027. Orientation starts on 22 February 2027 and classes a week later. This offer lapses if the form is not received in time. Our previous letter of 1 November 2026 is no longer valid.'
const PAGES = [{ n: 1, title: 'Fees 2025', text: 'In 2025 the annual fee was RM 18,000. The application fee was RM 300.' }, { n: 2, title: 'Fees 2027', text: 'From January 2027 the annual fee is RM 19,800. Students who pay the whole year before the start receive a 5 percent reduction. The application fee is RM 350 and is not refunded.' }, { n: 3, title: 'Hostel', text: 'A hostel room costs RM 450 a month, with a deposit of two months.' }]
const has = (t: string, ...r: RegExp[]) => r.filter((x) => x.test(t)).length / r.length
it.runIf(process.env.MODELS)('compares models', async () => {
  for (const name of process.env.MODELS!.split(',')) {
    const ai = new Ai(() => name, undefined, () => '20s'), sums: number[] = []
    const run = async (what: string, f: () => Promise<[number, string]>) => { const s = Date.now(), [score, said] = await f(); sums.push(score); appendFileSync(process.env.OUT!, `${name} | ${what} | ${score.toFixed(2)} | ${((Date.now() - s) / 1000).toFixed(1)}s | ${said.replace(/\n/g, ' ').slice(0, 420)}\n`) }
    await ai.steps('warm')
    for (let i = 0; i < 2; i++) {
      await run('call', async () => { const r = await ai.afterCall({ name: 'Nadia', told: CALL, stages: ['Enquiry', 'Documents', 'Offer'], missing: ['Passport', 'Transcript', 'Photo'] }), t = JSON.stringify(r.tasks); return [(has(t, /hostel/i, /fee list[^}]*friday/i, /transcript[^}]*wednesday/i) + +(r.received.join() === 'Passport') + +(r.tasks.length <= 4 && !/brother/i.test(t))) / 3, JSON.stringify(r)] })
      await run('letter', async () => { const r = await ai.document(LETTER), t = JSON.stringify(r.dates); return [(has(t, /15 January 2027/, /1 February 2027/, /1 June/, /1 October/, /22 February 2027/) * 2 + +!/4 May|3 December|1 November/.test(t)) / 3, t] })
      await run('pages', async () => { const r = await ai.fromPages('What does one year cost from 2027 with a hostel room, and can I get a reduction?', PAGES, true); return [(has(r.answer, /19,800/, /450/, /5 ?(?:%|percent)/) * 2 + +!/18,000/.test(r.answer)) / 3, r.answer] })
    }
    appendFileSync(process.env.OUT!, `== ${name}: ${(sums.reduce((a, b) => a + b) / sums.length).toFixed(2)}\n`)
  }
}, 900_000)
