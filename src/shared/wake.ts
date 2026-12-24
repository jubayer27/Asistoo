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
/** The name alone, without "Hey". It is easier to mistake, so it has to fit better, and it only counts at the beginning of a sentence. */
export const bareWords = (hey: string) => [...new Set([...hey.matchAll(/^HH EY1 (.+) :1\.5 #0\.2 @WAKE$/gm)].flatMap(([, w]) => [w!, w!.replace(/((?:AY|IY|EY|OY)\d) (?=[A-Z]+\d)/g, '$1 Y ')]))].map((w) => `${w} :1.5 #0.2 @NAME\n`).join('')
/** What was asked after the name alone: "Maya, open my calendar". Null when the name was not said to begin with, '' when nothing else was. */
export function calledBy(text: string, name: string): string | null {
  const words = text.trim().split(/\s+/).filter(Boolean), want = letters(name), parts = name.trim().split(/\s+/).length
  if (!words.length) return null
  // In another alphabet the name cannot be compared. It was heard in the sound.
  if (!/[a-z]/i.test(words[0]!) && /\p{L}/u.test(words[0]!)) return words.slice(/^(?:হেই|হে|এই)$/.test(words[0]!) ? 2 : 1).join(' ')
  const near = (said: string) => { const d = said.length > 1 && said[0] === want[0] ? distance(said, want) : 99; return d <= (want.length < 4 ? 0 : want.length < 6 ? 1 : 2) ? d : 99 }
  for (let i = 0; i < Math.min(8, words.length); i++) {
    // Only at the beginning, or after the end of another sentence.
    if (i && !/[.!?,]$/.test(words[i - 1]!) && !/^(?:hey|hi|ok|okay|hello)$/i.test(words[i - 1]!)) continue
    const [d, n] = [parts, parts + 1].filter((n) => i + n <= words.length).map((n) => [near(letters(words.slice(i, i + n).join(' '))), n] as const).sort((a, b) => a[0] - b[0])[0] ?? [99, 0]
    if (d === 99) continue
    // "Maya's brother" and "Maya is here" speak about somebody.
    if (/['’]s[.,]?$/.test(words[i + n - 1]!) || /^(?:is|was|has|had|said|says|will|and|or|who|went|came|told|does|did|doesn'?t|didn'?t|wants|likes|lives|works|called|sent)$/i.test(words[i + parts] ?? '')) return null
    const rest = words.slice(i + n).join(' ')
    return rest.charAt(0).toUpperCase() + rest.slice(1)
  }
  return null
}
/** Said to make it stop, in the form the wake word engine reads. Only listened for while it speaks or works. */
export const STOP_WORDS = [['S T AA1 P', 'STOP'], /* The British way */ ['S T AO1 P', 'STOP'], ['S T AA1 P IH0 T', 'STOP'], ['S T AO1 P IH0 T', 'STOP'], ['W EY1 T', 'WAIT'], ['IH0 N AH1 F', 'ENOUGH'], ['OW2 K EY1', 'OKAY'], ['OW1 K EY1', 'OKAY'], ['K W AY1 AH0 T', 'QUIET'], ['T AA1 M OW0', 'THAMO'], ['TH AA1 M OW0', 'THAMO']].map(([p, n]) => `${p} :2 #0.12 @${n}\n`).join('')
const ECHO: Record<string, RegExp> = { STOP: /\b\w*(?:top|tap|shop|spot|stuff|step)\w*\b/i, WAIT: /\b(?:a?wait|weigh|wage|way|late|eight|rate|date)\w*/i, ENOUGH: /enough|\bof\b|\bif\b/i, OKAY: /\bok(?:ay)?\b|\b\w*[ck]ay?\b/i, QUIET: /quiet|quite/i, THAMO: /tom|tam/i }
/** Whether a stop word may only be the own voice coming back through the microphone. */
export const ownEcho = (word: string, spoken: string) => ECHO[word]?.test(spoken) ?? false
/** Spellings that sound the same become the same: Assistu, Asistoo. */
const letters = (s: string) => s.toLowerCase().replace(/ (?:two|too|to|do|2)(?!\p{L})/gu, 'tu').replace(/[^\p{L}\p{M}]/gu, '').replace(/oo/g, 'u').replace(/y/g, 'i').replace(/(.)\1+/gu, '$1')
/** Takes the name off the beginning of what was said. Speech recognition writes an invented name in many ways, such as "assist two". */
export function afterName(text: string, name: string): string {
  const words = text.trim().split(/\s+/), full = letters(`hey${name}`)
  let best = { at: 0, d: Math.ceil(full.length * 0.45) }
  for (let n = 1; n <= Math.min(4, words.length); n++) {
    const said = letters(words.slice(0, n).join(' ')), d = Math.min(distance(said, full), distance(said, letters(name)) + 0.5)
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
