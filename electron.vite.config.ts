import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

const alias = { '@shared': resolve(import.meta.dirname, 'src/shared') }

// Hot reload needs inline scripts and a socket. The built app gets neither.
const strictCsp = {
  name: 'strict-csp', apply: 'build' as const,
  transformIndexHtml: (html: string) => html.replace("script-src 'self' 'unsafe-inline'", "script-src 'self'").replace(' ws://localhost:*', '')
}

export default defineConfig({
  main: { resolve: { alias }, build: { rollupOptions: { input: { index: resolve(import.meta.dirname, 'src/main/index.ts'), 'voice-worker': resolve(import.meta.dirname, 'src/main/voice-worker.ts'), 'speak-worker': resolve(import.meta.dirname, 'src/main/speak-worker.ts'), 'listen-worker': resolve(import.meta.dirname, 'src/main/listen-worker.ts') } } } },
  // A sandboxed preload script has to be CommonJS.
  preload: { resolve: { alias }, build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].js' } } } },
  renderer: { resolve: { alias }, plugins: [react(), strictCsp] }
})
