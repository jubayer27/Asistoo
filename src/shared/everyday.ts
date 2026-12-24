import type { Command } from './assistant'
import { fileWish, textWish } from './files'
import { hand } from './hands'

// Everyday requests that the app understands by itself: timers, sums, units, cities, weather, music and the computer.
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const BN = ['শূন্য', 'এক', 'দুই', 'তিন', 'চার', 'পাঁচ', 'ছয়', 'সাত', 'আট', 'নয়', 'দশ']
/** "twenty five" and "২৫" become 25. */
export function digits(text: string): string {
  let s = text.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x9e6)).replace(/য়/g, 'য়')
  BN.forEach((w, i) => { s = s.replace(new RegExp(`(^|\\s)${w.replace(/য়/g, 'য়')}(?=\\s)`, 'g'), `$1${i}`) })
  s = s.replace(/পনেরো|পনের/g, '15').replace(/বিশ(?=\s)/g, '20').replace(/ত্রিশ|তিরিশ/g, '30')
  s = s.replace(new RegExp(`\\b(${TENS.slice(2).join('|')})(?:[ -](${ONES.slice(1, 10).join('|')}))?\\b`, 'gi'), (_, t, o) => String(TENS.indexOf(t.toLowerCase()) * 10 + (o ? ONES.indexOf(o.toLowerCase()) : 0)))
  s = s.replace(new RegExp(`\\b(${ONES.join('|')})\\b`, 'gi'), (w) => String(ONES.indexOf(w.toLowerCase())))
  return s.replace(/\b(\d{1,2}|a) hundred(?: and)?(?: (\d{1,2}))?\b/gi, (_, h, r) => String((h === 'a' ? 1 : Number(h)) * 100 + Number(r ?? 0))).replace(/\b(\d{1,3}|a) thousand(?: (\d{1,3}))?\b/gi, (_, h, r) => String((h === 'a' ? 1 : Number(h)) * 1000 + Number(r ?? 0))).replace(/(\d),(?=\d{3}\b)/g, '$1')
}
const UNIT = '(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s|ঘণ্টা|ঘন্টা|মিনিট|সেকেন্ড)(?:ের|র)?'
const size = (u: string) => (/^(?:h|ঘ)/i.test(u) ? 3600 : /^(?:m|মি)/i.test(u) ? 60 : 1)
/** A length of time anywhere in a sentence, and the sentence without it. */
export function duration(text: string): { seconds: number; rest: string } | null {
  let s = ` ${digits(text)} `.replace(/\b(?:an|one|1) hour and a half\b|\b1 and a half hours?\b|দেড় ঘ[ণন]্টা(?:র)?/gi, '90 minutes').replace(/\b(\d+) and a half (hours?|minutes?)\b/gi, '$1.5 $2').replace(/\b(?:a )?quarter of an hour\b/gi, '15 minutes').replace(/\bhalf an? hour\b|আধা? ঘ[ণন]্টা(?:র)?/gi, '30 minutes').replace(/\bhalf a minute\b/gi, '30 seconds').replace(/\ban hour\b/gi, '1 hour').replace(/\ba (minute|second)\b/gi, '1 $1')
  let seconds = 0
  s = s.replace(new RegExp(`(\\d+(?:\\.\\d+)?)[ -]?${UNIT}(?![a-z\\u0980-\\u09ff])(?:\\s*(?:,|and)\\s*(?=\\d))?`, 'gi'), (_, n, u) => { seconds += Number(n) * size(u); return ' ' })
  return seconds > 0 && seconds <= 7 * 86_400 ? { seconds: Math.round(seconds), rest: s.replace(/\s+/g, ' ').trim() } : null
}
/** "10 minute timer", in contrast to "10 minutes left". */
export const sayLength = (seconds: number) => sayDuration(seconds).replace(/s(?= and |$)/g, '')
export function sayDuration(seconds: number): string {
  const n = Math.max(0, Math.round(seconds)), p = (x: number, w: string) => (x ? `${x} ${w}${x === 1 ? '' : 's'}` : ''), l = [p(Math.floor(n / 3600), 'hour'), p(Math.floor((n % 3600) / 60), 'minute'), n < 3600 ? p(n % 60, 'second') : ''].filter(Boolean)
  return l.length ? l.join(' and ') : '0 seconds'
}

// Sums
/** Works out a sum. Null when it is not only a sum. */
export function calculate(text: string): number | null {
  const s = digits(text.toLowerCase()).replace(/^(?:what(?:'s| is)|how much is|calculate|work out|compute)\s+/, '').replace(/[?=]/g, '').replace(/(\d),(\d)/g, '$1$2')
    .replace(/(\d+(?:\.\d+)?)\s*(?:%|percent|per cent)\s*(?:of|off)\s*(\d+(?:\.\d+)?)/g, (m, a, b) => (/off/.test(m) ? `(${b}-${a}/100*${b})` : `(${a}/100*${b})`)).replace(/\b(?:the )?square root of (\d+(?:\.\d+)?)/g, '($1^0.5)').replace(/\bsquared\b/g, '^2').replace(/\bcubed\b/g, '^3')
    .replace(/\bplus\b|\band\b(?=\s*\d)/g, '+').replace(/\bminus\b/g, '-').replace(/\btimes\b|\bmultiplied by\b|×|(?<=\d)\s*x\s*(?=\d)/g, '*').replace(/\bdivided by\b|\bover\b|÷/g, '/').replace(/\bto the power of\b/g, '^').replace(/\s+/g, '')
  if (!/^[\d.+\-*/^()]+$/.test(s) || !/\d[+\-*/^)]/.test(s) || /^\d+[-/]\d+[-/]\d+$/.test(s)) return null
  let i = 0
  const atom = (): number => { if (s[i] === '-') { i++; return -atom() } if (s[i] === '(') { i++; const v = sum(); if (s[i++] !== ')') throw 0; return v } const m = s.slice(i).match(/^\d+(?:\.\d+)?/); if (!m) throw 0; i += m[0].length; return Number(m[0]) }
  const power = (): number => { const a = atom(); if (s[i] !== '^') return a; i++; return a ** power() }
  const product = (): number => { let a = power(); while (s[i] === '*' || s[i] === '/') a = s[i++] === '*' ? a * power() : a / power(); return a }
  const sum = (): number => { let a = product(); while (s[i] === '+' || s[i] === '-') a = s[i++] === '+' ? a + product() : a - product(); return a }
  try { const v = sum(); return i === s.length && Number.isFinite(v) ? v : null } catch { return null }
}
export const sayNumber = (n: number) => (Math.abs(n) >= 1 || n === 0 ? n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(Number(n.toPrecision(3))))

// Units: name, words, kind, size in the base unit
const UNITS: [string, RegExp, string, number][] = [
  ['kilometres', /^(?:km|kms|kilomet(?:er|re)s?)$/, 'm', 1000], ['metres', /^(?:m|met(?:er|re)s?)$/, 'm', 1], ['centimetres', /^(?:cm|centimet(?:er|re)s?)$/, 'm', 0.01], ['millimetres', /^(?:mm|millimet(?:er|re)s?)$/, 'm', 0.001], ['miles', /^miles?$/, 'm', 1609.344], ['yards', /^yards?$/, 'm', 0.9144], ['feet', /^(?:feet|foot|ft)$/, 'm', 0.3048], ['inches', /^(?:inch|inches)$/, 'm', 0.0254],
  ['kilograms', /^(?:kg|kgs|kilos?|kilograms?)$/, 'g', 1000], ['grams', /^(?:g|grams?)$/, 'g', 1], ['pounds', /^(?:lbs?|pounds?)$/, 'g', 453.59237], ['ounces', /^(?:oz|ounces?)$/, 'g', 28.349523],
  ['litres', /^(?:l|lit(?:er|re)s?)$/, 'l', 1], ['millilitres', /^(?:ml|millilit(?:er|re)s?)$/, 'l', 0.001], ['gallons', /^gallons?$/, 'l', 3.785411784], ['cups', /^cups?$/, 'l', 0.2365882365],
  ['square metres', /^(?:square met(?:er|re)s?|sqm)$/, 'a', 1], ['square feet', /^(?:square (?:feet|foot)|sq ?ft)$/, 'a', 0.09290304], ['acres', /^acres?$/, 'a', 4046.8564224], ['hectares', /^hectares?$/, 'a', 10_000],
  ['gigabytes', /^(?:gb|gigabytes?)$/, 'b', 1000], ['megabytes', /^(?:mb|megabytes?)$/, 'b', 1], ['terabytes', /^(?:tb|terabytes?)$/, 'b', 1e6], ['hours', /^hours?$/, 't', 3600], ['minutes', /^minutes?$/, 't', 60], ['seconds', /^seconds?$/, 't', 1], ['days', /^days?$/, 't', 86_400], ['weeks', /^weeks?$/, 't', 604_800]
]
const unit = (w: string) => UNITS.find((u) => u[1].test(w.trim().toLowerCase()))
const degree = (w: string) => (/^(?:degrees? )?(?:celsius|centigrade|c)$/i.test(w.trim()) ? 'C' : /^(?:degrees? )?(?:fahrenheit|f)$/i.test(w.trim()) ? 'F' : null)
const MONEY: [string, RegExp][] = [['USD', /^(?:us )?dollars?$|^usd$/], ['BDT', /^(?:bangladeshi )?takas?$|^bdt$|^টাকা$/], ['MYR', /^(?:malaysian )?ringgits?$|^myr$|^rm$/], ['EUR', /^euros?$|^eur$/], ['GBP', /^(?:british )?pounds? sterling$|^british pounds?$|^gbp$/], ['INR', /^(?:indian )?rupees?$|^inr$/], ['PKR', /^pakistani rupees?$|^pkr$/], ['SGD', /^singapore dollars?$|^sgd$/], ['AUD', /^australian dollars?$|^aud$/], ['CAD', /^canadian dollars?$|^cad$/], ['AED', /^dirhams?$|^aed$/], ['SAR', /^(?:saudi )?riyals?$|^sar$/], ['CNY', /^yuan$|^rmb$|^cny$/], ['JPY', /^yen$|^jpy$/], ['IDR', /^(?:indonesian )?rupiahs?$|^idr$/], ['THB', /^(?:thai )?bahts?$|^thb$/], ['TRY', /^(?:turkish )?liras?$|^try$/], ['CHF', /^(?:swiss )?francs?$|^chf$/], ['KRW', /^(?:korean )?won$|^krw$/]]
export const money = (w: string) => MONEY.find((m) => m[1].test(w.trim().toLowerCase().replace(/^the /, '')))?.[0] ?? null
/** "5 miles in km": the answer as a sentence, or the two currencies when money is meant. */
function convert(text: string): string | Command | null {
  const s = digits(text.toLowerCase()).replace(/[?]/g, '').trim(), W = "([a-z ]+?)"
  const m = s.match(new RegExp(`^(?:convert |change |how much (?:is|are) |what(?:'s| is| are) |how many ${'%'}X% )?`.replace('|how many %X% ', '') + `(\\d+(?:\\.\\d+)?) ?${W} (?:in|to|into|as) ${W}$`)), h = s.match(new RegExp(`^how many ${W} (?:are |is )?(?:there )?(?:in|are in|is) (?:an? )?(\\d+(?:\\.\\d+)?)? ?${W}$`)), r = s.match(new RegExp(`^(?:what(?:'s| is) |look up |check |tell me |find )?(?:the )?(?:exchange )?(?:rate (?:of |for |from )?)?(?:an? |one |the )?${W} (?:to|in|into|and) (?:an? |the )?${W}(?: (?:exchange )?(?:rate|rates|today|now|right now))*$`))
  const [n, from, to] = m ? [Number(m[1]), m[2]!, m[3]!] : h ? [Number(h[2] ?? 1), h[3]!, h[1]!] : r ? [1, r[1]!, r[2]!] : [0, '', '']
  if (!from) return null
  const strip = (w: string) => w.replace(/ (?:exchange )?(?:rate|today|now|right now)$/g, '').trim(), a = money(strip(from)), b = money(strip(to))
  if (a && b && a !== b) return { tool: 'currency', args: { amount: n, from: a, to: b } }
  if (!m && !h) return null
  const x = degree(from), y = degree(to)
  if (x && y) return `${sayNumber(n)} degrees ${x === 'C' ? 'Celsius' : 'Fahrenheit'} is ${sayNumber(x === y ? n : x === 'C' ? n * 1.8 + 32 : (n - 32) / 1.8)} degrees ${y === 'C' ? 'Celsius' : 'Fahrenheit'}.`
  const u = unit(from), v = unit(to)
  return u && v && u[2] === v[2] ? `${sayNumber(n)} ${n === 1 ? u[0].replace(/feet$/, 'foot').replace(/inches$/, 'inch').replace(/s$/, '') : u[0]} is ${sayNumber((n * u[3]) / v[3])} ${v[0]}.` : null
}

// Places: name, other names, latitude, longitude, time zone
export interface Town { name: string; lat: number; lon: number; zone: string }
const TOWNS = `Dhaka|bangladesh,ঢাকা,bd|23.81|90.41|Asia/Dhaka
Chittagong|chattogram,চট্টগ্রাম|22.36|91.78|Asia/Dhaka
Sylhet|সিলেট|24.9|91.87|Asia/Dhaka
Khulna|খুলনা|22.85|89.54|Asia/Dhaka
Rajshahi|রাজশাহী|24.37|88.6|Asia/Dhaka
Cumilla|comilla|23.46|91.18|Asia/Dhaka
Cox's Bazar|coxs bazar|21.44|92.01|Asia/Dhaka
Kuala Lumpur|malaysia,kl,কুয়ালালামপুর|3.14|101.69|Asia/Kuala_Lumpur
Cyberjaya||2.92|101.66|Asia/Kuala_Lumpur
Putrajaya||2.93|101.69|Asia/Kuala_Lumpur
Shah Alam|selangor|3.07|101.52|Asia/Kuala_Lumpur
Johor Bahru|johor,jb|1.49|103.74|Asia/Kuala_Lumpur
Penang|george town|5.41|100.33|Asia/Kuala_Lumpur
Ipoh||4.6|101.08|Asia/Kuala_Lumpur
Melaka|malacca|2.19|102.25|Asia/Kuala_Lumpur
Kota Kinabalu|sabah|5.98|116.07|Asia/Kuching
Kuching|sarawak|1.55|110.36|Asia/Kuching
Singapore||1.35|103.82|Asia/Singapore
Jakarta|indonesia|-6.21|106.85|Asia/Jakarta
Bali|denpasar|-8.65|115.22|Asia/Makassar
Bangkok|thailand|13.76|100.5|Asia/Bangkok
Manila|philippines|14.6|120.98|Asia/Manila
Hanoi|vietnam|21.03|105.85|Asia/Bangkok
Ho Chi Minh City|saigon|10.82|106.63|Asia/Ho_Chi_Minh
Yangon|myanmar|16.87|96.2|Asia/Yangon
Delhi|new delhi,india|28.61|77.21|Asia/Kolkata
Kolkata|calcutta,কলকাতা|22.57|88.36|Asia/Kolkata
Mumbai||19.08|72.88|Asia/Kolkata
Bangalore|bengaluru|12.97|77.59|Asia/Kolkata
Chennai||13.08|80.27|Asia/Kolkata
Hyderabad||17.39|78.49|Asia/Kolkata
Karachi|pakistan|24.86|67.01|Asia/Karachi
Lahore||31.55|74.34|Asia/Karachi
Islamabad||33.68|73.05|Asia/Karachi
Kathmandu|nepal|27.72|85.32|Asia/Kathmandu
Colombo|sri lanka|6.93|79.86|Asia/Colombo
Dubai|uae|25.2|55.27|Asia/Dubai
Abu Dhabi||24.45|54.38|Asia/Dubai
Doha|qatar|25.29|51.53|Asia/Qatar
Riyadh|saudi arabia|24.71|46.68|Asia/Riyadh
Mecca|makkah|21.39|39.86|Asia/Riyadh
Jeddah||21.49|39.19|Asia/Riyadh
Kuwait City|kuwait|29.38|47.99|Asia/Kuwait
Tehran|iran|35.69|51.39|Asia/Tehran
Istanbul|turkey,türkiye|41.01|28.98|Europe/Istanbul
Ankara||39.93|32.86|Europe/Istanbul
Cairo|egypt|30.04|31.24|Africa/Cairo
Lagos|nigeria|6.52|3.38|Africa/Lagos
Nairobi|kenya|-1.29|36.82|Africa/Nairobi
Johannesburg|south africa|-26.2|28.05|Africa/Johannesburg
Casablanca|morocco|33.57|-7.59|Africa/Casablanca
London|england,uk,united kingdom,britain,লন্ডন|51.51|-0.13|Europe/London
Manchester||53.48|-2.24|Europe/London
Birmingham||52.49|-1.89|Europe/London
Edinburgh|scotland|55.95|-3.19|Europe/London
Dublin|ireland|53.35|-6.26|Europe/Dublin
Paris|france|48.86|2.35|Europe/Paris
Berlin|germany|52.52|13.41|Europe/Berlin
Munich||48.14|11.58|Europe/Berlin
Frankfurt||50.11|8.68|Europe/Berlin
Amsterdam|netherlands,holland|52.37|4.9|Europe/Amsterdam
Brussels|belgium|50.85|4.35|Europe/Brussels
Madrid|spain|40.42|-3.7|Europe/Madrid
Barcelona||41.39|2.17|Europe/Madrid
Lisbon|portugal|38.72|-9.14|Europe/Lisbon
Rome|italy|41.9|12.5|Europe/Rome
Milan||45.46|9.19|Europe/Rome
Vienna|austria|48.21|16.37|Europe/Vienna
Zurich|switzerland|47.38|8.54|Europe/Zurich
Prague|czechia|50.08|14.44|Europe/Prague
Budapest|hungary|47.5|19.04|Europe/Budapest
Warsaw|poland|52.23|21.01|Europe/Warsaw
Stockholm|sweden|59.33|18.07|Europe/Stockholm
Oslo|norway|59.91|10.75|Europe/Oslo
Copenhagen|denmark|55.68|12.57|Europe/Copenhagen
Helsinki|finland|60.17|24.94|Europe/Helsinki
Athens|greece|37.98|23.73|Europe/Athens
Moscow|russia|55.76|37.62|Europe/Moscow
Kyiv|ukraine|50.45|30.52|Europe/Kyiv
New York|nyc,america,usa|40.71|-74.01|America/New_York
Washington|washington dc|38.91|-77.04|America/New_York
Boston||42.36|-71.06|America/New_York
Miami||25.76|-80.19|America/New_York
Chicago||41.88|-87.63|America/Chicago
Houston||29.76|-95.37|America/Chicago
Dallas|texas|32.78|-96.8|America/Chicago
Denver||39.74|-104.99|America/Denver
Los Angeles|la,california|34.05|-118.24|America/Los_Angeles
San Francisco||37.77|-122.42|America/Los_Angeles
Seattle||47.61|-122.33|America/Los_Angeles
Toronto|canada|43.65|-79.38|America/Toronto
Montreal||45.5|-73.57|America/Toronto
Vancouver||49.28|-123.12|America/Vancouver
Mexico City|mexico|19.43|-99.13|America/Mexico_City
São Paulo|sao paulo,brazil|-23.55|-46.63|America/Sao_Paulo
Buenos Aires|argentina|-34.6|-58.38|America/Argentina/Buenos_Aires
Tokyo|japan|35.68|139.69|Asia/Tokyo
Osaka||34.69|135.5|Asia/Tokyo
Seoul|south korea,korea|37.57|126.98|Asia/Seoul
Beijing|china|39.9|116.41|Asia/Shanghai
Shanghai||31.23|121.47|Asia/Shanghai
Hong Kong||22.32|114.17|Asia/Hong_Kong
Taipei|taiwan|25.03|121.57|Asia/Taipei
Sydney|australia|-33.87|151.21|Australia/Sydney
Melbourne||-37.81|144.96|Australia/Melbourne
Brisbane||-27.47|153.03|Australia/Brisbane
Perth||-31.95|115.86|Australia/Perth
Auckland|new zealand|-36.85|174.76|Pacific/Auckland`.split('\n').map((l) => { const [name, also, lat, lon, zone] = l.split('|') as [string, string, string, string, string]; return { name, also: also.split(',').filter(Boolean), lat: Number(lat), lon: Number(lon), zone } })
const flat = (s: string) => s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M} ]/gu, '').replace(/^the /, '').trim()
export function town(say: string): Town | null {
  const s = flat(say), t = TOWNS.find((x) => flat(x.name) === s || x.also.some((a) => flat(a) === s))
  return t ? { name: t.name, lat: t.lat, lon: t.lon, zone: t.zone } : null
}
/** The city that fits the time zone of the computer. */
export const townOfZone = (zone: string): Town | null => { const t = TOWNS.find((x) => x.zone === zone); return t ? { name: t.name, lat: t.lat, lon: t.lon, zone: t.zone } : null }

// Names by sound
const bare = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '')
const bones = (s: string) => { const w = bare(s).replace(/ph/g, 'f').replace(/ch|ck|q/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's').replace(/mb\b/g, 'm').replace(/v/g, 'f').replace(/wh/g, 'w'); return (w.charAt(0) + w.slice(1).replace(/[aeiouyhw]/g, '')).replace(/(.)\1+/g, '$1') }
function steps(a: string, b: string): number { let row = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + +(a[i - 1] !== b[j - 1]))); row = next } return row[b.length]! }
const near = (a: string, b: string) => { const x = bare(a), y = bare(b), p = bones(a), q = bones(b); return x && y ? 0.5 * (1 - steps(x, y) / Math.max(x.length, y.length)) + 0.5 * (1 - steps(p, q) / Math.max(p.length, q.length)) : 0 }
/** What a name that was heard wrongly most likely means. Null when nothing is close, or two are equally close. */
export function bySound<T>(say: string, list: T[], name: (x: T) => string): T | null {
  if (bare(say).length < 3) return null
  const l = list.map((x) => { const n = name(x), words = n.split(/[\s.]+/).filter((w) => w.length > 3); return { x, at: Math.max(near(say, n), ...words.map((w) => near(say, w) - 0.02)) } }).sort((a, b) => b.at - a.at)
  return l[0] && l[0].at >= 0.75 && (!l[1] || l[0].at - l[1].at >= 0.06) ? l[0].x : null
}
/** Short names that everybody uses. */
export const NICK: Record<string, string[]> = { 'vs code': ['Visual Studio Code'], vscode: ['Visual Studio Code'], code: ['Visual Studio Code'], word: ['Microsoft Word'], excel: ['Microsoft Excel'], powerpoint: ['Microsoft PowerPoint'], outlook: ['Microsoft Outlook'], teams: ['Microsoft Teams'], edge: ['Microsoft Edge'], camera: ['Photo Booth', 'Camera'], photos: ['Photos'], zoom: ['zoom.us', 'Zoom'], calculator: ['Calculator'], photoshop: ['Adobe Photoshop'], premiere: ['Adobe Premiere Pro'], 'premiere pro': ['Adobe Premiere Pro'], browser: ['Google Chrome', 'Safari', 'Firefox', 'Arc'], 'the browser': ['Google Chrome', 'Safari'], 'text editor': ['TextEdit'], 'system preferences': ['System Settings'], 'computer settings': ['System Settings'], 'mac settings': ['System Settings'], 'what\'s app': ['WhatsApp'], 'whats app': ['WhatsApp'], 'apple music': ['Music'], 'app store': ['App Store'], terminal: ['Terminal'] }
const BANGLA_NAMES: [RegExp, string][] = [[/ক্রোম/, 'Chrome'], [/ইউটিউব/, 'YouTube'], [/(?:হোয়াটস|হোয়াটস|ওয়াটস)\s?(?:অ্যাপ|এপ|আপ|্যাপ)/, 'WhatsApp'], [/ফেসবুক/, 'Facebook'], [/জিমেইল/, 'Gmail'], [/ক্যালেন্ডার/, 'Calendar'], [/স্পটিফাই/, 'Spotify'], [/সাফারি/, 'Safari'], [/ই-?মেইল/, 'Email'], [/টেলিগ্রাম/, 'Telegram'], [/ক্যামেরা/, 'camera'], [/সেটিংস?/, 'Settings'], [/টাস্ক/, 'Tasks'], [/নোট/, 'Notes'], [/লিংকডইন/, 'LinkedIn'], [/ক্যাপকাট/, 'CapCut']]

/** Takes off the polite words around a request. */
export const request = (raw: string) => {
  let s = raw.trim().replace(/[.!?।]+$/, ''), before = ''
  while (s !== before) { before = s; s = s.replace(/^(?:hey|ok|okay|please|asistoo|kindly|just|alright|well|so|u+m+|u+h+m*|e+r+m*|hmm+|hey there|yeah so|(?:can|could|would|will) (?:you|u)(?: please)?|i(?:'d| would)? (?:want|like|need) you to|go ahead and|is it possible to|i want to (?=open|see the))[,\s]+/i, '').replace(/[,\s]+(?:please|for me|right now|thanks|thank you|if you can)$/i, '').trim() }
  return s
}
const cmd = (tool: string, args: Record<string, unknown>): Command => ({ tool, args })
/** Everyday requests. The dates of alarms are read by the app, which knows what day it is. */
export function everyday(s: string): Command | null {
  const low = s.toLowerCase().replace(/’/g, "'"), say = (text: string) => cmd('answer', { what: 'said', text })
  let m: RegExpMatchArray | null
  // Clicking, scrolling and keys. "Stop listening" and plain typing have their own place.
  const h = hand(s)
  if (h && !(h.do === 'mode' && !h.mode) && !(h.do === 'type' && !h.enter)) return cmd('hands', { ...h })
  const text = textWish(s)
  if (text) return cmd('rewrite_text', { wish: text })
  // A new person, in the words people use
  if ((m = s.match(/^(?:create|add|make|save|register|put in) (?:an? |the |my )?(?:new )?(contact|person|student|client|customer|partner|lead|agent)(?: (?:called|named|for))?[:,]? ([\p{L}][\p{L}\p{M}.'’ -]{1,60}?)(?=$|,| from | with | to (?:the |my )?| in (?:the |my )?)(.*)$/iu)) && !/^(?:to|from|with|in|field|list|page|tag|group|stage|pipeline|and|who|that)\b/i.test(m[2]!)) {
    const more = m[3]!, get = (re: RegExp) => more.match(re)?.[1]?.trim() ?? ''
    return cmd('add_person', { name: m[2]!.replace(/(^|[\s-])(\p{Ll})/gu, (_, a: string, b: string) => a + b.toUpperCase()), kind: m[1]!.toLowerCase(), country: get(/\bfrom (\p{L}[\p{L} ]+?)(?=$|,| and | with | to (?:the|my) | in (?:the|my) )/iu), pipeline: get(/\b(?:to|in|into) (?:the |my )(.+?)(?: pipeline| list)?$/i), email: get(/([^\s,]+@[^\s,]+\.[a-z]+)/i), phone: get(/(\+?\d[\d -]{6,}\d)/), city: get(/\bcity (\p{L}[\p{L} ]+?)(?=$|,| with )/iu), university: get(/\buniversity (.+?)(?=$|,| with )/i), course: get(/\bcourse (.+?)(?=$|,| with )/i) })
  }
  if ((m = s.match(/^(?:add|put) ([\p{Lu}][\p{L}.'’ -]{2,60}?) (?:to|in|into) (?:the |my )?(.{2,40}?) (?:pipeline|board)$/u))) return cmd('add_person', { name: m[1], pipeline: m[2] })
  // An own short name: "when I say code, open VS Code"
  if ((m = s.match(/^when i say "?([\p{L}\p{N} ]{2,30}?)"?,? (?:(?:i )?mean|you (?:should )?open|open|launch|start) (?:the |my )?([^,]{2,60})$/iu)) && !/\b(?:and|then)\b/i.test(m[2]!)) return cmd('nickname', { name: m[1], what: m[2] })
  if ((m = s.match(/^forget (?:the )?(?:short name|nickname) "?(.{2,30}?)"?$/i))) return cmd('nickname', { name: m[1], what: '' })
  if (/^what (?:can(?:'t|not) you do|could(?:n't| not) you do|did you (?:miss|not understand))(?: yet| so far| for me| this week)?$/.test(low)) return cmd('answer', { what: 'missed' })
  // Earlier conversations, and the briefing that is being read
  if ((m = s.match(/^(?:what did (?:we|you|i) (?:say|talk|discuss|decide|agree|ask|tell you)|did (?:we|i) (?:talk|speak|ask|say anything)|when did (?:we|i) (?:talk|speak|ask))(?: about| on)? (.+)$/i)) && !/^(?:today|yesterday)$/i.test(m[1]!) && !/to remember$/i.test(m[1]!)) return cmd('earlier', { about: m[1] })
  if (/^(?:save|keep|write down|note down) (?:that|this|it|our (?:ideas|talk|conversation|chat)|the (?:ideas|conversation|answer))(?: (?:as|in|to) (?:a |my )?notes?)?$/.test(low)) return cmd('save_talk', {})
  if (/^(?:skip(?: (?:this|that|it))?|next(?: one| part)?|go on|continue)$/.test(low)) return cmd('steer', { do: 'skip' })
  if (/^(?:(?:tell me |say |read )?more(?: about (?:that|this|it))?|(?:give me )?(?:more )?details(?: please)?)$/.test(low)) return cmd('steer', { do: 'more' })
  if ((m = s.match(/^(?:from now on )?call me ([\p{L}]{2,20})$/iu)) && !/^(?:back|later|now|today|tomorrow|tonight|again|when|if|at|in|soon|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i.test(m[1]!)) return cmd('change_setting', { setting: 'what you call me', value: m[1] })
  // The screen, looked at once and only when asked
  m = low.match(/^(?:where(?:'s| is| do i find)|find|show me|point to) (?:the |a )?(.{2,40}?) (?:button|menu|icon|link|field|tab|option|setting)(?: (?:on|in) (?:my |the |this )?(?:screen|window|app|page))?$/) ?? low.match(/^(?:where(?:'s| is)|find) (?:the )?(.{2,40}?) on (?:my |the |this )screen$/)
  if (m) return cmd('look_screen', { question: s, find: m[1] })
  if (/^(?:please )?(?:(?:have a |take a )?look at|check|see|read|explain|describe|summari[sz]e|translate) (?:me )?(?:my|the|this|what(?:'s| is) on (?:my|the)) screen\b/.test(low) || /^what(?:'s| is| do you see)(?: wrong)? on (?:my|the) screen$/.test(low) || /^(?:explain|read|translate|what(?:'s| is| does)) (?:me )?(?:this|the) (?:error|message|warning|table|window|dialog|chart|graph|form|pop-?up|picture)(?: (?:message|box))?(?: on (?:my|the) screen)?(?: (?:mean|say|about|tell me))?$/.test(low) || /^help me (?:answer|with|fill in|understand) (?:this|what is on (?:my|the) screen)(?: (?:message|form|error|page|e-?mail))?$/.test(low) || (/ on (?:my|the) screen$/.test(low) && /^(?:what|which|who|how|is|are|why|read|explain|translate)\b/.test(low))) return cmd('look_screen', { question: s, find: '' })
  // Counting the people in the pipelines
  if ((m = s.match(/^how many (people|contacts|persons|students|partners|clients|applications|jobs|leads)(?: (?:do i have|are there|are))?(?: (?:in|on) (?:my |the )?(?:contacts|contact list|app|pipelines?))?(?: (?:who are |that are )?from ([\p{L} ]{2,40}?))?(?: (?:are )?(?:in|at) (?:the |my )?(?:stage )?(.{2,40}?)(?: stage)?)?(?: do i have)?$/iu))) return cmd('count_people', { kind: m[1]!.toLowerCase(), from: m[2] ?? '', stage: m[3] ?? '' })
  if ((m = s.match(/^(?:who|which (students|partners|clients|people|contacts))(?: in my contacts| do i have)? (?:is|are|comes?) from ([\p{L} ]{2,40})$/iu))) return cmd('count_people', { kind: m[1]?.toLowerCase() ?? '', from: m[2], stage: '', list: true })
  if ((m = s.match(/^(?:who|which (students|partners|clients|people)) (?:is|are) (?:in|at) (?:the )?(?:stage )?(.{2,40}?) stage$/i))) return cmd('count_people', { kind: m[1]?.toLowerCase() ?? '', from: '', stage: m[2], list: true })
  // Quiet time, and what was learned
  if ((m = low.match(/^(?:(?:give me|show me|i want) )?(fewer|less|more|no|no more) (?:hints|tips|suggestions)(?: please)?$/) ?? low.match(/^(?:stop|don'?t) (?:giving|sending|give|send) me (hints|tips|suggestions)$/))) return cmd('change_setting', { setting: 'hints', value: /^(?:fewer|less)/.test(m[1]!) ? 'quiet' : m[1] === 'more' ? 'lively' : 'off' })
  if ((m = s.match(/^(?:(?:start |begin |i need |give me )?(?:some )?(?:focus|quiet)(?: time)?|(?:please )?leave me (?:alone|in peace)|let me (?:work|focus|concentrate)|(?:do not|don'?t) (?:talk to|interrupt|bother) me)(?: (for|until|till) (.+))?$/i)) && (m[1] || /time|alone|peace|let me|me$/i.test(s))) return cmd('focus', { until: m[1] ? `${/^for$/i.test(m[1]) ? '' : 'until '}${m[2]}` : '' })
  if (/^(?:(?:end|stop|finish) (?:the |my )?(?:focus|quiet)(?: time)?|(?:focus|quiet) time is over|you can talk(?: to me)? again)$/.test(low)) return cmd('focus', { until: 'end' })
  if ((m = s.match(/^(?:i(?:'m| am) (?:now )?(?:starting|beginning|working)(?: (?:on|with))?|(?:let'?s |i )?(?:start|begin) (?:work(?:ing)? )?(?:on|with)) (?:my |the )?(.{3,120}?)(?: now)?$/i))) return cmd('start_task', { task: m[1] })
  if (/^(?:what do you know about (?:how i work|my (?:habits|work|way of working))|what have you noticed(?: about (?:me|how i work|my work))?|(?:show|tell) me my habits|what are my habits|how do i work|when do i work best|what is my best time(?: (?:for work|to work))?)$/.test(low)) return cmd('habits', { what: 'seen' })
  if (/^(?:what (?:got|has got|became|is) better(?: this week)?|(?:give me |show me |tell me )?(?:my |the |your )?weekly report|how (?:are|did) you (?:doing|do|improving|improve)(?: this week| lately)|are you getting better|what did you learn this week|how was (?:my|the|our) week)$/.test(low)) return cmd('habits', { what: 'week' })
  // The web
  if (/^(?:give me |start |read |tell me )?(?:my |the |a |an )?(?:(?:morning|evening|daily|quick|full) )?(?:brief(?:ing)?|rundown)(?: for today| of the day| of my day)?$|^brief me(?: on my day| for today)?$/.test(low)) return cmd('briefing', {})
  if ((m = low.match(/^(summari[sz]e|explain|read|save|bookmark|watch|translate)(?: me)? (?:this|the current|the open) (?:page|article|website|web page|site|tab)(?: (?:to|into|for|in) (.+))?$/))) return cmd('page', { do: /^summ|^read/.test(m[1]!) ? 'summary' : /^save|^book/.test(m[1]!) ? 'save' : m[1], words: m[2] ?? '' })
  if (/^(?:what(?:'s| is) this (?:page|article|website|site) (?:about|saying)|what does this (?:page|article) say|tell me what this (?:page|article) (?:says|is about))$/.test(low)) return cmd('page', { do: 'summary', words: '' })
  if (/^(?:make|create|add) (?:a |some )?tasks? (?:from|out of|for) this (?:page|article|website)$/.test(low)) return cmd('page', { do: 'tasks', words: '' })
  if ((m = low.match(/^(?:tell me|let me know|notify me) (?:when|if) (?:this|the) (?:page|website|site) (?:changes|is updated|mentions (.+)|says (?:something )?(?:about )?(.+))$/))) return cmd('page', { do: 'watch', words: m[1] ?? m[2] ?? '' })
  if (/^(?:what|which) pages? (?:do you|are you) watch(?:ing)?$|^(?:show|list) (?:the |my )?watched pages$/.test(low)) return cmd('page', { do: 'list', words: '' })
  if ((m = low.match(/^(?:stop|don't) watch(?:ing)? (?:the |this )?(?:page )?(.+)$/))) return cmd('page', { do: 'unwatch', words: m[1] })
  if ((m = s.match(/^(?:research|(?:do|start|make) (?:some |a |me a )?research (?:on|about|into)|write (?:me )?(?:a |an )?(?:short )?report (?:on|about)) (.+)$/i))) return cmd('research', { topic: m[1] })
  if (/^(?:stop|cancel) (?:the |your )?research$/.test(low)) return cmd('research', { topic: '' })
  if ((m = s.match(/^(?:look up|find out(?: about)?|check online|(?:search|look)(?: up)? (?:the (?:web|internet)|online) and tell me|ask the (?:web|internet))[:,]? (.+)$/i)) && !/\b(?:on|in) (?:linkedin|youtube|google|maps?|wikipedia)$/i.test(m[1]!)) return cmd('ask_web', { question: m[1] })
  if (/^(?:remind|remember|take (?:a |down )?note|note|search|google|email|reply|draft|when i say)\b/.test(low)) return null
  // Timers, alarms and the stopwatch
  if (/\bstop ?watch\b|স্টপওয়াচ/.test(low)) return cmd('timer', { do: /\b(?:stop|end|finish|reset|cancel)\b(?! ?watch)|বন্ধ/.test(low) ? 'stop' : /\b(?:how|show|check|what)\b/.test(low) ? 'left' : 'start', kind: 'stopwatch' })
  const alarm = /\balarms?\b|\bwake me\b|অ্যালার্ম|এলার্ম|জাগি/.test(low), timer = /\b(?:timers?|countdown)\b|টাইমার/.test(low), long = duration(s)
  if (/^(?:how (?:much|long|many (?:minutes|seconds|hours))(?: time)?(?: are| is| do i have| have i got)?(?: still)? (?:left|remaining|to go)|what time is left|(?:কত|আর কত) (?:সময়|সময়|ক্ষণ).*(?:বাকি|আছে))(?: (?:on|for|in) .+)?$/.test(low) || ((timer || alarm) && /\b(?:how (?:much|long)|left|remaining|show|list|what|which|check|do i have|status)\b|কত|বাকি/.test(low) && !long)) return cmd('timer', { do: 'left', name: label(s) })
  if ((timer || alarm) && /\b(?:cancel|stop|delete|remove|clear|end|turn off|switch off|kill|dismiss)\b|বন্ধ|বাদ|মুছ/.test(low)) return cmd('timer', { do: 'cancel', kind: alarm ? 'alarm' : 'timer', name: /\b(?:all|every)\b|সব/.test(low) ? 'all' : label(s) })
  if (timer && /\bpause\b/.test(low)) return cmd('timer', { do: 'pause', name: label(s) })
  if (timer && /\b(?:resume|continue|unpause)\b/.test(low)) return cmd('timer', { do: 'resume', name: label(s) })
  if (long && (m = low.match(/^(?:add|give me|put)(?: another)? (?:.+?)( more)?(?: (?:to|on) (?:the |my )?(?:.+ )?timer)?$/)) && (/^add\b|\banother\b|\bmore\b/.test(low)) && !/\btask|note|event|meeting|list\b/.test(low) && /^(?:add|give me|put|another|more|to|on|the|my|timer|\s)*$/.test(digits(low.replace(/\b(?:the|my) (.+) timer$/, 'timer')).replace(new RegExp(`(\\d+(?:\\.\\d+)?|an?) ?${UNIT}`, 'gi'), ''))) return cmd('timer', { do: 'add', seconds: long.seconds, name: label(s) })
  if (timer || (long && /^(?:set|start|begin) /.test(low) && !/\bmeeting|event|task|focus|call\b/.test(low) && /^(?:set|start|begin)(?: for)?$/.test(long.rest.toLowerCase()))) return cmd('timer', { do: 'set', kind: 'timer', seconds: long?.seconds ?? 0, name: label(long?.rest ?? s) })
  if (long && (m = long.rest.match(/^(?:for )?(?:the |my )?([\p{L} ]{2,30})$/iu)) && /^(?:\d|[a-z]+ (?:minute|hour|second))/.test(digits(low)) && /\bfor\b/.test(low)) return cmd('timer', { do: 'set', kind: 'timer', seconds: long.seconds, name: m[1]!.replace(/^for (?:the |my )?/i, '') })
  if (alarm) return cmd('timer', { do: 'set', kind: 'alarm', when: digits(s).replace(/\b(?:please|set|make|create|an?|(?:the |my )?alarm|wake me up|wake me|up)\b|অ্যালার্ম|এলার্ম|(?:সেট )?(?:করো|কর|দাও|দিও)|(?:আমাকে )?জাগি\S*/gi, ' ').replace(/\bfor (?=\d|noon)/i, 'at ').replace(/^\s*(?:for\s+)?(?=\d{1,2}(?::\d\d)?\s*$)/i, 'at ').replace(/\bfor (?=tomorrow)/i, '').replace(/\s+/g, ' ').trim(), name: '', ...(/wake|জাগ/.test(low) && { wake: true }) })
  // Sums, units and money
  const sum = /\d|\b(?:plus|minus|times|divided|percent)\b/.test(low) ? calculate(low) : null
  if (sum !== null) return say(`That is ${sayNumber(sum)}.`)
  const c = convert(low)
  if (c) return typeof c === 'string' ? say(c) : c
  if ((m = low.match(/^how (?:many days|long)(?: is it| are there)?(?: left)? (?:until|till|to|before) (?:the )?(.+)$/))) return cmd('days_until', { when: m[1] })
  // Cities
  if ((m = low.match(/^(?:what(?:'s| is)(?: the)? time|what time is it|tell me the time|(?:the )?(?:current )?time)(?: now| right now)? in (.+?)(?: now| right now)?$/))) return cmd('city_time', { place: m[1] })
  if (/^(?:what|how|is|will|do|does|tell|show|check|give|should|the|today|tomorrow|weather|forecast|আজ|কাল|আগামী|আবহাওয়া|বৃষ্টি)/.test(low) && /\b(?:weather|forecast|temperature|umbrella)\b|\b(?:rain(?:ing|y)?|snow(?:ing)?)\b|\bhow (?:hot|cold|warm) is it\b|আবহাওয়া|আবহাওয়া|বৃষ্টি/.test(low) && low.split(' ').length <= 14) {
    const place = low.match(/\b(?:in|for|at) (?!the (?:morning|afternoon|evening|next)|today|tomorrow|this|next)([a-z' ]+?)(?: (?:today|tomorrow|tonight|now|right now|this \w+|on \w+day|like))*$/)?.[1]
    return cmd('weather', { place: place ?? '', day: /\btomorrow\b|আগামীকাল|কাল(?:কে)?(?=\s|$)/.test(low.replace(/আজকে?/g, '')) ? 'tomorrow' : low.match(/\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/)?.[0] ?? (/\bweek\b/.test(low) ? 'week' : 'today') })
  }
  // Music
  if ((m = low.match(/^(pause|stop|resume|continue|play|start|unpause|turn off)(?: (?:the|my|some|this|playing))*(?: (music|song|songs|track|playback|spotify|video|gaan))(?: (?:on|in) (?:spotify|apple music|the background))?$/)) || (m = low.match(/^(pause|resume|unpause)(?: it| that)?$/)) || (m = low.match(/^(play)(?: it| again)?$/))) return cmd('music', { do: /^(?:pause|stop|turn)/.test(m[1]!) ? 'pause' : 'play' })
  if (/^(?:গান|মিউজিক)\S*\s+(?:বন্ধ|থামা)/.test(low)) return cmd('music', { do: 'pause' })
  if (/^(?:একটা |কিছু )?(?:গান|মিউজিক)\S*\s+(?:চালা|বাজা|ছাড়|ছাড়|প্লে)/.test(low)) return cmd('music', { do: 'play' })
  if (/^(?:play |go to )?(?:the )?next(?: (?:song|track|one))$|^skip(?: (?:this|the|that))?(?: (?:song|track|one))$/.test(low)) return cmd('music', { do: 'next' })
  if (/^(?:play |go to |go back to )?(?:the )?(?:previous|last)(?: (?:song|track|one))$/.test(low)) return cmd('music', { do: 'previous' })
  if (/^(?:what(?:'s| is) (?:this song|playing|this music|the name of this song)|(?:which|what) song is (?:this|playing))(?: now| right now)?$/.test(low)) return cmd('music', { do: 'name' })
  if ((m = s.match(/^play (?:me )?(?:some |a |the )?(.{2,80}?)(?: (?:on|in|from) (spotify|youtube|apple music))?$/i)) && !/^(?:game|with)\b/i.test(m[1]!)) return cmd('music', { do: 'find', what: m[1], where: (m[2] ?? '').toLowerCase() })
  // The computer
  const it = '(?:the |my |this )?(?:computer|mac|laptop|pc|macbook|machine|system)'
  if (/^(?:take|make|grab|get|capture)(?: me)? (?:a |the |another )?(?:screen ?shot|screen ?capture|screen|picture of (?:my |the )?screen)(?: of (?:the |my )?screen)?$|^screen ?shot$|স্ক্রিনশট/.test(low)) return cmd('computer', { do: 'screenshot' })
  if (new RegExp(`^lock(?: ${it}| (?:the |my )?screen| it)?$|(?:কম্পিউটার|ম্যাক|স্ক্রিন)\\S* লক`).test(low)) return cmd('computer', { do: 'lock' })
  if (new RegExp(`^(?:put|send) ${it} to sleep$|^(?:make )?${it} sleep$|^sleep ${it}$`).test(low)) return cmd('computer', { do: 'sleep' })
  if (new RegExp(`^(?:shut ?down|turn off|switch off|power off)(?: ${it})$|^shut ?down$`).test(low)) return cmd('computer', { do: 'shutdown' })
  if (new RegExp(`^(?:restart|reboot)(?: ${it})?$`).test(low)) return cmd('computer', { do: 'restart' })
  if ((m = low.match(/^(?:(?:turn|switch|set|change|go|enable|disable|use|activate)\b.*)?\b(dark|light|night) (?:mode|theme)(?: (on|off))?$|ডার্ক মোড/))) return cmd('computer', { do: (m[1] === 'light') !== (/\boff\b|\bdisable\b|বন্ধ/.test(low)) ? 'light' : 'dark' })
  if (/\bbright(?:ness|er)?\b|^dim (?:the |my )?(?:screen|display)$|^(?:make )?(?:the |my )?screen (?:darker|brighter)$/.test(low) && low.split(' ').length <= 8) return cmd('computer', { do: /\b(?:down|lower|reduce|decrease|less|dim|darker)\b/.test(low) ? 'dimmer' : 'brighter' })
  if (/\bbattery\b|ব্যাটারি|চার্জ কত/.test(low) && /^(?:how|what|is|check|show|tell|battery|do|আমার|ব্যাটারি|চার্জ|কত)/.test(low) && low.split(' ').length <= 10) return cmd('computer', { do: 'battery' })
  if (/^(?:how much|what|check|show|do i have|tell).*\b(?:storage|disk space|free space|space)\b/.test(low) && low.split(' ').length <= 12 && !/taking|using|eating/.test(low)) return cmd('computer', { do: 'storage' })
  if ((m = low.match(/^(?:turn|switch) (on|off) (?:the |my )?wi-?fi$|^(?:turn|switch) (?:the |my )?wi-?fi (on|off)$|^(enable|disable|disconnect) (?:the |my )?wi-?fi$/))) return cmd('computer', { do: /on|enable/.test(m[1] ?? m[2] ?? m[3]!) ? 'wifi_on' : 'wifi_off' })
  if (/^(?:(?:turn|switch) (on|off)|start|stop|enable|disable)(?: the)? (?:do not disturb|don'?t disturb|dnd|focus(?: mode)?)(?: mode)?$|^(?:turn |switch )?(?:do not disturb|dnd|focus mode) (on|off)$|^(?:please )?(?:do not|don'?t) disturb(?: me)?$|^no notifications(?: please)?$/.test(low)) return cmd('computer', { do: /\b(?:off|stop|disable)\b/.test(low) ? 'quiet_off' : 'quiet_on' })
  // Windows
  const win = '(?:this|the|my) (?:window|app)'
  if ((m = low.match(new RegExp(`^(?:put|move|snap|send) ${win} (?:to|on) (?:the )?(left|right)(?: (?:side|half))?(?: of the screen)?$`)))) return cmd('window', { do: m[1], apps: [] })
  if (new RegExp(`^(?:make ${win} (?:bigger|full size|as big as possible)|maximi[sz]e(?: ${win})?|fill the screen)$`).test(low)) return cmd('window', { do: 'big', apps: [] })
  if (new RegExp(`^(?:make|put|turn) ${win} (?:in |to |into )?full ?screen$|^(?:go )?full ?screen$`).test(low)) return cmd('window', { do: 'full', apps: [] })
  if ((m = s.match(/^(?:put|show|open|arrange|place) (.{2,40}?) and (.{2,40}?) (?:side by side|next to each other)$/i))) return cmd('window', { do: 'beside', apps: [m[1], m[2]] })
  if ((m = s.match(/^(?:put|move|snap) (.{2,40}?) (?:on|to) the (left|right)(?: (?:side|half))?(?: of the screen)?$/i)) && !/\b(?:list|task|note|meeting|it|that)\b/i.test(m[1]!)) return cmd('window', { do: m[2]!.toLowerCase(), apps: [m[1]] })
  const f = fileWish(s)
  if (f) return cmd(f.do === 'attach' || f.do === 'detach' || f.do === 'attached' ? 'attach' : 'files', { ...f })
  // What was copied, typing, lists, files and shortcuts
  if (/^(?:read|what(?:'s| is| did)|show)(?: me| out)?(?: i(?: just)?)?(?: (?:my|the|on|in|what i(?: just)?))*(?: (?:clipboard|cop(?:y|ied)))+(?: aloud)?$/.test(low)) return cmd('clipboard', { do: 'read' })
  if ((m = low.match(/^(?:make|save|turn|add|put) (?:what i(?: just)? copied|(?:my |the )?clipboard|the copied text)(?: (?:as|into|to|in))? (?:a |my )?(task|note)s?$/))) return cmd('clipboard', { do: m[1] })
  if ((m = low.match(/^(?:make|create|add|write|save|take) (?:me )?(?:a |an |another |new )*(task|note)s? (?:from|of|with|out of) (?:what i(?: just)? copied|(?:my |the )?clipboard|the copied text)$/))) return cmd('clipboard', { do: m[1] })
  if ((m = low.match(/^(translate|summari[sz]e|explain|fix|correct|improve|rewrite|shorten) (?:what i(?: just)? copied|(?:my |the )?clipboard|the copied text)(.*)$/))) return cmd('clipboard', { do: 'ask', wish: `${m[1]}${m[2]}` })
  if ((m = s.match(/^type(?: this| out| the following)?(?: here| in here)?[:,]?\s+(.+)$/i)) && !/^(?:of|for me)\b/i.test(m[1]!)) return cmd('type_text', { text: punctuate(m[1]!) })
  if ((m = s.match(/^(?:add|put) (.+?) (?:to|on|in) (?:my |the |our )?([\p{L} ]{3,25}?) list$/iu)) && !/^(?:to-?do|task|a new|reading)$/i.test(m[2]!)) return cmd('list_item', { do: 'add', list: m[2], items: m[1]!.split(/\s*,\s*(?:and )?|\s+and\s+/i).filter(Boolean) })
  if ((m = low.match(/^(?:what(?:'s| is)(?: on| in)?|read(?: me)?|show(?: me)?|tell me) (?:my |the |our )?([\p{L} ]{3,25}?) list$/u)) && !/^(?:to-?do|task)$/.test(m[1]!)) return cmd('list_item', { do: 'read', list: m[1] })
  if ((m = s.match(/^(?:remove|delete|take|cross|tick) (.+?) (?:from|off|on) (?:my |the |our )?([\p{L} ]{3,25}?) list$/iu))) return cmd('list_item', { do: 'remove', list: m[2], items: m[1]!.replace(/ off$/i, '').split(/\s*,\s*(?:and )?|\s+and\s+/i).filter(Boolean) })
  if ((m = low.match(/^(?:clear|empty|delete) (?:my |the |our )?([\p{L} ]{3,25}?) list$/u))) return cmd('list_item', { do: 'clear', list: m[1] })
  if (/^(?:open|show)(?: me)? (?:my |the )?(?:last|latest|newest|most recent)(?: file i)? download(?:ed)?(?: file)?$/.test(low)) return cmd('file', { do: 'last' })
  if ((m = low.match(/^(?:open|show|go to)(?: me)? (?:my |the )?(downloads?|documents?|desktop|pictures|movies|music|home)(?: folder)$/)) || (m = low.match(/^(?:open|show|go to)(?: me)? (?:my |the )?(downloads)$/))) return cmd('file', { do: 'folder', name: m[1]!.replace(/^(download|document)$/, '$1s') })
  if ((m = s.match(/^(?:open|find|show)(?: me)? (?:my |the |a )?(?:file|document|pdf|folder)(?: called| named| about)? (.+)$/i)) || (m = s.match(/^(?:open|find|show)(?: me)? (?:my |the )?(.+?) (?:file|pdf|document|folder)$/i))) return cmd('file', { do: 'find', name: m[1] })
  if ((m = s.match(/^(?:run|start|use) (?:my |the )?(?:apple )?shortcut (?:called |named )?(.+)$/i)) || (m = s.match(/^(?:run|start|use) (?:my |the )?(.+?) shortcut$/i))) return cmd('shortcut', { name: m[1] })
  if ((m = low.match(/^(?:ভলিউম|সাউন্ড|আওয়াজ|আওয়াজ)\S*\s+(কমা|বাড়া|বাড়া|বন্ধ|চালু)/))) return cmd('volume', { change: m[1] === 'কমা' ? 'down' : m[1] === 'বন্ধ' ? 'mute' : m[1] === 'চালু' ? 'unmute' : 'up' })
  if (/^(?:এখন )?(?:কয়টা|কয়টা|কটা) বাজে(?: এখন)?$|^সময়? কত$/.test(low)) return cmd('answer', { what: 'time' })
  if (/^আজ(?:কে|কের)? (?:কত তারিখ|তারিখ কত|কী বার|কি বার)$/.test(low)) return cmd('answer', { what: 'date' })
  if ((m = low.match(/^(আজ|কাল|আগামীকাল)(?:কে|কের)? (?:আমার )?(?:কী|কি)(?: (?:কী|কি))? (?:কাজ|প্ল্যান|মিটিং)(?: আছে)?$/))) return cmd('answer', { what: 'day', day: m[1] === 'আজ' ? 'today' : 'tomorrow' })
  if ((m = s.match(/^(?:quit|close|exit|shut) (?:the |my )?(.+?) (?:app|application|program)$/i) ?? s.match(/^exit (?:the |my )?(.+)$/i)) ?? (m = s.match(/^(.+?)\s+(?:বন্ধ|ক্লোজ|close)(?:\s+(?:করো|কর|করে দাও|দাও))?$/))) { const n = BANGLA_NAMES.find(([r]) => r.test(m![1]!))?.[1] ?? (/^[\x20-\x7e]+$/.test(m[1]!) ? m[1] : null); if (n) return cmd('quit_app', { app: n }) }
  if (/^(?:open|check|show|read|see)(?: me)? (?:my |the )?(?:e-?mails?|inbox|gmail|mail) (?:in|on|with) (?:the |my )?(?:browser|web|chrome|safari)$/.test(low)) return cmd('open', { what: 'Gmail' })
  // Bangla: "ক্রোম খোলো"
  if ((m = s.match(/^(.+?)\s+(?:খোল|খুল|ওপেন|চালু|open)\S*(?:\s+(?:দাও|দেও|কর|করো|করে দাও|দিও))*$/))) { const n = BANGLA_NAMES.find(([r]) => r.test(m![1]!))?.[1] ?? (/^[\x20-\x7e]+$/.test(m[1]!) ? m[1] : null); if (n) return cmd('open', { what: n }) }
  return null
}
/** The name of a timer: "for tea", "called tea", "the tea timer". */
function label(s: string): string {
  const t = digits(s).replace(/\b(?:alarm|countdown)\b/gi, 'timer'), m = t.match(/\btimer (?:called|named|labelled|for) (?:the |my |a )?(?!\d)([\p{L} ]{2,30})$/iu) ?? t.match(/\b(?:for|called) (?:the |my |a )?(?!\d)([\p{L} ]{2,30}?)(?: timer)?$/iu) ?? t.match(/\b(?:the|my|a|an) (?!new |next |other |second )([\p{L}]{2,20}(?: [\p{L}]{2,20})?) timer\b/iu)
  const n = (m?.[1] ?? '').replace(/\b(?:timer|please|set|start|minute|hour|second|left|remaining|long|much|another|new|is|on|one|all)s?\b/gi, '').replace(/\s+/g, ' ').trim()
  return n.length > 1 ? n : ''
}

/** Turns spoken signs into real ones, as in dictation: "hello comma new line". */
export function punctuate(text: string): string {
  let s = ` ${text} `.replace(/[,.]?\s+new paragraph[,.]?\s+/gi, '\n\n').replace(/[,.]?\s+(?:new line|next line)[,.]?\s+/gi, '\n')
  for (const [w, sign] of [['comma', ','], ['full stop', '.'], ['question mark', '?'], ['exclamation (?:mark|point)', '!'], ['semicolon', ';'], ['colon', ':']] as const) s = s.replace(new RegExp(`[,.]?\\s+${w}\\b[,.]?`, 'gi'), sign)
  // "Period" is also an ordinary word, so it only counts at the end or before a new sentence.
  s = s.replace(/[,.]?\s+period(?=\s*$|\s+[A-Z]|\n)/g, '.').replace(/\s+(?:open|start) quotes?\s+/gi, ' "').replace(/\s+(?:close|end) quotes?\b/gi, '"').replace(/(^|[.!?]\s+|\n\s*|^\s+)([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/\bi\b(?=['’ ])/g, 'I').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim()
  return s.split(/\s+/).length > 3 && /[\p{L}\p{N}]$/u.test(s) && !s.includes('\n') ? `${s}${/[\u0980-\u09ff]$/.test(s) ? '।' : '.'}` : s
}
/** Words that have to be in a request before the AI may use one of these. The AI tends to take the nearest ability when the right one is missing. */
const FITS: Record<string, RegExp> = {
  money_add: /\d/, money_report: /money|spen[dt]|earn|expens|income|cost|paid|profit|balance|financ|budget|report|টাকা|খরচ|আয়|আয়/i,
  volume: /volume|sound|loud|quiet|mute|noise|silen|hear|turn (?:it|that|this) (?:up|down)|ভলিউম|সাউন্ড|আওয়াজ|শব্দ/i, screen_off: /(?:screen|display|monitor|স্ক্রিন)(?! ?(?:shot|capture|record|shar|bright))/i,
  quit_app: /quit|close|exit|kill|shut|\bend\b|\bstop\b|বন্ধ/i, timer: /timer|alarm|wake|countdown|stop ?watch|minute|hour|second|টাইমার|অ্যালার্ম|এলার্ম|জাগ|মিনিট|ঘণ্টা/i, music: /music|song|play|pause|track|spotify|skip|resume|listen|গান|মিউজিক/i,
  delete_task: /delet|remov|cancel|drop|clear|get rid|no longer|don'?t need|মুছ|বাদ|ডিলিট/i, write_whatsapp: /whats ?app|messag|\btext\b|send|write|tell|\bask\b|inform|let .+ know|হোয়াটস|হোয়াটস|মেসেজ|বল|জানা/i, weather: /weather|rain|forecast|temperature|umbrella|hot|cold|snow|wind|sun|আবহাওয়া|আবহাওয়া|বৃষ্টি/i, currency: /rate|dollar|taka|ringgit|euro|pound|currency|convert|worth|usd|bdt|myr|টাকা|ডলার/i,
  open: /open|launch|start|show|\bgo\b|see|take me|bring|visit|use|play|read|check|watch|look|run|put|switch|খোল|খুল|দেখ|ওপেন|চাল/i, type_text: /type|dictat|write|লিখ|টাইপ/i, list_item: /list|shopping|buy|লিস্ট|তালিকা/i, file: /file|folder|document|pdf|download|find|open|ফাইল/i, files: /file|folder|document|pdf|photo|picture|image|video|sheet|letter|download|desktop|screenshot|trash|\bbin\b|clean|tidy|space|duplicate|\bcv\b|ফাইল|ফোল্ডার/i, attach: /attach|link|\badd\b|\bput\b|\bpin\b|যোগ|সংযুক্ত/i, control: /click|press|\btap\b|type|scroll|select|\bhit\b|\bkey\b|ক্লিক|টাইপ|স্ক্রল/i, run_routine: /./
}
/** Facts that change or that a small model tends to make up. They need a search and not a guess. */
export const CHANGES = /\b(?:cheap(?:est|er)?|prices?|costs?|fees?|tuition|latest|newest|news|flights?|tickets?|rank(?:ing|ed)s?|deadlines?|requirements?|stock market|score|who won|election|salary|rent for|near me|opening hours|open now|best (?:laptop|phone|camera|hotel|restaurant|universit\w+|school|college)|universities in|as of (?:now|today)|this year|202\d)\b/i
const PLAYS: Record<string, RegExp> = { pause: /pause|stop|off|quiet|halt|থামা|বন্ধ/i, next: /next|skip|another|change|different|পরের/i, previous: /previous|last|back|again|before|আগের/i }
const DOES: Record<string, RegExp> = { screenshot: /screen ?shot|captur|picture of|(?:grab|save|keep|snap)\b.*\bscreen|স্ক্রিনশট/i, lock: /lock|লক/i, sleep: /sleep|ঘুম/i, dark: /dark|night mode|light (?:mode|theme)|ডার্ক/i, light: /dark|light (?:mode|theme)|bright|white/i, brighter: /bright|dark|dim/i, dimmer: /bright|dark|dim/i, battery: /batter|charg|power|ব্যাটারি|চার্জ/i, storage: /storage|space|disk|memory/i, quiet_on: /disturb|focus|quiet|notification|dnd/i, quiet_off: /disturb|focus|quiet|notification|dnd/i, wifi_on: /wi-?fi|internet|network/i, wifi_off: /wi-?fi|internet|network/i, restart: /restart|reboot/i, shutdown: /shut|turn off|power off|switch off/i }
export function fits(tool: string, args: Record<string, unknown>, text: string, heard = text): boolean {
  const said = text.trim().split(/\s+/).length <= 5 ? heard : text
  // A timer is never a volume, a task or a meeting.
  if (tool !== 'timer' && /\b(?:timer|stop ?watch)\b|টাইমার/i.test(text) && ['volume', 'add_task', 'add_event', 'change_setting', 'screen_off', 'run_routine', 'open', 'music', 'computer'].includes(tool)) return false
  // Money that is already spent or earned is not something to do.
  if (tool === 'add_task' && /^pay\b/i.test(String(args.title ?? '')) && /\b(?:cost me|spent|paid|earned|received|transferred)\b/i.test(text) && !/\b(?:remind|tasks?|need to|have to|must|should|tomorrow|next|later)\b/i.test(text)) return false
  if (tool === 'computer') return DOES[String(args.do)]?.test(said) ?? false
  // "Fire up the calculator" names what to open, however it is said.
  if (tool === 'open' && String(args.what ?? '').length > 3 && said.toLowerCase().includes(String(args.what).toLowerCase().slice(0, 5))) return true
  if (tool === 'music' && PLAYS[String(args.do)]?.test(said) === false) return false
  return FITS[tool]?.test(said) ?? true
}
