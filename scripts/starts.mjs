// Starts an installed app with an empty data folder, and passes when it makes its data and is still running after 20 seconds: node scripts/starts.mjs <app> [flags]
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [app, ...flags] = process.argv.slice(2), dir = mkdtempSync(join(tmpdir(), 'asistoo-starts-')), errors = join(dir, 'errors.txt')
if (!app || !existsSync(app)) { console.error(`The app is not there: ${app}`); process.exit(1) }
let said = '', ended = null
const p = spawn(app, [...flags, '--mute-audio'], { env: { ...process.env, ASISTOO_UNSEEN: '1', ASISTOO_DATA_DIR: join(dir, 'home'), ASISTOO_ERRORS: errors } })
for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { said = (said + d).slice(-4000) })
p.on('error', (e) => { ended = String(e) }); p.on('exit', (code, signal) => { ended = `ended with ${code ?? signal}` })
for (let i = 0; i < 20 && ended === null; i++) await new Promise((ok) => setTimeout(ok, 1000))
const problem = ended ?? (existsSync(errors) ? readFileSync(errors, 'utf8') : existsSync(join(dir, 'home/data/asistoo.db')) ? '' : 'It made no data')
console.log(problem ? `The app did not start well: ${problem}\n${said}` : 'The installed app starts')
p.kill(); setTimeout(() => process.exit(problem ? 1 : 0), 1000)
