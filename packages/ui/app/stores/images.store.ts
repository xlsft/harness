import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'
import type { ImagesApi } from '~/lib/images/types'

/** Provides images operations for the active session connection. */
export const useImagesStore = defineStore('images', () => {
  const { client, connected } = useSessionClient()

  const methods = {
    add: (...args: Parameters<ImagesApi['add']>) => client().images().add(...args),
    remove: (...args: Parameters<ImagesApi['remove']>) => client().images().remove(...args),
    setDefault: (...args: Parameters<ImagesApi['setDefault']>) => client().images().setDefault(...args),
    settings: (...args: Parameters<ImagesApi['settings']>) => client().images().settings(...args),
    update: (...args: Parameters<ImagesApi['update']>) => client().images().update(...args)
  }

  return { connected, ...methods }
})
