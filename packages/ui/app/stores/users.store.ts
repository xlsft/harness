import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useConnectionStore } from './connection.store'
import { useSessionClient } from '~/lib/session/client'
import type { UsersApi } from '~/lib/users/types'

/** Provides users operations for the active session connection. */
export const useUsersStore = defineStore('users', () => {
  const { session, client, connected } = useSessionClient()
  const connection = useConnectionStore()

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
      const version = connection.version
      const source = client()
      const disabled = await source.users().getModePolicy()
      if (version === connection.version) session.disabledModes = disabled
    },
    async saveModePolicy(next: Parameters<UsersApi['setModePolicy']>[0]) {
      const version = connection.version
      const source = client()
      const previous = session.disabledModes
      session.disabledModes = next
      try {
        const saved = await source.users().setModePolicy(next)
        if (version === connection.version) session.disabledModes = saved
      } catch (error) {
        if (version === connection.version) session.disabledModes = previous
        throw error
      }
    }
  }

  return { connected, ...methods }
})
