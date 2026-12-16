import { computed, shallowReactive, shallowRef } from 'vue'
import type { SessionState } from '~/lib/session/types'

/**
 * @param scope Account and grouping whose manual placements are being displayed.
 * @param groups All groups before folding and pagination.
 * @returns Ordering and drag handlers limited to siblings within a history section.
 */
export function useSidebarOrder(scope: () => string, groups: () => { key: string, sessions: SessionState[] }[]) {
  const cache = shallowReactive(new Map<string, string[]>())
  let source: { key: string, id: string, pointer: number, x: number, y: number } | undefined
  const moving = shallowRef<string>()
  let suppressClick = false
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

  function start(event: PointerEvent, id: string) {
    if (event.button !== 0 || event.pointerType === 'touch' || source) return
    suppressClick = false
    if ((event.target as Element)?.closest('button, input')) return
    const row = event.currentTarget as HTMLElement
    const target = order.value.targets.get(id)
    if (!target) return
    row.setPointerCapture(event.pointerId)
    source = { id, key: target.key, pointer: event.pointerId, x: event.clientX, y: event.clientY }
  }

  function move(event: PointerEvent) {
    if (!source || event.pointerId !== source.pointer) return
    const { clientX: x, clientY: y } = event
    if (!moving.value && Math.hypot(x - source.x, y - source.y) < 5) return
    moving.value = source.id
    suppressClick = true
    const list = (event.currentTarget as HTMLElement).closest<HTMLElement>('[data-history]')
    if (!list) return
    const bounds = list.getBoundingClientRect()
    if (y < bounds.top + 24) list.scrollTop -= 12
    if (y > bounds.bottom - 24) list.scrollTop += 12
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-chat]')
    const id = row?.dataset.chat
    const target = id && order.value.targets.get(id)
    const origin = order.value.targets.get(source.id)
    if (!row || !list.contains(row) || !id || !target || id === source.id || !origin
      || origin.key !== source.key || target.key !== source.key || target.parent !== origin.parent) {
      marker.value = undefined
      return
    }
    const rect = row.getBoundingClientRect()
    const after = y > rect.top + rect.height / 2
    if (marker.value?.id !== id || marker.value.after !== after) marker.value = { id, after }
  }

  function end() {
    source = undefined
    moving.value = undefined
    marker.value = undefined
  }

  function click(event: MouseEvent) {
    if (suppressClick && event.detail) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    suppressClick = false
  }

  function drop(event: PointerEvent) {
    if (!source || event.pointerId !== source.pointer) return
    if (moving.value) move(event)
    const from = source
    const destination = marker.value
    end()
    if (!destination) return
    const { id } = destination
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

  return { ordered: (key: string) => order.value.sections.get(key)!, moving, marker, start, move, drop, end, click }
}
