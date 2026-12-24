// Builds the small native helper that clicks and types on a Mac. Other systems do not need it.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
if (process.platform !== 'darwin') process.exit(0)
const from = 'native/hands.swift', to = 'native/build/hands'
if (existsSync(to) && statSync(to).mtimeMs > statSync(from).mtimeMs) process.exit(0)
mkdirSync('native/build', { recursive: true })
// The newest SDK can be ahead of the compiler. Then the one before it is used.
const dir = '/Library/Developer/CommandLineTools/SDKs', sdks = [null, ...(existsSync(dir) ? readdirSync(dir).filter((x) => /^MacOSX\d+\.\d+\.sdk$/.test(x)).sort((a, b) => parseFloat(b.slice(6)) - parseFloat(a.slice(6))).map((x) => `${dir}/${x}`) : [])]
const works = (sdk) => spawnSync('swiftc', ['-typecheck', ...(sdk ? ['-sdk', sdk] : []), '-'], { input: 'import AppKit\n' }).status === 0
const sdk = sdks.find(works)
if (sdk === undefined) { console.error('No macOS SDK fits the Swift compiler. Update the Command Line Tools.'); process.exit(1) }
const run = (cmd, ...a) => { const r = spawnSync(cmd, a, { stdio: 'inherit' }); if (r.status) process.exit(r.status) }
const parts = ['arm64', 'x86_64'].map((arch) => { const out = `${to}-${arch}`; run('swiftc', '-O', '-target', `${arch}-apple-macos12`, ...(sdk ? ['-sdk', sdk] : []), '-o', out, from); return out })
run('lipo', '-create', ...parts, '-output', to)
run('strip', '-x', to)
run('codesign', '-s', '-', '-f', to)
for (const p of parts) rmSync(p)
