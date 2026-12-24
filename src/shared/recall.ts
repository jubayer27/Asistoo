/** Finds what fits to a question among many short facts, also when one is in Bangla and the other in English. */
const STOP = new Set('a an the is are was were be been am do does did have has had i me my mine you your he she it they them his her its their we our us of to in on at for from with and or but not no that this these those there here what which who whom whose when where why how can could would should will shall may might must tell say said know about please any some all much many more most very just also than then so if put keep kept get got make made let ask asked give gave like want need use used one two thing things anything something good'.split(' '))
const BN: Record<string, string> = { 'চাবি': 'key', 'বাড়িওয়ালা': 'landlord', 'ভাড়া': 'rent', 'খাবার': 'food', 'খাওয়া': 'food', 'জন্মদিন': 'birthday', 'টাকা': 'money', 'বেতন': 'salary', 'ঠিকানা': 'address', 'বিশ্ববিদ্যালয়': 'university', 'ছাত্র': 'student', 'ছাত্রী': 'student', 'শিক্ষার্থী': 'student', 'গাড়ি': 'car', 'বাড়ি': 'house', 'বাসা': 'house', 'ঘর': 'room', 'ডাক্তার': 'doctor', 'ওষুধ': 'medicine', 'স্ত্রী': 'wife', 'স্বামী': 'husband', 'ছেলে': 'son', 'মেয়ে': 'daughter', 'ভাই': 'brother', 'বোন': 'sister', 'মা': 'mother', 'বাবা': 'father', 'বন্ধু': 'friend', 'কাজ': 'work', 'সময়': 'time', 'সকাল': 'morning', 'রাত': 'night', 'বিকাল': 'afternoon', 'পরীক্ষা': 'exam', 'চুক্তি': 'contract', 'সভা': 'meeting', 'হিসাবরক্ষক': 'accountant', 'এলার্জি': 'allergy', 'অ্যালার্জি': 'allergy', 'পছন্দ': 'prefer', 'নীল': 'blue', 'লাল': 'red' }
const LETTER: Record<string, string> = { ক: 'k', খ: 'k', গ: 'g', ঘ: 'g', ঙ: 'n', চ: 'c', ছ: 'c', জ: 'j', ঝ: 'j', ঞ: 'n', ট: 't', ঠ: 't', ড: 'd', ঢ: 'd', ণ: 'n', ত: 't', থ: 't', দ: 'd', ধ: 'd', ন: 'n', প: 'p', ফ: 'f', ব: 'b', ভ: 'b', ম: 'm', য: 'j', র: 'r', ল: 'l', শ: 's', ষ: 's', স: 's', 'ৎ': 't', 'ং': 'n' }
const ALIKE = ['food eat meal diet allergic allergy lunch dinner', 'prefer favourite favorite best tool app program', 'landlord rent flat house', 'wifi internet network password', 'price cost fee pay commission salary money', 'birthday born age', 'university uni college school', 'boss manager chief', 'wife husband partner spouse married', 'child kid son daughter children', 'doctor medicine clinic hospital', 'call phone number', 'car licence drive parking', 'address live street', 'accountant tax bookkeeper', 'work job office'].map((x) => new Set(x.split(' ').map(stem)))
function stem(w: string): string { return w.length > 4 ? w.replace(/(?:ies|y)$/, 'i').replace(/(?:ing|ed|es|s)$/, '').replace(/e$/, '') : w.length > 3 ? w.replace(/s$/, '') : w }
const bangla = (w: string) => /[\u0980-\u09ff]/.test(w)
/** The consonants a word is heard by: "পাসপোর্ট" and "passport" are the same. */
export function bones(w: string): string {
  const s = bangla(w) ? [...w.normalize('NFC').replace(/ক্ষ/g, 'খ').replace(/ড়|ঢ়|ড়|ঢ়/g, 'র').replace(/য়|য়/g, '')].map((c) => LETTER[c] ?? '').join('')
    : w.replace(/ph/g, 'f').replace(/sh/g, 's').replace(/ch/g, '1').replace(/c/g, 'k').replace(/1/g, 'c').replace(/q/g, 'k').replace(/x/g, 'ks').replace(/z/g, 'j').replace(/v/g, 'b').replace(/[aeiouhwy]/g, '')
  return s.replace(/(.)\1+/g, '$1')
}
interface Word { s: string; b: string; bn: boolean }
function words(t: string): Word[] {
  return [...new Set(t.toLowerCase().normalize('NFC').split(/[^\p{L}\p{N}\p{M}]+/u))].filter((w) => w.length > 1 && !STOP.has(w)).flatMap((w): Word[] => {
    if (!bangla(w)) return [{ s: stem(w), b: bones(w), bn: false }]
    const keys = Object.keys(BN), bare = w.replace(/(?:গুলো|টা|টি|ের|কে|তে|র|ে)$/u, ''), hit = keys.find((k) => k.normalize('NFC') === w || k.normalize('NFC') === bare)
    return hit ? [{ s: stem(BN[hit]!), b: bones(BN[hit]!), bn: true }] : [{ s: w, b: bones(bare), bn: true }, ...(bare !== w ? [{ s: w, b: bones(w), bn: true }] : [])]
  })
}
const meet = (a: Word, b: Word): number => (a.s === b.s ? 1 : (a.bn !== b.bn ? a.b.length > 1 && a.b === b.b : a.b.length > 3 && a.b === b.b && a.s[0] === b.s[0]) ? 0.9 : ALIKE.some((g) => g.has(a.s) && g.has(b.s)) ? 0.6 : 0)
/** The best fitting texts, the best one first. Words that are in many of them count little. */
export function fitting<T>(question: string, list: T[], text: (x: T) => string, max = 6): T[] {
  const q = words(question)
  if (!q.length || !list.length) return []
  const all = list.map((x) => ({ x, w: words(text(x)) })), hits = q.map((a) => all.map((o) => Math.max(0, ...o.w.map((b) => meet(a, b)))))
  const worth = hits.map((h) => Math.log(1 + list.length / Math.max(1, h.filter((v) => v > 0).length)))
  const most = Math.log(1 + list.length)
  return all.map((o, i) => ({ x: o.x, n: hits.reduce((n, h, j) => n + h[i]! * worth[j]!, 0) })).filter((o) => o.n >= most * 0.3).sort((a, b) => b.n - a.n).slice(0, max).map((o) => o.x)
}
/** How much two texts have in common, from 0 to 1. */
export function overlap(a: string, b: string): number { const x = new Set(words(a).map((w) => w.s)), y = new Set(words(b).map((w) => w.s)), both = [...x].filter((w) => y.has(w)).length; return x.size && y.size ? both / (x.size + y.size - both) : 0 }
