import { defineStore } from 'pinia'
import { watch } from 'vue'
import { AgentService, type PreviewLinkResponse } from '~/gen/harness/agent/v1/agent_pb'
import type { Artifact } from '~/lib/library/types'
import { useSessionClient } from '~/lib/session/client'
import { useConnectionStore } from './connection.store'
import { useLibraryStore } from './library.store'

const LINK_CAPACITY = 64
const LINK_IMAGES = 6

/** Shares in-flight reads and bounded previews only within the active connection. */
export const useLinksStore = defineStore('links', () => {
  const { client } = useSessionClient()
  const connection = useConnectionStore()
  const library = useLibraryStore()
  let controller = new AbortController()

  function createCache<T>(capacity: number) {
    const entries = new Map<string, Promise<T>>()
    watch(() => connection.version, () => entries.clear(), { flush: 'sync' })
    return async (key: string, load: () => Promise<T>) => {
      const cached = entries.get(key)
      if (cached) return cached
      const pending = load()
      entries.set(key, pending)
      if (entries.size > capacity) entries.delete(entries.keys().next().value!)
      try {
        return await pending
      } catch (error) {
        if (entries.get(key) === pending) entries.delete(key)
        throw error
      }
    }
  }

  const page = createCache<PreviewLinkResponse>(LINK_CAPACITY)
  const image = createCache<PreviewLinkResponse>(LINK_IMAGES)
  const artifact = createCache<Artifact | undefined>(LINK_CAPACITY)
  const methods = {
    page(url: URL, skipIcon: boolean) {
      const href = url.href.split('#')[0]!
      return page(href, () => client().rpc(AgentService).previewLink({ url: href, skipIcon }, { signal: controller.signal }))
    },
    image(url: string) {
      return image(url, () => client().rpc(AgentService).previewLink({ url, image: true }, { signal: controller.signal }))
    },
    artifact(id: string) {
      return artifact(id, async () => (await library.getArtifact({ id })).artifact)
    },
    async thumbnail(item: Artifact) {
      if (item.thumbnailVersion) return library.artifactUrl(item.id, { thumbnail: true })
    }
  }

  watch(() => connection.version, () => {
    controller.abort()
    controller = new AbortController()
  }, { flush: 'sync' })
  return { ...methods }
})
