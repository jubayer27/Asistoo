// Only the part of the speech engine that is used here.
declare module 'sherpa-onnx-node' {
  export class OfflineTts {
    static createAsync(config: object): Promise<OfflineTts>
    generateAsync(request: object): Promise<{ samples: Float32Array; sampleRate: number }>
  }
  interface Stream { acceptWaveform(sound: { sampleRate: number; samples: Float32Array }): void; inputFinished(): void }
  export class Vad {
    constructor(config: object, seconds: number)
    acceptWaveform(samples: Float32Array): void
    isEmpty(): boolean
    pop(): void
    isDetected(): boolean
  }
  export class KeywordSpotter {
    constructor(config: object)
    createStream(): Stream
    isReady(s: Stream): boolean
    decode(s: Stream): void
    reset(s: Stream): void
    getResult(s: Stream): { keyword: string }
  }
  export class OnlineRecognizer {
    constructor(config: object)
    createStream(): Stream
    isReady(s: Stream): boolean
    decode(s: Stream): void
    getResult(s: Stream): { text: string; tokens?: string[] }
  }
  export class SpeakerEmbeddingExtractor {
    constructor(config: object)
    createStream(): Stream
    compute(s: Stream, external: boolean): Float32Array
  }
}
