import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { thisComputer } from '../src/main/services/computer'

const mac = process.platform === 'darwin'
const pdf = (text: string) => `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 300]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length ${text.length + 40}>>stream\nBT /F1 18 Tf 20 200 Td (${text}) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF`
describe.runIf(mac)('reading files on this computer', () => {
  const c = thisComputer({} as never, {} as never)
  it('reads a PDF, a web page and text, and refuses others', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'asistoo-'))
    try {
      const put = (n: string, s: string) => { const f = join(dir, n); writeFileSync(f, s); return f }
      expect(await c.read(put("it's an offer.pdf", pdf('Please accept this offer by 15 January 2027 in writing.')))).toContain('by 15 January 2027')
      expect(await c.read(put('a.html', '<p>Pay by 3 March</p>'))).toContain('Pay by 3 March'); expect(await c.read(put('a.txt', 'Hello'))).toBe('Hello')
      await expect(c.read(put('a.app', 'x'))).rejects.toThrow('I can read'); await expect(c.read(put('b.pdf', 'broken'))).rejects.toThrow('could not be read')
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it.runIf(process.env.PICTURE)('reads a photo', async () => expect(await c.read(process.env.PICTURE!)).toContain('15 January 2027'))
})
