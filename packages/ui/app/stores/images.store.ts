import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'
import type { ImagesApi } from '~/lib/images/types'

/** Provides images operations for the active session connection. */
export const useImagesStore = defineStore('images', () => {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)

  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport
  }

  const methods = {
    add: (...args: Parameters<ImagesApi['add']>) => client().images().add(...args),
    remove: (...args: Parameters<ImagesApi['remove']>) => client().images().remove(...args),
    setDefault: (...args: Parameters<ImagesApi['setDefault']>) => client().images().setDefault(...args),
    settings: (...args: Parameters<ImagesApi['settings']>) => client().images().settings(...args),
    update: (...args: Parameters<ImagesApi['update']>) => client().images().update(...args)
  }

  return { connected, ...methods }
})
