import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import { errorText } from '~/lib/error'
import { createSharedRead } from '~/lib/sharedRead'
import type { UserView } from '~/lib/users/types'

const SEARCH_DELAY_MS = 200

/**
 * Share reads of the current search and reconcile account edits with in-flight results.
 * @returns Search state, a shared load, a post-mutation refresh and an accepted row updater.
 */
export function useUserDirectory() {
  const store = useUsersStore()
  const users = shallowRef<UserView[]>([])
  const query = ref<string>('')
  const loading = ref<boolean>(true)
  const searchError = ref<string>()
  let overrides: Map<string, UserView> | undefined
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const search = createSharedRead(async () => {
    // A row accepted during this search supersedes the corresponding result, never its membership.
    const changes = new Map<string, UserView>()
    overrides = changes
    searchError.value = undefined
    try {
      const results = await store.list(query.value)
      if (overrides !== changes) return
      users.value = changes.size ? results.map(user => changes.get(user.id) ?? user) : results
    } catch (cause) {
      if (overrides === changes) searchError.value = errorText(cause)
    } finally {
      if (overrides === changes) {
        overrides = undefined
        loading.value = false
      }
    }
  })

  function invalidate() {
    clearTimeout(timer)
    overrides = undefined
    search.invalidate()
  }

  function read(force: boolean) {
    if (disposed) return
    clearTimeout(timer)
    return search.read({ force })
  }

  const methods = {
    load: () => read(false),
    refresh: () => read(true),
    replace(user: UserView) {
      if (disposed) return
      overrides?.set(user.id, user)
      users.value = users.value.map(entry => entry.id === user.id ? user : entry)
    }
  }

  watch(query, () => {
    invalidate()
    timer = setTimeout(methods.load, SEARCH_DELAY_MS)
  }, { flush: 'sync' })
  onScopeDispose(() => {
    disposed = true
    invalidate()
  })

  return { query, users, loading, searchError, ...methods }
}
