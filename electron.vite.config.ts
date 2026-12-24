import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

const alias = { '@shared': resolve(import.meta.dirname, 'src/shared') }

// Libraries that are not native become part of the app's own files, without their sources, tests and types. Their licences go along.
const licences = {
  name: 'licences', apply: 'build' as const,
  generateBundle(this: { emitFile(f: { type: 'asset'; fileName: string; source: string }): void }, _: unknown, bundle: Record<string, { type: string; moduleIds?: string[] }>) {
    const dirs = new Set(Object.values(bundle).flatMap((c) => c.moduleIds ?? []).flatMap((id) => id.replace(/^\0/, '').match(/^.*node_modules\/(?:@[^/]+\/)?[^/?]+/)?.[0] ?? []))
    const texts = [...dirs].filter((d) => existsSync(join(d, 'package.json'))).sort().map((d) => {
      const p = JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')), f = readdirSync(d).find((x) => /^(licen[cs]e|copying)/i.test(x))
      return `${p.name} ${p.version} (${typeof p.license === 'string' ? p.license : 'see below'})\n\n${f ? readFileSync(join(d, f), 'utf8').trim() : ''}`
    })
    this.emitFile({ type: 'asset', fileName: 'licences.txt', source: texts.join(`\n\n${'-'.repeat(60)}\n\n`) })
  }
}

// Hot reload needs inline scripts and a socket. The built app gets neither.
const strictCsp = {
  name: 'strict-csp', apply: 'build' as const,
  transformIndexHtml: (html: string) => html.replace("script-src 'self' 'unsafe-inline'", "script-src 'self'").replace(' ws://localhost:*', '')
}

export default defineConfig({
  main: { resolve: { alias }, plugins: [licences], build: { rollupOptions: { input: { index: resolve(import.meta.dirname, 'src/main/index.ts'), 'voice-worker': resolve(import.meta.dirname, 'src/main/voice-worker.ts'), 'speak-worker': resolve(import.meta.dirname, 'src/main/speak-worker.ts'), 'listen-worker': resolve(import.meta.dirname, 'src/main/listen-worker.ts') } } } },
  // A sandboxed preload script has to be CommonJS.
  preload: { resolve: { alias }, build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].js' } } } },
  renderer: { resolve: { alias }, plugins: [react(), strictCsp, licences] }
})
