// The model that listens for the name knows English and Chinese. People say an invented name in many ways, and a name on its own is often heard with Chinese sounds: "Maya" as "m ǎ y a".
// Measured with 11 voices from seven countries, "Beta" said alone was heard 19 times out of 44 with one pronunciation and 9 times softly in noise. With all of these it is 44 and 42 times.

const VOWEL = /\d$/, bare = (p: string) => p.replace(/\d/, '')
/** How a vowel may be said instead. */
const LIKE: Record<string, string[]> = {
  EY: ['EY1', 'IY1', 'EH1'], AY: ['AY1', 'AA1 Y'], IY: ['IY1', 'IH1'], IH: ['IH1', 'IY1'], AH: ['AH1', 'AA1'], AA: ['AA1', 'AH1', 'AO1'], AO: ['AO1', 'AA1'], AE: ['AE1', 'AA1', 'EH1'], EH: ['EH1', 'EY1', 'AE1'], OW: ['OW1', 'AO1'], UW: ['UW1', 'UH1'], UH: ['UH1', 'UW1']
}
const LAST: Record<string, string[]> = { AH: ['AH0', 'AH1', 'AA1', 'ER0'], IY: ['IY0', 'IY1'], UW: ['UW0', 'UW1', 'UW2'], OW: ['OW0', 'OW1'], ER: ['ER0', 'AH0'], IH: ['IH0', 'AH0'] }
const TONES: Record<string, string[]> = { a: ['ā', 'á', 'ǎ', 'à'], e: ['ē', 'é', 'ě', 'è'], i: ['ī', 'í', 'ǐ', 'ì'], u: ['ū', 'ú', 'ǔ', 'ù'], ei: ['ēi', 'éi', 'ěi', 'èi'], ou: ['ōu', 'óu', 'ǒu', 'òu'] }
const AS: Record<string, string[]> = { B: ['b'], M: ['m'], T: ['d', 't', 'zh'], D: ['d'], N: ['n'], L: ['l'], R: ['r'], S: ['s'], P: ['p'], K: ['k'], G: ['g'], F: ['f'], W: ['w'], HH: ['h'], Y: ['y'], CH: ['ch'], SH: ['sh'], JH: ['zh'], Z: ['z'], V: ['w'] }
const VOWELS: Record<string, string[]> = { EY: ['ei', 'i'], IY: ['i'], IH: ['i'], AH: ['a'], AA: ['a'], AE: ['a'], EH: ['e', 'ei'], OW: ['ou'], AO: ['ou'], UW: ['u'], UH: ['u'], ER: ['e'] }
const every = (l: string[][], most: number) => { let out: string[] = ['']; for (const o of l) { out = out.flatMap((a) => o.map((b) => (a ? `${a} ${b}` : b))); if (out.length > most) return [] } return out }

/** All the ways a name may be heard, the usual one first. */
export function waysToSay(own: string[]): string[] {
  const end = own.findLastIndex((p) => VOWEL.test(p)), n = own.length
  const english = own.map((p, i) => {
    if (!VOWEL.test(p)) return p === 'T' && i > 0 && VOWEL.test(own[i - 1]!) && VOWEL.test(own[i + 1] ?? '') ? ['T', 'D'] : [p]
    // In a long name only the parts that are said clearly differ much.
    return [...new Set([p, ...(i === end ? LAST[bare(p)] ?? LIKE[bare(p)] ?? [] : /0$/.test(p) && n > 3 ? [] : LIKE[bare(p)] ?? [])])]
  })
  const chinese = n > 4 ? [] : own.map((p, i) => {
    if (!VOWEL.test(p)) return AS[p] ?? []
    if (bare(p) === 'AY') return i === n - 1 ? [] : TONES.a!.map((t) => `${t} y`)
    return [...(VOWELS[bare(p)] ?? []).flatMap((v) => TONES[v]!), ...(i === n - 1 && bare(p) === 'AH' ? ['a', 'e', 'ě', 'è'] : [])]
  })
  return [...new Set([own.join(' '), ...every(english, 200), ...(chinese.length ? every(chinese, 400) : [])])]
}

const KIND: Record<string, string> = { b: 'b', p: 'b', v: 'b', w: 'b', f: 'b', m: 'm', n: 'n', ng: 'n', t: 't', d: 't', dh: 't', th: 't', zh: 't', ch: 't', jh: 't', j: 't', s: 's', z: 's', sh: 's', x: 's', c: 's', q: 's', k: 'k', g: 'k', l: 'l', r: 'l', hh: 'h', h: 'h', y: 'y' }
const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f0-9]/g, '').toLowerCase()
const kind = (t: string) => { const p = plain(t); return KIND[p] ?? (/^(?:ey|ei|iy|ih|i|e|eh|ie)$/.test(p) ? 'I' : /^(?:uw|uh|u|ow|o|ou|ao)$/.test(p) ? 'U' : 'A') }
const apart = (a: string[], b: string[]) => { let row = b.map((_, i) => i + 1); row.unshift(0); for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : /[A-Z]/.test(a[i - 1]!) && /[A-Z]/.test(b[j - 1]!) ? 0.5 : 1)); row = next } return row[b.length]! }
/** The part of what was really heard that is the name, for "Hey <name>, …" read aloud. Null when it cannot be found. */
export function nameIn(heard: string[], own: string[]): string | null {
  const said = heard.map(kind), want = own.map(kind)
  let best = { d: Math.max(1, own.length * 0.34), from: -1, to: -1 }
  // It comes first or after "Hey".
  for (let from = 0; from <= Math.min(5, said.length); from++) for (let n = Math.max(2, own.length - 1); n <= own.length + 1 && from + n <= said.length; n++) { const d = apart(said.slice(from, from + n), want); if (d < best.d) best = { d, from, to: from + n } }
  return best.from < 0 ? null : heard.slice(best.from, best.to).join(' ')
}
