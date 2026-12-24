export interface LocalModel { name: string; about: string; mb: number; ready: boolean; recommended: boolean }
export interface LocalAi {
  running: boolean; installed: boolean; models: LocalModel[]
  /** The model in use now, if any. */
  model: string | null; off: boolean
  download: { name: string; percent: number; note: string } | null; error: string
}
export const STEP_NAMES = ['start', 'ai', 'cloud', 'email', 'calendar', 'voice', 'reminders', 'ready'] as const
export type SetupStep = (typeof STEP_NAMES)[number]
/** Parts of the app that can be left out of the menu. */
export const PAGES = ['assistant', 'tasks', 'notes', 'people', 'mail', 'calendar', 'content', 'news', 'learning', 'projects', 'money', 'automations'] as const
export type Page = (typeof PAGES)[number]
/** atLogin is null where the app cannot set it. */
export interface SetupState { done: boolean; step: SetupStep; atLogin: boolean | null; hidden: Page[] }
