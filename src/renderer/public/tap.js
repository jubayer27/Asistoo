// Passes the sound of the microphone on in small pieces. It runs apart from the window, so nothing is lost while that is busy.
registerProcessor('tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.piece = new Float32Array(1024); this.n = 0 }
  process([input]) {
    const from = input[0]
    for (let i = 0; i < (from ? from.length : 128); i++) {
      this.piece[this.n++] = from ? from[i] : 0
      if (this.n === 1024) { this.port.postMessage(this.piece); this.n = 0 }
    }
    return true
  }
})
