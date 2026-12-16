import { ChatService } from '~/gen/harness/chat/v1/chat_pb'
import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Provides remote operations for the active session connection. */
export const useRemoteStore = defineStore('remote', () => {
  const { client, connected } = useSessionClient()

  const methods = bindOperations(() => client().remote(), [
    'chatApp', 'folders', 'identities', 'machines', 'myBot',
    'putChatApp', 'putMyBot', 'start'
  ])

  return {
    connected, ...methods,
    ...bindOperations(() => client().rpc(ChatService), ['deleteChatApp', 'startChatLink', 'unlinkChatIdentity', 'deleteMyChatBot'])
  }
})
