import { defineStore } from 'pinia'
import { useSessionStore } from './session.store'
import { SideChatController, sideChatDefaults } from '~/lib/sidechat/controller'

/** Creates a side chat controller with the current session's model defaults. */
export const useSideChatStore = defineStore('sideChat', () => {
  const session = useSessionStore()
  function create(id: string) {
    const api = session.transport?.sideChats()
    if (!api) return
    return new SideChatController(
      api,
      id,
      () => sideChatDefaults(session.sessions[id]?.meta.model ?? '', session.effort[id], session.models),
      () => session.models
    )
  }
  return { create }
})
