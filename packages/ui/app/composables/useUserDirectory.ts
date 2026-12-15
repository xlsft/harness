import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import { errorText } from '~/lib/error'
import type { UserView } from '~/lib/users/types'

const SEARCH_DELAY_MS = 200

/**
 * Keep the directory scoped to the most recent query and stop work when its frame closes.
 * @returns Search field, visible accounts and commands for list and single-account updates.
 */
export function useUserDirectory() {
  const store = useUsersStore()
  const users = shallowRef<UserView[]>([])
  const query = ref<string>('')
  const loading = ref<boolean>(true)
  const searchError = ref<string>()
  let revision = 0
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const methods = {
    async load() {
      if (disposed) return
      clearTimeout(timer)
      const request = ++revision
      searchError.value = undefined
      try {
        const results = await store.list(query.value)
        if (request === revision) users.value = results
      } catch (cause) {
        if (request === revision) searchError.value = errorText(cause)
      } finally {
        if (request === revision) loading.value = false
      }
    },
    replace(user: UserView) {
      users.value = users.value.map(entry => entry.id === user.id ? user : entry)
    }
  }

  watch(query, () => {
    // Invalidate before the debounce delay, even when the user returns to the same query.
    revision++
    clearTimeout(timer)
    timer = setTimeout(methods.load, SEARCH_DELAY_MS)
  }, { flush: 'sync' })
  onScopeDispose(() => {
    disposed = true
    revision++
    clearTimeout(timer)
  })

  return { query, users, loading, searchError, ...methods }
}
