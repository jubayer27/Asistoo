import { distance } from './assistant'

/** Names that were tried out. Any other name can be typed. */
export const WAKE_NAMES = ['Asistoo', 'Buddy', 'Robin']
export const PATIENCE: [number, string][] = [[1, 'Short'], [1.6, 'Normal'], [2.5, 'Long']]

// The natural voice and the wake word write sounds in different ways.
const SOUNDS: Record<string, string> = {
  ɑ: 'AA', æ: 'AE', ə: 'AH', ʌ: 'AH', ɐ: 'AH', ᵊ: 'AH', ɔ: 'AO', W: 'AW', I: 'AY', ɛ: 'EH', ɜ: 'ER', A: 'EY', ɪ: 'IH', ᵻ: 'IH', i: 'IY', O: 'OW', Q: 'OW', Y: 'OY', ʊ: 'UH', u: 'UW', a: 'AA', e: 'EH', o: 'OW',
  ʤ: 'JH', ʧ: 'CH', ʃ: 'SH', ʒ: 'ZH', θ: 'TH', ð: 'DH', ŋ: 'NG', ɡ: 'G', g: 'G', ɹ: 'R', r: 'R', j: 'Y', ɾ: 'T', T: 'T', b: 'B', d: 'D', f: 'F', h: 'HH', k: 'K', l: 'L', m: 'M', n: 'N', p: 'P', s: 'S', t: 'T', v: 'V', w: 'W', z: 'Z'
}
const VOWEL = /^(?:AA|AE|AH|AO|AW|AY|EH|ER|EY|IH|IY|OW|OY|UH|UW)$/
export function phones(sounds: string): string[] {
  const out: string[] = []
  let stress = '0'
  for (const c of sounds.replace(/əɹ/g, 'ɜ').replace(/ɜɹ/g, 'ɜ')) {
    if (c === 'ˈ' || c === 'ˌ') { stress = c === 'ˈ' ? '1' : '2'; continue }
    const p = SOUNDS[c]
    if (p) { if (VOWEL.test(p)) { out.push(p + stress); stress = '0' } else out.push(p) }
  }
  return out
}
/** The name in all the ways it is likely to be said, in the form the wake word engine reads. */
export function wakeWords(name: string, sounds: string): string {
  const own = phones(sounds), ways = new Set<string>()
  if (own.length < 3) throw new Error('That name is too short to be recognised. Choose one with at least two syllables.')
  const last = own.findLastIndex((p) => /\d$/.test(p))
  for (const s of ['0', '1']) ways.add(own.map((p, i) => (i === last ? p.replace(/\d$/, s) : p)).join(' '))
  if (/^asistoo$/i.test(name)) for (const w of ['AH0 S AY1 S T UW0', 'AA1 S IH0 S T UW1', 'AE1 S IH0 S T UW1', 'AH0 S IH1 S T UW2']) ways.add(w)
  return [...ways].map((w) => `HH EY1 ${w} :1.5 #0.2 @WAKE\n`).join('')
}
const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}]/gu, '')
/** Takes the name off the beginning of what was said. Speech recognition writes an invented name in many ways, such as "assist two". */
export function afterName(text: string, name: string): string {
  const words = text.trim().split(/\s+/), full = letters(`hey${name}`)
  let best = { at: 0, d: Math.ceil(full.length * 0.45) }
  for (let n = 1; n <= Math.min(4, words.length); n++) {
    const said = letters(words.slice(0, n).join('')), d = Math.min(distance(said, full), distance(said, letters(name)) + 0.5)
    if (d < best.d || (d === best.d && best.at)) best = { at: n, d }
  }
  const rest = words.slice(best.at).join(' ')
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}
/** Said to end the conversation, and nothing else. */
export const enough = (t: string) => /^(?:ok(?:ay)?,? )?(?:stop(?: it| talking| listening now)?|never ?mind|nothing|that'?s (?:all|it|enough)|that will be all|be quiet|quiet|shut up|go away|goodbye|bye|close|থামো|থাক|আর না)(?: thanks| thank you| asistoo)?$/i.test(t.trim().replace(/[.!?,]+/g, ''))

/** How alike two voices are, from 0 to 1. */
export const likeness = (a: number[], b: number[]) => a.reduce((n, x, i) => n + x * (b[i] ?? 0), 0)
const middle = (l: number[][]) => { const m = l[0]!.map((_, i) => l.reduce((n, v) => n + v[i]!, 0)), size = Math.hypot(...m) || 1; return m.map((x) => x / size) }
export interface VoicePrint { print: number[]; limit: number }
/** One voice from several sentences. The limit follows how much the sentences differ from each other. */
export function makePrint(l: number[][]): VoicePrint {
  if (l.length < 3) throw new Error('Say at least three sentences first')
  const own = l.map((v, i) => likeness(v, middle(l.filter((_, j) => j !== i))))
  if (Math.min(...own) < 0.35) throw new Error('The sentences did not sound like one voice. Find a quiet place and try again.')
  return { print: middle(l).map((x) => Math.round(x * 1e4) / 1e4), limit: Math.max(0.42, Math.min(0.6, Math.min(...own) - 0.12)) }
}
