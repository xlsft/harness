import type { Message } from './protocol.ts'

// Reverse each batch once so removing its oldest entry never shifts the remaining backlog.
class Fifo<T> {
  private incoming: T[] = []
  private outgoing: T[] = []

  push(entry: T): void {
    this.incoming.push(entry)
  }

  shift(): T | undefined {
    if (!this.outgoing.length) {
      if (this.incoming.length < 2) return this.incoming.pop()
      this.outgoing = this.incoming.reverse()
      this.incoming = []
    }
    return this.outgoing.pop()
  }
}

/** Delivers each message to one reader, in the order reads were requested. */
export class MessageQueue {
  private readonly buffered = new Fifo<Message>()
  private readonly readers = new Fifo<PromiseWithResolvers<Message | undefined>>()
  private terminal?: { error: Error | undefined }

  /** Whether the producer has stopped, even if unread messages remain. */
  get closed(): boolean {
    return this.terminal !== undefined
  }

  /** @param message A message received from the client. */
  push(message: Message): void {
    if (this.closed) return
    const reader = this.readers.shift()
    if (reader) reader.resolve(message)
    else this.buffered.push(message)
  }

  /** @returns The oldest unread message, then EOF or the process failure after draining. */
  next(): Promise<Message | undefined> {
    const message = this.buffered.shift()
    if (message) return Promise.resolve(message)
    if (this.terminal?.error) return Promise.reject(this.terminal.error)
    if (this.closed) return Promise.resolve(undefined)
    const reader = Promise.withResolvers<Message | undefined>()
    this.readers.push(reader)
    return reader.promise
  }

  /** @param error Process failure to propagate to pending and future readers, if any. */
  close(error?: Error): void {
    if (this.closed) return
    this.terminal = { error }
    for (let reader = this.readers.shift(); reader; reader = this.readers.shift()) {
      if (error) reader.reject(error)
      else reader.resolve(undefined)
    }
  }
}
