import { ProviderService } from '~/gen/harness/llm/v1/providers_pb'
import { watch } from 'vue'
import { defineStore } from 'pinia'
import { createSharedRead } from '~/lib/sharedRead'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'
import type { PresetList } from '~/lib/providers/types'

/** Shares provider discovery and reference data for the active connection. */
export const useProvidersStore = defineStore('providers', () => {
  const { session, client, connected } = useSessionClient()
  let presets: Promise<PresetList> | undefined
  const catalog = createSharedRead(() => {
    const api = client().providers()
    // Mutations refresh the editable list. The preset catalog belongs to the connection.
    if (!presets) {
      const request = api.presets()
      presets = request
      request.catch(() => {
        if (presets === request) presets = undefined
      })
    }
    return Promise.all([api.list(), presets])
  })

  watch(() => session.transport, () => {
    presets = undefined
    catalog.invalidate()
  }, { flush: 'sync' })

  const methods = {
    ...bindOperations(() => client().providers(), [
      'list', 'presets', 'discover', 'create', 'update',
      'addCredential', 'updateCredential', 'deleteCredential', 'getSlots', 'setSlots',
      'addModel', 'setModelEfforts'
    ]),
    ...bindOperations(() => client().rpc(ProviderService), [
      'deleteProvider', 'testProvider', 'removeModel', 'setModelPricing', 'refreshModelPrices', 'acceptModelPriceChange'
    ]),
    readCatalog: catalog.read
  }

  return { connected, ...methods }
})
