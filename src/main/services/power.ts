import { availableParallelism, totalmem } from 'node:os'
import { LIMITS, powerOf, type Limits, type Power } from '@shared/power'

let choice = () => 'auto', battery = () => false
/** Says where the setting is kept and how to see whether the computer runs on battery. */
export const usePower = (setting: () => string, onBattery: () => boolean) => {
  // While data is restored or deleted, the database is closed for a moment.
  choice = () => { try { return setting() } catch { return 'auto' } }
  battery = onBattery
}
export const power = (): Power => powerOf(choice(), { memory: totalmem(), cores: availableParallelism(), battery: battery() })
export const limits = (): Limits => LIMITS[power()]

const sleep = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms))
/** Lets everything else in the app go first: after a few milliseconds of work it rests for longer than it worked. */
export function pacer(slice = 10) {
  let at = performance.now(), worked = 0
  return {
    begin() { at = performance.now() },
    async end() { worked += performance.now() - at; if (worked >= slice) { const ms = Math.min(400, worked * limits().rest); worked = 0; await sleep(ms) } }
  }
}
export { sleep }
