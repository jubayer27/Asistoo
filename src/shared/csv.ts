/** Reads comma, semicolon or tab separated text, including quoted cells with line breaks. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '')
  const first = text.slice(0, text.search(/[\r\n]|$/)).replace(/"[^"]*"/g, '')
  const sep = [',', ';', '\t'].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0]
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  const endRow = () => { row.push(cell.trim()); cell = ''; if (row.some(Boolean)) rows.push(row); row = [] }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') { cell += '"'; i++ }
      else quoted = false
    } else if (c === '"' && !cell.trim()) { cell = ''; quoted = true }
    else if (c === sep) { row.push(cell.trim()); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; endRow() }
    else cell += c
  }
  endRow()
  return rows
}

/** Text that a spreadsheet would run as a formula gets a leading quote mark. Numbers and phone numbers are left alone. */
const safe = (v: string) => (/^[=+\-@\t]/.test(v) && !/^[+-]?[\d\s().-]+$/.test(v) ? `'${v}` : v)
export const toCsv = (rows: string[][]) =>
  '﻿' + rows.map((r) => r.map((c) => { const v = safe(c); return /[",;\n\r\t]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v }).join(',')).join('\r\n') + '\r\n'
