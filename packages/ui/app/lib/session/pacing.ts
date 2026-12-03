// Live rendering pacing only: transport, replay, permissions and turn completion never wait on this queue.
export const LIVE_FRAME_MS = 16
const BACKPRESSURE_LIMIT = 256

export function isPacedEvent(event: { event: { case?: string } }): boolean {
  return event.event.case === 'assistantDelta' || event.event.case === 'toolCallStarted' || event.event.case === 'toolCallFinished'
}

export function reducedMotion(): boolean {
  return typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Small ordered batches smooth bursts; a growing backlog increases the batch and eventually bypasses pacing. */
export class EventPacer<T> {
  private queue: T[] = []
  private timer?: ReturnType<typeof setTimeout>

  constructor(private readonly apply: (event: T) => void, private readonly noMotion = reducedMotion()) {}

  push(event: T) {
    this.queue.push(event)
    if (this.noMotion || this.queue.length >= BACKPRESSURE_LIMIT) {
      this.flush()
      return
    }
    this.timer ??= setTimeout(() => this.tick(), LIVE_FRAME_MS)
  }

  private tick() {
    this.timer = undefined
    const count = this.queue.length > 64 ? 32 : this.queue.length > 16 ? 8 : 2
    this.emit(count)
    if (this.queue.length) this.timer = setTimeout(() => this.tick(), this.queue.length > 64 ? 0 : LIVE_FRAME_MS)
  }

  private emit(count: number) {
    const batch = this.queue.splice(0, count)
    for (const event of batch) this.apply(event)
  }

  flush() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
    this.emit(this.queue.length)
  }
}
