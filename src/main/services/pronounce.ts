// Turns English text into the sounds that the natural voice reads. The voice skips words it does not know, so every word needs an answer here.

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = 'x x twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
export const inWords = (n: number): string => n < 20 ? ONES[n]! : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : '')
  : n < 1000 ? `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${inWords(n % 100)}` : ''}`
    : n < 1e6 ? `${inWords(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${inWords(n % 1000)}` : ''}`
      : n < 1e12 ? `${inWords(Math.floor(n / 1e6))} million${n % 1e6 ? ` ${inWords(n % 1e6)}` : ''}` : digits(String(n))
const digits = (s: string) => [...s].filter((c) => c >= '0' && c <= '9').map((d) => ONES[Number(d)]).join(' ')
const year = (n: number) => n >= 2000 && n < 2010 ? inWords(n) : `${inWords(Math.floor(n / 100))} ${n % 100 === 0 ? 'hundred' : n % 100 < 10 ? `oh ${ONES[n % 100]}` : inWords(n % 100)}`
const ORDINAL: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' }
const ordinal = (n: number) => inWords(n).replace(/\w+$/, (w) => ORDINAL[w] ?? (w.endsWith('y') ? `${w.slice(0, -1)}ieth` : `${w}th`))
const MONTHS: Record<string, string> = { jan: 'January', feb: 'February', mar: 'March', apr: 'April', jun: 'June', jul: 'July', aug: 'August', sep: 'September', sept: 'September', oct: 'October', nov: 'November', dec: 'December' }
const MONEY: Record<string, string> = { '$': 'dollars', '£': 'pounds', '€': 'euros', '৳': 'taka', '₹': 'rupees' }
const whole = (s: string) => inWords(Number(s.replace(/,/g, '')))

/** Writes out numbers, times, amounts and addresses as words. */
export function plain(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'").replace(/[*_#`"“”«»]/g, '')
    .replace(/https?:\/\/\S+/gi, 'a link')
    .replace(/\b[\w.+-]+@[\w-]+(\.[\w-]+)+/g, (m) => m.replace('@', ' at ').replace(/\./g, ' dot '))
    .replace(/\b([a-z][\w-]*)\.(com|org|net|io|edu)\b/gi, '$1 dot $2')
    .replace(/(\d)\s?([ap])\.m\.(?=\s*$)/gi, (_, d: string, h: string) => `${d} ${h.toUpperCase()}M.`).replace(/(\d)\s?([ap])\.m\./gi, (_, d: string, h: string) => `${d} ${h.toUpperCase()}M`).replace(/(\d)\s?([ap])m\b/gi, (_, d: string, h: string) => `${d} ${h.toUpperCase()}M`)
    .replace(/\b(\d{1,2}):(\d\d)\b/g, (_, h: string, m: string) => inWords(Number(h)) + (m === '00' ? '' : m[0] === '0' ? ` oh ${inWords(Number(m))}` : ` ${inWords(Number(m))}`))
    .replace(/([$£€৳₹])\s?(\d[\d,]*)(?:\.(\d\d))?/g, (_, c: string, n: string, cents?: string) => `${whole(n)} ${MONEY[c]}${cents && cents !== '00' ? ` ${inWords(Number(cents))}` : ''}`)
    .replace(/\+?\d[\d -]{8,}\d/g, (m) => /^\+?[\d -]+$/.test(m) ? digits(m).replace(/((?:\w+ ){2}\w+) /g, '$1, ') : m)
    .replace(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b\.? (?=\d)/g, (_, m: string) => `${MONTHS[m.toLowerCase()]} `)
    .replace(/\b(\d{1,3})(st|nd|rd|th)\b/gi, (_, n: string) => ordinal(Number(n)))
    .replace(/\b(\d{1,2}) (Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b\.?/g, (_, d: string, m: string) => `${d} ${MONTHS[m.toLowerCase()]}`)
    .replace(/(\d)\s?[-–]\s?(?=\d)/g, '$1 to ').replace(/(\d)\s?\/\s?(?=\d)/g, '$1 out of ')
    .replace(/(\d)\.(\d+)/g, (_, a: string, b: string) => `${a} point ${digits(b)}`)
    .replace(/\b(19|20)\d\d\b/g, (y) => year(Number(y)))
    .replace(/\d[\d,]*\d|\d/g, (d) => ` ${whole(d)} `)
    .replace(/%/g, ' percent').replace(/&/g, ' and ').replace(/\+/g, ' plus ').replace(/@/g, ' at ').replace(/\//g, ' or ')
    .replace(/[–—]/g, ', ').replace(/[-•]/g, ' ').replace(/\.{2,}|…/g, ',').replace(/\s+([.,!?;:])/g, '$1').replace(/\s+/g, ' ').trim()
}

/** Words the dictionary has wrong or lacks. Put your own names here when they sound wrong. */
const KNOWN: Record<string, string> = { a: 'ɐ', the: 'ðə', asistoo: 'əsˈɪstu', uniapply: 'jˈuniəplˌI', whatsapp: 'wˈʌtsæp', gmail: 'ʤˈimˌAl', linkedin: 'lˈɪŋktˌɪn', ollama: 'Olˈɑmə' }
const SPELLED = new Set(['AI', 'AM', 'PM', 'US', 'UK', 'IT', 'ID', 'EU', 'PR', 'CV', 'HR', 'OK'])
const HARD = /[szʃʒʧʤ]$/, SILENT = /[ptkfθ]$/
const plural = (p: string) => p + (HARD.test(p) ? 'ᵻz' : SILENT.test(p) ? 's' : 'z')
const SOUNDS: [string, string][] = [['sh', 'ʃ'], ['ch', 'ʧ'], ['th', 't'], ['ph', 'f'], ['kh', 'k'], ['gh', 'ɡ'], ['dh', 'd'], ['bh', 'b'], ['ck', 'k'], ['qu', 'kw'], ['ng', 'ŋ'], ['aa', 'ɑ'], ['ee', 'i'], ['oo', 'u'], ['ou', 'u'], ['ai', 'I'], ['ay', 'A'], ['ei', 'A'], ['au', 'W'], ['ia', 'iə'], ['a', 'ɑ'], ['e', 'ɛ'], ['i', 'i'], ['o', 'O'], ['u', 'u'], ['c', 'k'], ['q', 'k'], ['x', 'ks'], ['j', 'ʤ'], ['g', 'ɡ'], ['r', 'ɹ']]
/** Sounds out a name the way South Asian and Arabic names are usually written in English letters. */
export function sound(word: string): string | null {
  const w = word.toLowerCase().replace(/[^a-z]/g, '').replace(/([b-df-hj-np-tv-z])\1/g, '$1'), out: string[] = []
  for (let i = 0; i < w.length;) {
    const [from, to] = w[i] === 'y' ? ['y', /[aeiou]/.test(w[i + 1] ?? '') ? 'j' : 'i'] : w[i] === 'h' && i === w.length - 1 ? ['h', ''] : SOUNDS.find(([s]) => w.startsWith(s, i)) ?? [w[i]!, w[i]!]
    if (to) out.push(to)
    i += from!.length
  }
  const vowels = out.flatMap((s, i) => (/[ɑɛiOuIAW]/.test(s) ? [i] : []))
  if (!vowels.length) return null
  const last = vowels.at(-1)!, before = vowels.at(-2)
  if (out.at(-1) === 'ɑ' && before !== undefined) out[last] = 'ə'
  const stress = before === undefined || (last === out.length - 2 && /[iuɑ]/.test(out[last]!)) ? last : before
  if (stress === last && before !== undefined && out[before] === 'ɑ') out[before] = 'ə'
  out[stress] = `ˈ${out[stress]}`
  return out.join('')
}

/** `lexicon` is the text of the voice's dictionary: a word, then its sounds, on each line. `allowed` are the signs the voice knows. */
export function pronouncer(lexicon: string, allowed: string) {
  const words = new Map<string, string>(), signs = new Set(allowed)
  for (const line of lexicon.split('\n')) { const i = line.indexOf(' '); if (i > 0 && !words.has(line.slice(0, i))) words.set(line.slice(0, i), line.slice(i + 1).replace(/\s/g, '')) }
  const spell = (w: string) => [...w.toLowerCase()].map((c) => words.get(c) ?? '').join(' ')
  const base = (...forms: string[]) => { for (const f of forms) { const p = f.length > 1 && (KNOWN[f] ?? words.get(f)); if (p) return p } return null }
  const word = (raw: string): string => {
    const w = raw.toLowerCase()
    if (SPELLED.has(raw)) return spell(w)
    const known = KNOWN[w] ?? words.get(w)
    if (known) return known
    if (/^[A-Z]{2,5}$/.test(raw)) return spell(w)
    if (w.endsWith("'s")) return plural(word(raw.slice(0, -2)))
    let p = w.endsWith('s') ? base(w.slice(0, -1), w.endsWith('ies') ? `${w.slice(0, -3)}y` : '', w.endsWith('es') ? w.slice(0, -2) : '') : null
    if (p) return plural(p)
    if (w.endsWith('ed') && (p = base(w.slice(0, -1), w.slice(0, -2), w.endsWith('ied') ? `${w.slice(0, -3)}y` : '', w.at(-3) === w.at(-4) ? w.slice(0, -3) : ''))) return p + (/[td]$/.test(p) ? 'ᵻd' : /[pkfθsʃʧ]$/.test(p) ? 't' : 'd')
    if (w.endsWith('ing') && (p = base(w.slice(0, -3), `${w.slice(0, -3)}e`, w.at(-4) === w.at(-5) ? w.slice(0, -4) : ''))) return `${p}ɪŋ`
    if (w.endsWith('ly') && (p = base(w.slice(0, -2)))) return `${p}li`
    if (w.endsWith('er') && (p = base(w.slice(0, -2), w.slice(0, -1)))) return `${p}əɹ`
    // Two words written as one, such as "checklist".
    for (let i = w.length - 3; i >= 3; i--) { const a = words.get(w.slice(0, i)), b = words.get(w.slice(i)); if (a && b && w.length >= 8) return a + b.replace('ˈ', 'ˌ') }
    return sound(w) ?? spell(w)
  }
  return (text: string) => [...plain(text).replace(/[A-Za-z]+(?:'[A-Za-z]+)*/g, word)].filter((c) => signs.has(c)).join('').replace(/\s+/g, ' ').trim()
}
