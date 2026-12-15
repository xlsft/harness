import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Provides images operations for the active session connection. */
export const useImagesStore = defineStore('images', () => {
  const { client, connected } = useSessionClient()

  const methods = bindOperations(() => client().images(), ['add', 'remove', 'setDefault', 'settings', 'update'])

  return { connected, ...methods }
})
