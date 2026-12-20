export interface Worker { post(m: object): void; on(message: (m: any) => void, gone: () => void): void; kill(): void }
/** A helper process that answers questions. It is let go when it has not been used for a while, because the models use a lot of memory. */
export class Line<T> {
  private worker: Worker | null = null
  private waiting = new Map<number, { resolve(v: T): void; reject(e: Error): void }>()
  private next = 0
  private idle: ReturnType<typeof setTimeout> | undefined
  constructor(private start: () => Worker, private name: string, private keep: () => boolean = () => false) {}
  send(m: object): Promise<T> {
    if (!this.worker) {
      const w = this.worker = this.start()
      w.on((r) => { const p = this.waiting.get(r.id); this.waiting.delete(r.id); if (r.error) p?.reject(new Error(`${this.name} reported: ${r.error}`)); else p?.resolve(r) },
        () => { if (this.worker !== w) return; this.worker = null; for (const p of this.waiting.values()) p.reject(new Error(`${this.name} stopped. Try again.`)); this.waiting.clear() })
    }
    clearTimeout(this.idle)
    if (!this.keep()) this.idle = setTimeout(() => this.rest(), 300_000)
    const id = ++this.next, worker = this.worker
    return new Promise((resolve, reject) => { this.waiting.set(id, { resolve, reject }); worker.post({ id, ...m }) })
  }
  rest() { clearTimeout(this.idle); const w = this.worker; this.worker = null; for (const p of this.waiting.values()) p.reject(new Error('Stopped')); this.waiting.clear(); w?.kill() }
}
