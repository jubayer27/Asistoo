// Runs the tests inside Electron's own Node, so they use the same runtime as the app.
import { spawnSync } from 'node:child_process'
import electron from 'electron'
const r = spawnSync(electron, ['node_modules/vitest/vitest.mjs', 'run', ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
process.exit(r.status ?? 1)
