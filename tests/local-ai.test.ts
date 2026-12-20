import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Ai } from '../src/main/services/ai'
import { LocalModels, type Host } from '../src/main/services/local-ai'
// @ts-expect-error plain JavaScript helper
import { startOllama } from './ollama-server.mjs'

const GB = 1e9
let server: any, setting: string, host: Host & { path: string | null; room: number; started: string[] }
const make = (memory = 8.59 * GB) => new LocalModels(new Ai(() => setting, server.url), host, (m) => { setting = m }, () => {}, server.url, memory)
beforeEach(async () => { server = await startOllama(); setting = 'auto'; host = { path: null, room: 100 * GB, started: [], find() { return this.path }, start(p) { this.started.push(p) }, free() { return this.room } } })
afterEach(() => server.stop())

it.each([[4.3, 'qwen3.5:0.8b'], [8.59, 'qwen3.5:2b'], [17.2, 'qwen3.5:4b'], [34.4, 'qwen3.5:9b']])('recommends a model for %s GB of memory', async (gb, name) => {
  expect((await make(gb * GB).state()).models.filter((m) => m.recommended).map((m) => m.name)).toEqual([name])
})
it('tells apart missing, stopped and running', async () => {
  const m = make()
  expect(await m.state()).toMatchObject({ installed: false, running: false })
  expect(() => m.start()).toThrow('Install it first')
  host.path = '/Applications/Ollama.app'; m.start()
  expect([host.started, await m.state()]).toMatchObject([['/Applications/Ollama.app'], { installed: true, running: false }])
  server.up = true
  expect(await m.state()).toMatchObject({ installed: true, running: true, model: null })
})
it('downloads a model, shows how far it is, and uses it', async () => {
  server.up = true
  const m = make(), job = m.download('qwen3.5:9b')
  await vi.waitFor(async () => expect((await m.state()).download).toEqual({ name: 'qwen3.5:9b', percent: 40, note: 'Downloading' }))
  await expect(m.download('qwen3.5:2b')).rejects.toThrow('already running')
  server.go(); await job
  const s = await m.state()
  expect([s.download, s.error, s.models.find((x) => x.name === 'qwen3.5:9b')!.ready, s.model]).toEqual([null, '', true, 'qwen3.5:9b'])
})
it('stops when asked, without an error', async () => {
  server.up = true
  const m = make(), job = m.download('qwen3.5:2b')
  await vi.waitFor(async () => expect((await m.state()).download?.percent).toBe(40))
  m.cancel(); await job
  expect(await m.state()).toMatchObject({ download: null, error: '', model: null })
})
it('explains what went wrong', async () => {
  const m = make(); await m.download('qwen3.5:2b')
  expect((await m.state()).error).toMatch(/503/)
  server.up = true; server.fail = 'pull model manifest: dial tcp: lookup registry.ollama.ai: no such host'; await m.download('qwen3.5:2b')
  expect((await m.state()).error).toMatch(/could not reach the internet/)
  server.fail = null; const job = m.download('qwen3.5:2b'); await vi.waitFor(async () => expect((await m.state()).download?.percent).toBe(40)); await server.stop(); await job
  expect((await m.state()).error).toMatch(/It continues where it stopped/)
  host.room = 3 * GB; await expect(m.download('qwen3.5:2b')).rejects.toThrow('not enough free space')
  await expect(m.download('evil:latest')).rejects.toThrow('from the list')
})
