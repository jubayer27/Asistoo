// Makes the installers for the system this runs on and puts them in dist.
// The work happens in a temporary folder: macOS marks files in synced folders such as Documents, and then refuses to sign the app.
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const cli = createRequire(import.meta.url).resolve('electron-builder/cli.js'), work = mkdtempSync(join(tmpdir(), 'asistoo-dist-'))
const r = spawnSync(process.execPath, [cli, '--config', 'electron-builder.config.cjs', '--publish', 'never', `-c.directories.output=${work}`, ...process.argv.slice(2)], { stdio: 'inherit' })
if (r.status === 0) {
  mkdirSync('dist', { recursive: true })
  for (const f of readdirSync(work)) if (/\.(dmg|zip|exe|AppImage|deb)$/.test(f)) { 
    // The strongest compression that macOS has makes the download a quarter smaller. Every Mac that can run the app can open it.
    const small = join(work, `small-${f}`), packed = f.endsWith('.dmg') && !process.env.CSC_NAME && !process.env.CSC_LINK && spawnSync('hdiutil', ['convert', join(work, f), '-format', 'ULMO', '-quiet', '-o', small]).status === 0
    copyFileSync(packed ? small : join(work, f), join('dist', f)); console.log(`dist/${f}  ${Math.round(statSync(join('dist', f)).size / 1e6)} MB`)
  }
}
rmSync(work, { recursive: true, force: true })
process.exit(r.status ?? 1)
