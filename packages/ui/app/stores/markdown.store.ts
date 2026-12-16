import { defineStore } from 'pinia'
import { watch } from 'vue'
import { useConnectionStore } from './connection.store'
import { useFilesStore } from './files.store'

const IMAGE_BYTES = 10 << 20
const IMAGE_CAPACITY = 32

/** Shares bounded local image reads across streaming transcript remounts on one connection. */
export const useMarkdownStore = defineStore('markdown', () => {
  const connection = useConnectionStore()
  const files = useFilesStore()
  const cache = new Map<string, Promise<Blob>>()

  async function read(sessionId: string, path: string) {
    const result = await files.readSentFile(sessionId, path)
    if (result.bytes.length > IMAGE_BYTES) throw new Error('Markdown image too large')
    return new Blob([result.bytes], { type: result.mime || 'image/png' })
  }

  const methods = {
    async image(sessionId: string, path: string) {
      if (!sessionId || !connection.version) throw new Error('Missing session')
      const key = JSON.stringify([sessionId, path])
      const cached = cache.get(key)
      if (cached) return cached

      const pending = read(sessionId, path)
      cache.set(key, pending)
      if (cache.size > IMAGE_CAPACITY) cache.delete(cache.keys().next().value!)
      try {
        return await pending
      } catch (error) {
        if (cache.get(key) === pending) cache.delete(key)
        throw error
      }
    }
  }

  watch(() => connection.version, () => cache.clear(), { flush: 'sync' })
  return { ...methods }
})
