import { watch } from 'vue'
import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'
import type { PresetList, ProviderList } from '~/lib/providers/types'

/** Shares provider discovery and reference data for the active connection. */
export const useProvidersStore = defineStore('providers', () => {
  const { session, client, connected } = useSessionClient()
  let presets: Promise<PresetList> | undefined
  let pending: Promise<[ProviderList, PresetList]> | undefined

  watch(() => session.transport, () => {
    presets = undefined
    pending = undefined
  }, { flush: 'sync' })

  const methods = {
    ...bindOperations(() => client().providers(), [
      'list', 'presets', 'discover', 'create', 'update', 'remove', 'test',
      'addCredential', 'updateCredential', 'deleteCredential', 'getSlots', 'setSlots',
      'addModel', 'removeModel', 'setModelEfforts', 'setModelPricing',
      'refreshModelPrices', 'acceptModelPriceChange'
    ]),
    async readCatalog({ force = false } = {}) {
      if (pending && !force) return pending
      const api = client().providers()
      // Mutations refresh the editable list. The preset catalog belongs to the connection.
      if (!presets) {
        const request = api.presets()
        presets = request
        request.catch(() => {
          if (presets === request) presets = undefined
        })
      }
      const current = Promise.all([api.list(), presets])
      pending = current
      try {
        return await current
      } finally {
        if (pending === current) pending = undefined
      }
    }
  }

  return { connected, ...methods }
})
