import { computed, shallowReactive, shallowRef } from 'vue'
import type { SessionState } from '~/lib/session/types'

/**
 * @param scope Account and grouping whose manual placements are being displayed.
 * @param groups All groups before folding and pagination.
 * @returns Ordering and drag handlers limited to siblings within a history section.
 */
export function useSidebarOrder(scope: () => string, groups: () => { key: string, sessions: SessionState[] }[]) {
  const cache = shallowReactive(new Map<string, string[]>())
  const drag = shallowRef<{ key: string, id: string }>()
  const marker = shallowRef<{ id: string, after: boolean }>()
  const prefix = computed(() => 'harness.sidebarOrder.v1:' + scope())

  function read(key: string) {
    const saved = cache.get(key)
    if (saved) return saved
    let ids: string[] = []
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
      if (Array.isArray(parsed)) ids = parsed.filter(id => typeof id === 'string')
    } catch {
      // Storage can be unavailable in private browsing.
      return ids
    }
    return ids
  }

  const order = computed(() => {
    const targets = new Map<string, { key: string, parent: string, sorted: SessionState[] }>()
    const sections = new Map<string, SessionState[]>()
    for (const group of groups()) {
      const key = JSON.stringify([prefix.value, group.key])
      const ids = new Set(group.sessions.map(s => s.meta.id))
      const ranks = new Map(read(key).map((id, i) => [id, i]))
      const rank = (s: SessionState) => ranks.get(s.meta.id) ?? ranks.size
      const sorted = [...group.sessions].sort((a, b) => rank(a) - rank(b))
      sections.set(group.key, sorted)
      for (const { meta } of sorted) {
        const parent = meta.parentId && ids.has(meta.parentId) ? meta.parentId : ''
        targets.set(meta.id, { key, parent, sorted })
      }
    }
    return { targets, sections }
  })

  function start(event: DragEvent, id: string) {
    const source = order.value.targets.get(id)
    if (!source || !event.dataTransfer) return
    drag.value = { key: source.key, id }
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('application/x-harness-chat', 'move')
  }

  function over(event: DragEvent, id: string) {
    const from = drag.value
    const source = from && order.value.targets.get(from.id)
    const target = order.value.targets.get(id)
    if (!from || !source || !target || from.id === id || source.key !== from.key || target.key !== source.key || target.parent !== source.parent) {
      marker.value = undefined
      return
    }
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    marker.value = { id, after: event.clientY > rect.top + rect.height / 2 }
  }

  function end() {
    drag.value = undefined
    marker.value = undefined
  }

  function drop(event: DragEvent, id: string) {
    over(event, id)
    const from = drag.value
    const destination = marker.value
    end()
    if (!from || !destination) return
    const { key, sorted, parent } = order.value.targets.get(id)!
    const saved = new Set(read(key))
    const siblings = sorted.map(s => s.meta.id).filter(item => order.value.targets.get(item)?.parent === parent)
    const original = siblings.indexOf(from.id)
    siblings.splice(original, 1)
    const index = siblings.indexOf(id) + Number(destination.after)
    if (index === original) return
    siblings.splice(index, 0, from.id)
    // Only rank the manually arranged prefix so new chats remain visible above older history.
    const count = Math.max(index + 1, siblings.filter(item => saved.has(item)).length)
    const next = [...Array.from(saved).filter(item => order.value.targets.has(item) && order.value.targets.get(item)?.parent !== parent), ...siblings.slice(0, count)]
    cache.set(key, next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      // Keep the in-memory placement when storage is disabled.
      return
    }
  }

  function leave(id: string) {
    if (marker.value?.id === id) marker.value = undefined
  }

  return { ordered: (key: string) => order.value.sections.get(key)!, marker, start, over, drop, end, leave }
}
