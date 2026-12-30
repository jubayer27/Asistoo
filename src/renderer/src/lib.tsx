import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { Pipeline } from '@shared/crm'
import type { EventStart } from './components/EventForm'
import type { ScheduleStart } from './components/Schedule'
import type { Area, Bridge, SearchHit } from '@shared/types'

declare global { interface Window { asistoo: Bridge } }
export const api = window.asistoo

export type View = 'today' | 'schedule' | 'tasks' | 'notes' | 'people' | 'mail' | 'calendar' | 'event' | 'news' | 'learning' | 'money' | 'projects' | 'papers' | 'topic' | 'content' | 'piece' | 'morning' | 'evening' | 'assistant' | 'learned' | 'automations' | 'settings' | 'board' | 'card' | 'setup' | 'space' | 'new-space' | 'new-pipeline' | 'setup-guide'
export interface Toast { text: string; undo?: () => void; bad?: boolean }
interface Ui {
  areas: Area[]
  pipelines: Pipeline[]
  go(view: View): void
  openCard(id: string): void
  openEmail(id: string | null): void
  writeEmail(to: string, name: string, text?: string): void
  openEvent(id: string): void
  editEvent(from: EventStart): void
  schedule(from: ScheduleStart): void
  openTopic(id: string): void
  openContent(id: string): void
  practise(): void
  openSaved(): void
  hasMail: boolean
  openPerson(id: string): void
  /** An own page, by its id or by something on it. */
  openSpace(id: string): void
  openBoard(id: string, noNext?: boolean): void
  openSetup(id: string): void
  openPapers(pipeline: string): void
  openTask(id: string): void
  openNote(id: string): void
  openPalette(): void
  toast(t: Toast): void
  /** Runs an action and shows its error, if any, to the user. */
  run<T>(action: () => Promise<T>): Promise<T | undefined>
}
export const UiContext = createContext<Ui>(null!)
export const useUi = () => useContext(UiContext)

/** Opens any record that search or the assistant can find. */
export const openRecord = (ui: Ui, kind: SearchHit['kind'], id: string) => ({ task: ui.openTask, note: ui.openNote, card: ui.openCard, person: ui.openPerson, email: ui.openEmail, event: ui.openEvent, topic: ui.openTopic, news: ui.openSaved, content: ui.openContent, space: ui.openSpace })[kind](id)
export const mac = navigator.platform.startsWith('Mac')

/** Loads data, then reloads it whenever anything in the database changes. */
export function useLive<T>(load: () => Promise<T>, deps: unknown[]): T | undefined {
  const [value, setValue] = useState<T>()
  const turn = useRef(0)
  const refresh = useCallback(() => {
    const mine = ++turn.current
    load().then((v) => { if (mine === turn.current) setValue(v) }, (e) => console.error(e))
  }, deps)
  useEffect(() => {
    refresh()
    const off = api.onChanged(refresh)
    return () => { turn.current++; off() }
  }, [refresh])
  return value
}
