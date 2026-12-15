import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'
import type { UsersApi } from '~/lib/users/types'

/** Provides users operations for the active session connection. */
export const useUsersStore = defineStore('users', () => {
  const { session, client, connected } = useSessionClient()

  const methods = {
    ...bindOperations(() => client().users(), [
      'list', 'create', 'remove', 'isAdmin', 'setRole', 'setDisabled', 'resetPassword',
      'providers', 'removeProvider', 'sessions', 'revokeSessions',
      'getLdap', 'setLdap', 'testLdap', 'testLdapUser'
    ]),
    async readConnections(userId: string) {
      const users = client().users()
      const [sessions, providers] = await Promise.all([users.sessions(userId), users.providers(userId)])
      return { sessions, providers }
    },
    async loadModePolicy() {
      const source = client()
      const disabled = await source.users().getModePolicy()
      if (source === session.transport) session.disabledModes = disabled
    },
    async saveModePolicy(next: Parameters<UsersApi['setModePolicy']>[0]) {
      const source = client()
      const previous = session.disabledModes
      session.disabledModes = next
      try {
        const saved = await source.users().setModePolicy(next)
        if (source === session.transport) session.disabledModes = saved
      } catch (error) {
        if (source === session.transport) session.disabledModes = previous
        throw error
      }
    }
  }

  return { connected, ...methods }
})
