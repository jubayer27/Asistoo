import { contextBridge, ipcRenderer } from 'electron'
import { API_METHODS } from '@shared/types'

const on = (channel: string) => (fn: (...args: any[]) => void) => {
  const run = (_e: unknown, ...args: unknown[]) => fn(...args)
  ipcRenderer.on(channel, run)
  return () => { ipcRenderer.off(channel, run) }
}
const calls = Object.fromEntries(API_METHODS.map((name) => [name, async (...args: unknown[]) => {
  const r = await ipcRenderer.invoke(`api:${name}`, ...args)
  if (r.error) throw new Error(r.error)
  return r.value
}]))
contextBridge.exposeInMainWorld('asistoo', { ...calls, onChanged: on('changed'), onOpenTask: on('open-task'), onOpenEvent: on('open-event'), onOpenEmail: on('open-email'), onOpenContent: on('open-content'), onGo: on('go'), onTalk: on('talk'), onAnswer: on('answer'), onCommand: on('command'), onError: on('error') })
