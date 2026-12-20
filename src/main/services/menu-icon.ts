import { nativeImage } from 'electron'

/** The small microphone in the menu bar, drawn here so that it fits a light and a dark bar. */
export function picture() {
  const N = 36, px = Buffer.alloc(N * N * 4)
  const far = (x: number, y: number, ax: number, ay: number, by: number) => Math.hypot(x - ax, y - Math.max(ay, Math.min(by, y)))
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const cx = 17.5, body = 5.5 - far(x, y, cx, 9, 16), ring = y >= 15 ? 1.4 - Math.abs(Math.hypot(x - cx, y - 15) - 10) : 0, stand = 1.4 - far(x, y, cx, 25, 30), foot = Math.min(1.4 - Math.abs(y - 31), 6 - Math.abs(x - cx))
    px[(y * N + x) * 4 + 3] = Math.round(255 * Math.max(0, Math.min(1, Math.max(body, ring, stand, foot) + 0.5)))
  }
  const i = nativeImage.createFromBuffer(px, { width: N, height: N, scaleFactor: 2 })
  i.setTemplateImage(true)
  return i
}
