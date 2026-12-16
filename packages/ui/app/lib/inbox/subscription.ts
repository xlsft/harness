import { waitForPoll } from '~/lib/poll'
import type { InboxApi } from './types'

const INBOX_RECONNECT_MS = 2000

/**
 * Refresh before every watch and retire its callbacks as soon as the stream ends.
 * @param source Inbox service for the original connection.
 * @param signal Stops this subscription and any scheduled retry.
 * @param handlers Store operations that own snapshots, buffered events and errors.
 * @returns Completion after cancellation and the current read or watch settles.
 */
export async function watchInbox(source: InboxApi, signal: AbortSignal, handlers: {
  refresh: () => Promise<void>
  onChange: Parameters<InboxApi['watch']>[0]['onChange']
  onError: (reason: unknown) => void
}) {
  while (!signal.aborted) {
    await handlers.refresh()
    if (signal.aborted) return
    let listening = true
    try {
      await source.watch({
        onChange(change, counts) {
          if (listening && !signal.aborted) handlers.onChange(change, counts)
        },
        onResync() {
          if (listening && !signal.aborted) void handlers.refresh()
        }
      }, signal)
    } catch (reason) {
      if (!signal.aborted) handlers.onError(reason)
    } finally {
      listening = false
    }
    await waitForPoll(signal, INBOX_RECONNECT_MS)
  }
}
