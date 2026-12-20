import { computed, shallowReactive, shallowRef } from 'vue'
import type { SessionState } from '~/lib/session/types'

/**
 * @param scope Account and grouping whose manual placements are being displayed.
 * @param groups All groups before folding and pagination.
 * @returns Ordering and drag handlers limited to siblings within a history section.
 */
export function useSidebarOrder(scope: () => string, groups: () => { key: string, sessions: SessionState[] }[]) {
  return useSidebarItemOrder(scope, () => groups().map(group => ({ key: group.key, items: group.sessions })), {
    attribute: 'chat', id: session => session.meta.id, parent: session => session.meta.parentId
  })
}

/**
 * @param scope Storage namespace for the current view.
 * @param groups Independent lists in their default order.
 * @param item Row identifiers, optional tree parent and hit-test attribute.
 * @returns Ordered lists and pointer handlers that only reorder siblings.
 */
export function useSidebarItemOrder<T>(
  scope: () => string,
  groups: () => { key: string, items: T[] }[],
  item: { attribute: 'chat' | 'history-group', id: (row: T) => string, parent?: (row: T) => string | undefined }
) {
  const attribute = 'data-' + item.attribute
  const cache = shallowReactive(new Map<string, string[]>())
  let source: { key: string, id: string, pointer: number, x: number, y: number } | undefined
  const moving = shallowRef<string>()
  let suppressClick = false
  const marker = shallowRef<{ id: string, after: boolean }>()
  const prefix = computed<string>(() => 'harness.sidebarOrder.v1:' + scope())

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

  function resolveOrder() {
    const targets = new Map<string, { key: string, parent: string, sorted: T[] }>()
    const sections = new Map<string, T[]>()
    for (const group of groups()) {
      const key = JSON.stringify([prefix.value, group.key])
      const ids = new Set(group.items.map(item.id))
      const ranks = new Map(read(key).map((id, i) => [id, i]))
      const rank = (row: T) => ranks.get(item.id(row)) ?? ranks.size
      const sorted = [...group.items].sort((a, b) => rank(a) - rank(b))
      sections.set(group.key, sorted)
      for (const row of sorted) {
        const parentId = item.parent?.(row)
        const parent = parentId && ids.has(parentId) ? parentId : ''
        targets.set(item.id(row), { key, parent, sorted })
      }
    }
    return { targets, sections }
  }
  const order = computed<ReturnType<typeof resolveOrder>>(resolveOrder)

  function start(event: PointerEvent, id: string) {
    if (event.button !== 0 || event.pointerType === 'touch' || source) return
    suppressClick = false
    if (item.attribute === 'chat' && (event.target as Element)?.closest('button, input')) return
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
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>(`[${attribute}]`)
    const id = row?.getAttribute(attribute)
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
    const siblings = sorted.map(item.id).filter(item => order.value.targets.get(item)?.parent === parent)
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
