import { computed, shallowReactive } from 'vue'
import { createSharedRead } from '~/lib/sharedRead'

/**
 * Share outstanding reads of the same path in one file workspace.
 * @param reader Session allowed to access local files, absent while offline or remote.
 * @param load Read a file or directory. Check current before publishing results or errors.
 * @returns Path reads, pending indicators and operations to retire one path or the whole workspace.
 */
export function useFileReads(
  reader: () => string | undefined,
  load: (id: string, path: string, current: () => boolean) => Promise<void>
) {
  const pending = shallowReactive(new Map<string, ReturnType<typeof createSharedRead<void>>>())
  const reading = computed<Record<string, boolean>>(() => Object.fromEntries(Array.from(pending.keys(), path => [path, true])))

  function read(path: string) {
    const id = reader()
    if (!id) return
    const existing = pending.get(path)
    if (existing) return existing.read()

    const current = (): boolean => pending.get(path) === request
    const request = createSharedRead(async () => {
      try {
        await load(id, path, current)
      } finally {
        if (current()) pending.delete(path)
      }
    })
    pending.set(path, request)
    return request.read()
  }

  return {
    reading, read,
    release(path: string) {
      pending.delete(path)
    },
    invalidate() {
      pending.clear()
    }
  }
}
