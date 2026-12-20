// Makes the installers for the system this runs on and puts them in dist.
// The work happens in a temporary folder: macOS marks files in synced folders such as Documents, and then refuses to sign the app.
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const cli = createRequire(import.meta.url).resolve('electron-builder/cli.js'), work = mkdtempSync(join(tmpdir(), 'asistoo-dist-'))
const r = spawnSync(process.execPath, [cli, '--config', 'electron-builder.config.cjs', `-c.directories.output=${work}`, ...process.argv.slice(2)], { stdio: 'inherit' })
if (r.status === 0) {
  mkdirSync('dist', { recursive: true })
  for (const f of readdirSync(work)) if (/\.(dmg|zip|exe|AppImage|deb)$/.test(f)) { copyFileSync(join(work, f), join('dist', f)); console.log(`dist/${f}`) }
}
rmSync(work, { recursive: true, force: true })
process.exit(r.status ?? 1)
