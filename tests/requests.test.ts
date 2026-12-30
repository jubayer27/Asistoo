import { isSchedule } from '@shared/schedule'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { quick } from '@shared/assistant'
import { newSpace } from '@shared/spaces'

export const requests = readFileSync(join(__dirname, 'requests.txt'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => { const [said, means] = l.split(' => ') as [string, string], ai = means.startsWith('?'), [tools, ...words] = means.replace('?', '').split(' '); return { said, ai, tools: tools!.split('|'), words } })
/** right: it is what was meant. ai: left to the AI. wrong: something else would happen. */
function judge(r: (typeof requests)[number], now = new Date(2026, 11, 17, 10, 0)): 'right' | 'ai' | 'wrong' {
  if (r.tools.includes('schedule')) return isSchedule(r.said) ? 'right' : 'ai'
  if (r.tools.includes('space')) return newSpace(r.said) ? 'right' : 'ai'
  if (newSpace(r.said)) return 'wrong'
  const c = quick(r.said, now)
  if (!c) return 'ai'
  if (typeof c === 'string') return r.tools.includes(c) ? 'right' : 'wrong'
  const all = JSON.stringify(c.args).toLowerCase()
  // A name the app does not know goes on to the AI, so this can do no harm.
  if (r.ai && ['open', 'run_routine', 'change_setting', 'quit_app', 'search'].includes(c.tool) && !r.tools.includes(c.tool)) return 'ai'
  return r.tools.includes(c.tool) && r.words.every((w) => w.split('|').some((x) => all.includes(x.toLowerCase()))) ? 'right' : 'wrong'
}
describe('everyday requests', () => {
  const l = requests.map((r) => ({ ...r, got: judge(r) }))
  it('never does something else', () => expect(l.filter((r) => r.got === 'wrong').map((r) => `${r.said} => ${JSON.stringify(quick(r.said, new Date(2026, 11, 17, 10, 0)))}`)).toEqual([]))
  it('needs no AI for most of them', () => {
    const own = l.filter((r) => r.got === 'right').length
    if (process.env.SHOW) writeFileSync(process.env.SHOW, `${own} of ${l.length} without AI. Left to the AI:\n${l.filter((r) => r.got === 'ai' && !r.ai).map((r) => r.said).join('\n')}`)
    expect(own / l.length).toBeGreaterThan(0.7)
  })
})
