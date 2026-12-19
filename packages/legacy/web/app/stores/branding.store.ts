import { applyServerThemes } from '~/composables/settings/useAppearance'
import { defineStore } from 'pinia'
import { ref, shallowRef, watch } from 'vue'
import { DirectoryService, type ServerBranding } from '~/gen/harness/auth/v1/directory_pb'
import { useSessionClient } from '~/lib/session/client'
import { errorText } from '~/lib/error'

/** Loads and updates the signed-in server identity, discarding stale replies on reconnect. */
export const useBrandingStore = defineStore('branding', () => {
  const { client, session } = useSessionClient()
  const identity = shallowRef<ServerBranding>()
  const error = ref<string>()
  const saving = ref<boolean>()
  let revision = 0

  async function refresh() {
    if (!session.transport || saving.value) return
    const request = ++revision
    try {
      const result = await client().rpc(DirectoryService).getServerBranding({})
      if (request !== revision) return
      identity.value = result.branding
      error.value = undefined
    } catch (cause) {
      if (request === revision) error.value = errorText(cause)
    }
  }

  async function save(draft: ServerBranding) {
    if (saving.value) return false
    const request = ++revision
    saving.value = true
    try {
      const result = await client().rpc(DirectoryService).setServerBranding({ branding: draft })
      if (request !== revision) return false
      identity.value = result.branding
      error.value = undefined
      return true
    } catch (cause) {
      if (request === revision) error.value = errorText(cause)
      return false
    } finally {
      if (request === revision) saving.value = undefined
    }
  }

  watch(identity, applyServerThemes, { immediate: true, flush: 'sync' })
  watch(() => session.transport, () => {
    revision++
    identity.value = undefined
    error.value = undefined
    saving.value = undefined
    void refresh()
  }, { immediate: true, flush: 'sync' })
  return { identity, error, saving, refresh, save }
})
