import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { buildArgs } from './args.ts'
import type { ContentBlock, Message, Options, ResultMessage, SendOptions } from './protocol.ts'

/** A running harness-client: send messages, read what comes back. Reading ends when the process ends. */
export class Session implements AsyncIterable<Message> {
  private proc: ChildProcessWithoutNullStreams
  private queue: Message[] = []
  private waiters: (() => void)[] = []
  private done = false
  private failure: Error | undefined
  private stderr = ''
  /** Rejects on a spawn error or a nonzero exit without a result. */
  readonly closed: Promise<number>

  constructor(o: Options = {}) {
    this.proc = spawn(o.binary ?? 'harness-client', buildArgs(o), {
      cwd: o.cwd,
      env: { ...process.env, ...o.env },
      stdio: ['pipe', 'pipe', 'pipe']
    })
    this.proc.stderr.setEncoding('utf8')
    this.proc.stderr.on('data', (s: string) => {
      this.stderr = (this.stderr + s).slice(-8192)
    })
    // A process that died cannot take more input; the reason comes through closed.
    this.proc.stdin.on('error', () => this.proc.stdin.destroy())
    let sawResult = false
    const lines = createInterface({ input: this.proc.stdout })
    lines.on('line', (line) => {
      if (!line.trim()) return
      let m: Message
      try {
        m = JSON.parse(line)
      } catch {
        return
      }
      if (!m || typeof m !== 'object' || typeof m.type !== 'string') return
      if (m.type === 'result') sawResult = true
      this.queue.push(m)
      this.wake()
    })
    const linesClosed = new Promise<void>(resolve => lines.once('close', resolve))
    this.closed = new Promise<number>((resolve, reject) => {
      this.proc.once('error', reject)
      this.proc.once('close', async (code) => {
        await linesClosed
        const c = code ?? 1
        if (c !== 0 && !sawResult) {
          const err = new Error(`harness-client exited with ${c}: ${this.stderr.trim()}`)
          reject(err)
          return
        }
        this.finish()
        resolve(c)
      })
    })
    // Nobody has to look at closed; a rejection also reaches whoever reads the messages.
    void this.closed.catch(err => this.finish(err))
  }

  private finish(err?: Error) {
    this.done = true
    this.failure ??= err
    this.wake()
  }

  private wake() {
    const w = this.waiters
    this.waiters = []
    for (const f of w) f()
  }

  /**
   * @param content Text or structured message content.
   * @param o Optional identifier for matching the client acknowledgement.
   */
  send(content: string | ContentBlock[], o: SendOptions = {}): void {
    this.write({ type: 'user', ...(o.uuid && { uuid: o.uuid }), message: { role: 'user', content } })
  }

  /** Stops the turn in progress. It ends with a result that says `interrupted`. */
  interrupt(): void {
    this.write({ type: 'control', subtype: 'interrupt' })
  }

  /** No more input: the process ends after the last message. */
  end(): void {
    this.proc.stdin.end()
  }

  /** Ends the process now. */
  kill(): void {
    this.proc.kill()
  }

  private write(v: unknown) {
    if (this.done || this.proc.stdin.writableEnded) throw new Error('the session has ended')
    this.proc.stdin.write(JSON.stringify(v) + '\n')
  }

  /** @returns The next queued message, or undefined after the process and stream end. */
  async next(): Promise<Message | undefined> {
    for (;;) {
      const m = this.queue.shift()
      if (m) return m
      if (this.failure) throw this.failure
      if (this.done) return undefined
      await new Promise<void>(resolve => this.waiters.push(resolve))
    }
  }

  /** @returns The next turn result, discarding any preceding stream events. */
  async result(): Promise<ResultMessage> {
    for (;;) {
      const m = await this.next()
      if (!m) throw new Error(`harness-client ended without a result: ${this.stderr.trim()}`)
      if (m.type === 'result') return m
    }
  }

  /** @returns An iterator over messages in arrival order. */
  async* [Symbol.asyncIterator](): AsyncGenerator<Message> {
    for (;;) {
      const m = await this.next()
      if (!m) return
      yield m
    }
  }
}
