import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'
import type { ProvidersApi } from '~/lib/providers/types'

/** Provides providers operations for the active session connection. */
export const useProvidersStore = defineStore('providers', () => {
  const { client, connected } = useSessionClient()

  const methods = {
    acceptModelPriceChange: (...args: Parameters<ProvidersApi['acceptModelPriceChange']>) => client().providers().acceptModelPriceChange(...args),
    addCredential: (...args: Parameters<ProvidersApi['addCredential']>) => client().providers().addCredential(...args),
    addModel: (...args: Parameters<ProvidersApi['addModel']>) => client().providers().addModel(...args),
    create: (...args: Parameters<ProvidersApi['create']>) => client().providers().create(...args),
    deleteCredential: (...args: Parameters<ProvidersApi['deleteCredential']>) => client().providers().deleteCredential(...args),
    discover: (...args: Parameters<ProvidersApi['discover']>) => client().providers().discover(...args),
    getSlots: (...args: Parameters<ProvidersApi['getSlots']>) => client().providers().getSlots(...args),
    list: (...args: Parameters<ProvidersApi['list']>) => client().providers().list(...args),
    presets: (...args: Parameters<ProvidersApi['presets']>) => client().providers().presets(...args),
    refreshModelPrices: (...args: Parameters<ProvidersApi['refreshModelPrices']>) => client().providers().refreshModelPrices(...args),
    remove: (...args: Parameters<ProvidersApi['remove']>) => client().providers().remove(...args),
    removeModel: (...args: Parameters<ProvidersApi['removeModel']>) => client().providers().removeModel(...args),
    setModelEfforts: (...args: Parameters<ProvidersApi['setModelEfforts']>) => client().providers().setModelEfforts(...args),
    setModelPricing: (...args: Parameters<ProvidersApi['setModelPricing']>) => client().providers().setModelPricing(...args),
    setSlots: (...args: Parameters<ProvidersApi['setSlots']>) => client().providers().setSlots(...args),
    test: (...args: Parameters<ProvidersApi['test']>) => client().providers().test(...args),
    update: (...args: Parameters<ProvidersApi['update']>) => client().providers().update(...args),
    updateCredential: (...args: Parameters<ProvidersApi['updateCredential']>) => client().providers().updateCredential(...args)
  }

  return { connected, ...methods }
})
