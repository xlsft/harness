import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Provides remote operations for the active session connection. */
export const useRemoteStore = defineStore('remote', () => {
  const { client, connected } = useSessionClient()

  const methods = bindOperations(() => client().remote(), [
    'chatApp', 'deleteChatApp', 'deleteMyBot', 'folders', 'identities', 'machines', 'myBot',
    'putChatApp', 'putMyBot', 'start', 'startLink', 'unlink'
  ])

  return { connected, ...methods }
})
