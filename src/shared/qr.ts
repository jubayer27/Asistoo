/** A QR code for a short address: letters as bytes, versions 1 to 5, error correction L. */
const SIZE = [0, 19, 34, 55, 80, 108], CHECK = [0, 7, 10, 15, 20, 26], MARK = [0, 0, 18, 22, 26, 30]
const EXP: number[] = [], LOG: number[] = []
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d }
const mul = (a: number, b: number) => (a && b ? EXP[(LOG[a]! + LOG[b]!) % 255]! : 0)
function check(data: number[], n: number): number[] {
  let g = [1]
  for (let i = 0; i < n; i++) { const next = new Array(g.length + 1).fill(0) as number[]; g.forEach((c, j) => { next[j]! ^= c; next[j + 1]! ^= mul(c, EXP[i]!) }); g = next }
  const r = [...data, ...new Array(n).fill(0) as number[]]
  for (let i = 0; i < data.length; i++) { const f = r[i]!; if (f) for (let j = 0; j < g.length; j++) r[i + j]! ^= mul(g[j]!, f) }
  return r.slice(data.length)
}
export function qr(text: string): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)], v = SIZE.findIndex((s, i) => i > 0 && bytes.length + 2 <= s)
  if (v < 1) throw new Error('That is too long for the code')
  const bits: number[] = [], put = (n: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((n >> i) & 1) }
  put(4, 4); put(bytes.length, 8); for (const b of bytes) put(b, 8)
  put(0, Math.min(4, SIZE[v]! * 8 - bits.length)); while (bits.length % 8) bits.push(0)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2))
  for (let i = 0; data.length < SIZE[v]!; i++) data.push(i % 2 ? 17 : 236)
  const all = [...data, ...check(data, CHECK[v]!)], n = 17 + 4 * v
  const m: (boolean | null)[][] = Array.from({ length: n }, () => new Array(n).fill(null)), set = (r: number, c: number, on: boolean) => { if (r >= 0 && c >= 0 && r < n && c < n) m[r]![c] = on }
  for (const [r, c] of [[0, 0], [0, n - 7], [n - 7, 0]] as const) for (let i = -1; i < 8; i++) for (let j = -1; j < 8; j++) { const d = Math.max(Math.abs(i - 3), Math.abs(j - 3)); set(r + i, c + j, d !== 2 && d < 4) }
  if (MARK[v]) for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) set(MARK[v]! + i, MARK[v]! + j, Math.max(Math.abs(i), Math.abs(j)) !== 1)
  for (let i = 8; i < n - 8; i++) { m[6]![i] = i % 2 === 0; m[i]![6] = i % 2 === 0 }
  // Error correction L with pattern 0
  const f = 0b111011111000100, bit = (i: number) => !!((f >> i) & 1)
  for (let i = 0; i < 15; i++) {
    if (i < 6) m[i]![8] = bit(i); else if (i < 8) m[i + 1]![8] = bit(i); else m[n - 15 + i]![8] = bit(i)
    if (i < 8) m[8]![n - 1 - i] = bit(i); else if (i < 9) m[8]![7] = bit(i); else m[8]![14 - i] = bit(i)
  }
  m[n - 8]![8] = true
  let at = 0
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5
    for (let k = 0; k < n; k++) { const r = up ? n - 1 - k : k; for (const c of [right, right - 1]) if (m[r]![c] === null) { const on = at < all.length * 8 && !!((all[at >> 3]! >> (7 - (at & 7))) & 1); at++; m[r]![c] = on !== ((r + c) % 2 === 0) } }
  }
  return m as boolean[][]
}
