import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'
import type { RemoteApi } from '~/lib/remote/types'

/** Provides remote operations for the active session connection. */
export const useRemoteStore = defineStore('remote', () => {
  const { client, connected } = useSessionClient()

  const methods = {
    chatApp: (...args: Parameters<RemoteApi['chatApp']>) => client().remote().chatApp(...args),
    deleteChatApp: (...args: Parameters<RemoteApi['deleteChatApp']>) => client().remote().deleteChatApp(...args),
    deleteMyBot: (...args: Parameters<RemoteApi['deleteMyBot']>) => client().remote().deleteMyBot(...args),
    folders: (...args: Parameters<RemoteApi['folders']>) => client().remote().folders(...args),
    identities: (...args: Parameters<RemoteApi['identities']>) => client().remote().identities(...args),
    machines: (...args: Parameters<RemoteApi['machines']>) => client().remote().machines(...args),
    myBot: (...args: Parameters<RemoteApi['myBot']>) => client().remote().myBot(...args),
    putChatApp: (...args: Parameters<RemoteApi['putChatApp']>) => client().remote().putChatApp(...args),
    putMyBot: (...args: Parameters<RemoteApi['putMyBot']>) => client().remote().putMyBot(...args),
    start: (...args: Parameters<RemoteApi['start']>) => client().remote().start(...args),
    startLink: (...args: Parameters<RemoteApi['startLink']>) => client().remote().startLink(...args),
    unlink: (...args: Parameters<RemoteApi['unlink']>) => client().remote().unlink(...args)
  }

  return { connected, ...methods }
})
