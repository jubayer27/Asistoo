// Lets the app say something and then listen to itself, to check that every word is there.
export const echo = (page, text) => page.evaluate(async (t) => {
  const started = performance.now(), s = await window.asistoo.saySentence(t), ms = Math.round(performance.now() - started)
  if (!s) return { ms, heard: null }
  const off = new OfflineAudioContext(1, Math.ceil((s.audio.byteLength / 4 / s.rate + 0.6) * 16000), 16000), b = off.createBuffer(1, s.audio.byteLength / 4, s.rate)
  b.copyToChannel(new Float32Array(s.audio), 0)
  const n = off.createBufferSource(); n.buffer = b; n.connect(off.destination); n.start(0.3)
  const pcm = Int16Array.from((await off.startRendering()).getChannelData(0), (v) => Math.max(-1, Math.min(1, v)) * 32767)
  return { ms, seconds: Math.round(s.audio.byteLength / 4 / s.rate * 10) / 10, heard: await window.asistoo.hear(pcm.buffer) }
}, text)
