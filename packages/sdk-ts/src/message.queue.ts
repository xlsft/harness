import type { Message } from './protocol.ts'

/** Delivers each message to one reader, in the order reads were requested. */
export class MessageQueue {
  private buffered: Message[] = []
  private readers: PromiseWithResolvers<Message | undefined>[] = []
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
    for (const reader of this.readers) {
      if (error) reader.reject(error)
      else reader.resolve(undefined)
    }
    this.readers = []
  }
}
