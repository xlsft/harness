import { shallowRef } from 'vue'
import type { DiscoverExtensionsResponse, DiscoverQuery, DiscoverSection } from './types'

/**
 * Bind section cursors to the successful discovery query that produced them.
 * @param read Fetch a page from the active extensions client.
 * @returns Visible results and operations to publish, invalidate and extend them.
 */
export function createDiscovery(read: (query: DiscoverQuery) => Promise<DiscoverExtensionsResponse>) {
  const results = shallowRef<DiscoverExtensionsResponse>()
  const pages = new Map<DiscoverSection, Promise<void>>()
  let active: DiscoverQuery | undefined

  function invalidate({ clear = false } = {}) {
    active = undefined
    pages.clear()
    if (clear) results.value = undefined
  }

  function publish(query: DiscoverQuery, response: DiscoverExtensionsResponse) {
    active = { ...query, refresh: undefined }
    results.value = response
  }

  async function append(query: DiscoverQuery, section: DiscoverSection) {
    const response = await read({ ...query, section: section.key === 'results' ? undefined : section.key, cursor: section.nextCursor })
    const catalog = results.value
    if (query !== active || !catalog?.sections.includes(section)) return
    const next = response.sections.find(item => item.key === section.key)
    const items = [...section.items, ...(next?.items ?? [])]
    results.value = {
      ...catalog,
      sections: catalog.sections.map(item => item === section
        ? { ...item, items, nextCursor: next?.nextCursor ?? '', total: items.length }
        : item)
    }
  }

  async function loadMore(cursor: string, key: string) {
    const section = results.value?.sections.find(item => item.key === key)
    if (!active || !section || !cursor || section.nextCursor !== cursor) return
    const pending = pages.get(section)
    if (pending) return pending
    const request = append(active, section)
    pages.set(section, request)
    try {
      await request
    } finally {
      if (pages.get(section) === request) pages.delete(section)
    }
  }

  return { results: results as Readonly<typeof results>, invalidate, publish, loadMore }
}
