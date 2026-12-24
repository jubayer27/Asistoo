import { contextBridge, ipcRenderer, webUtils } from 'electron'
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
contextBridge.exposeInMainWorld('asistoo', { ...calls, dropped: async (file: File) => { const path = webUtils.getPathForFile(file); if (!path) throw new Error('Drop a file from your computer'); const r = await ipcRenderer.invoke('dropped', path); if (r.error) throw new Error(r.error); return r.value }, onChanged: on('changed'), onOpenTask: on('open-task'), onOpenEvent: on('open-event'), onOpenEmail: on('open-email'), onOpenContent: on('open-content'), onGo: on('go'), onTalk: on('talk'), onRing: on('ring'), onSay: on('say'), onRecord: on('record'), onAnswer: on('answer'), onCommand: on('command'), onError: on('error') })
