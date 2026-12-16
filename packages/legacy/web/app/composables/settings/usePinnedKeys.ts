import { shallowRef } from 'vue'

const PIN_KEYS = {
  groups: 'harness.pinnedGroups.v1',
  models: 'harness-favorite-models'
}

function readKeys(key: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(saved) ? saved.filter(item => typeof item === 'string') : []
  } catch {
    // Disabled storage or corrupt JSON leaves the list usable in memory.
    return []
  }
}

/**
 * Manage a browser-local list of pinned identifiers.
 * @param kind Which collection to restore and update.
 * @returns Ordered keys, a membership check and a toggle action.
 */
export function usePinnedKeys(kind: keyof typeof PIN_KEYS) {
  const key = PIN_KEYS[kind]
  const keys = shallowRef<string[]>(readKeys(key))
  const has = (id: string) => keys.value.includes(id)

  function toggle(id: string) {
    keys.value = has(id) ? keys.value.filter(item => item !== id) : [...keys.value, id]
    try {
      localStorage.setItem(key, JSON.stringify(keys.value))
    } catch {
      // The current view can still use the selection if the browser refuses writes.
      return
    }
  }
  return { keys, has, toggle }
}
