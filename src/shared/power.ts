/** How much of the computer the app may use. Automatic looks at the memory, the processor and the battery. */
export type Power = 'light' | 'balanced' | 'full'
export const POWERS: [id: 'auto' | Power, name: string, about: string][] = [
  ['auto', 'Automatic', 'Fits itself to this computer, and uses less on battery'],
  ['light', 'Light', 'Smallest use of memory and processor. The first answer after a pause takes longer'],
  ['balanced', 'Balanced', 'Quick answers, with background work in small steps'],
  ['full', 'Full speed', 'Uses more memory and processor to be as quick as possible']
]
const GB = 1024 ** 3
export function powerOf(setting: string, c: { memory: number; cores: number; battery: boolean }): Power {
  if (setting === 'light' || setting === 'balanced' || setting === 'full') return setting
  if (c.memory < 12 * GB || c.cores <= 4) return 'light'
  return !c.battery && c.memory >= 30 * GB && c.cores >= 10 ? 'full' : 'balanced'
}
export interface Limits {
  /** Memory for the database, in MB. */ cache: number
  /** The voice and the AI stay in memory between requests. */ stayReady: boolean
  /** How long the AI model stays loaded after its last use. */ keepAi: string
  /** Rest after a piece of background work, as a multiple of the time that it took. */ rest: number
  /** Emails that the AI sorts in one go, and the pause between two of them in ms. */ sort: number; sortPause: number
}
export const LIMITS: Record<Power, Limits> = {
  light: { cache: 12, stayReady: false, keepAi: '2m', rest: 4, sort: 10, sortPause: 6000 },
  balanced: { cache: 32, stayReady: true, keepAi: '20m', rest: 2, sort: 20, sortPause: 1500 },
  full: { cache: 64, stayReady: true, keepAi: '60m', rest: 1, sort: 40, sortPause: 200 }
}
/** The speech model that suits a computer until the user chooses another. */
export const speechFor = (memory: number) => (memory < 7 * GB ? 'base' : memory < 12 * GB ? 'small' : 'large') as 'base' | 'small' | 'large'
/** Speech uses most of the fast cores, but never all of them. */
export const threads = (cores: number) => Math.max(2, Math.min(6, Math.floor(cores * 0.6)))
