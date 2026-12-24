import { z } from 'zod'
import { sayNumber, type Town } from '@shared/everyday'
import { dayLabel, toDay } from '@shared/dates'

/** Free public services, used only after the user has agreed once. They see the place or currency and the internet address, and nothing else. */
export const SERVICES = { weather: 'https://api.met.no', money: 'https://open.er-api.com' }
const point = z.looseObject({ time: z.string(), data: z.looseObject({ instant: z.looseObject({ details: z.looseObject({ air_temperature: z.number() }) }), next_1_hours: z.looseObject({ summary: z.looseObject({ symbol_code: z.string() }), details: z.looseObject({ precipitation_amount: z.number().optional() }).optional() }).optional(), next_6_hours: z.looseObject({ summary: z.looseObject({ symbol_code: z.string() }), details: z.looseObject({ precipitation_amount: z.number().optional() }).optional() }).optional() }) })
const forecast = z.looseObject({ properties: z.looseObject({ timeseries: z.array(point).min(1) }) }), rates = z.looseObject({ result: z.literal('success'), rates: z.record(z.string(), z.number().positive()) })
const SKY: [RegExp, string][] = [[/thunder/, 'thunderstorms'], [/snow|sleet/, 'snow'], [/heavyrain/, 'heavy rain'], [/rain/, 'rain'], [/fog/, 'fog'], [/^clearsky/, 'a clear sky'], [/^fair/, 'mostly clear'], [/partlycloudy/, 'some clouds'], [/cloudy/, 'clouds']]
const sky = (code: string) => SKY.find(([r]) => r.test(code))?.[1] ?? 'changing weather'

export class Online {
  private kept = new Map<string, { at: number; value: unknown }>()
  constructor(private agent: string, private at = SERVICES, private now: () => Date = () => new Date()) {}
  private async get<T>(url: string, shape: z.ZodType<T>, minutes: number): Promise<T> {
    const old = this.kept.get(url)
    if (old && Date.now() - old.at < minutes * 60_000) return old.value as T
    let r: Response
    try { r = await fetch(url, { headers: { 'User-Agent': this.agent }, signal: AbortSignal.timeout(12_000) }) } catch { throw new Error('I could not reach the internet') }
    if (!r.ok) throw new Error('The service did not answer. Try again later.')
    const p = shape.safeParse(await r.json().catch(() => null))
    if (!p.success) throw new Error('The service gave an answer I do not understand')
    this.kept.set(url, { at: Date.now(), value: p.data })
    return p.data
  }
  async weather(t: Town, day: string): Promise<string> {
    // Two decimals are exact enough for the weather, and say less about where somebody is.
    const { properties } = await this.get(`${this.at.weather}/weatherapi/locationforecast/2.0/compact?lat=${t.lat.toFixed(2)}&lon=${t.lon.toFixed(2)}`, forecast, 30)
    const local = (iso: string) => { const p = new Intl.DateTimeFormat('en-CA', { timeZone: t.zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)), g = (k: string) => p.find((x) => x.type === k)!.value; return { day: `${g('year')}-${g('month')}-${g('day')}`, hour: Number(g('hour')) } }
    const all = properties.timeseries.map((p) => ({ ...local(p.time), temp: p.data.instant.details.air_temperature, next: p.data.next_1_hours ?? p.data.next_6_hours, hours: p.data.next_1_hours ? 1 : 6 })), today = local(this.now().toISOString()).day
    const days = [...new Set(all.map((p) => p.day))], one = (d: string, short = false) => {
      const l = all.filter((p) => p.day === d), awake = l.filter((p) => p.hour >= 7 && p.hour <= 22), use = awake.length ? awake : l, temps = l.map((p) => Math.round(p.temp)), seen = use.filter((p) => p.next), wet = seen.filter((p) => (p.next!.details?.precipitation_amount ?? 0) >= 0.2 || /rain|thunder|snow|sleet/.test(p.next!.summary.symbol_code)), count = new Map<string, number>()
      for (const p of seen) { const k = sky(p.next!.summary.symbol_code); count.set(k, (count.get(k) ?? 0) + 1) }
      const most = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'changing weather', high = Math.max(...temps), low = Math.min(...temps), hour = (h: number) => (h === 12 ? 'noon' : h < 12 ? `${h} in the morning` : `${h - 12} ${h < 18 ? 'in the afternoon' : 'in the evening'}`)
      if (short) return `${dayLabel(d, today)}: ${wet.length ? 'rain' : most}, ${low === high ? high : `${low} to ${high}`} degrees`
      return { most, high, low, wet, text: `${low === high ? `${high} degrees` : `${low} to ${high} degrees`}${wet.length ? `. Rain is likely from about ${hour(wet[0]!.hour)}${wet.length < seen.length ? '' : ', for most of the day'}, so take an umbrella` : `, and no rain is expected`}` }
    }
    const source = '\nSource: MET Norway'
    if (day === 'week') return `${t.name}: ${days.filter((d) => d >= today).slice(0, 5).map((d) => one(d, true) as string).join('. ')}.${source}`
    if (!days.includes(day)) throw new Error('The forecast does not reach that far')
    const x = one(day) as Exclude<ReturnType<typeof one>, string>
    return day === today ? `It is ${Math.round(all[0]!.temp)} degrees in ${t.name} now, with ${all[0]!.next ? sky(all[0]!.next.summary.symbol_code) : x.most}. For the rest of the day, ${x.text}.${source}` : `In ${t.name} on ${dayLabel(day, today).replace(/^Tomorrow$/, 'tomorrow').replace(/^/, '')}, expect ${x.most} and ${x.text}.${source}`.replace('on tomorrow', 'tomorrow')
  }
  /** For a greeting or a briefing. */
  async short(t: Town): Promise<string> { const s = (await this.weather(t, toDay(this.now()))).split('\n')[0]!, rain = s.match(/Rain is likely from about [^,.]+/)?.[0]; return `${s.split(/(?<=[a-z])\. /)[0]!.replace(/\.$/, '')}.${rain ? ` ${rain}, so take an umbrella.` : ''}` }
  async money(amount: number, from: string, to: string): Promise<string> {
    const { rates: r } = await this.get(`${this.at.money}/v6/latest/USD`, rates, 12 * 60), a = from === 'USD' ? 1 : r[from], b = to === 'USD' ? 1 : r[to]
    if (!a || !b) throw new Error('That currency is not in the list')
    return `${sayNumber(amount)} ${from} is about ${sayNumber((amount / a) * b)} ${to} today.\nSource: Rates By Exchange Rate API, exchangerate-api.com`
  }
  static day(d: Date) { return toDay(d) }
}
