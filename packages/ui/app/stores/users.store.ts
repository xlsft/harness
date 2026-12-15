import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'
import type { UsersApi } from '~/lib/users/types'

/** Provides users operations for the active session connection. */
export const useUsersStore = defineStore('users', () => {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)

  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport
  }

  const methods = {
    create: (...args: Parameters<UsersApi['create']>) => client().users().create(...args),
    getLdap: (...args: Parameters<UsersApi['getLdap']>) => client().users().getLdap(...args),
    isAdmin: (...args: Parameters<UsersApi['isAdmin']>) => client().users().isAdmin(...args),
    list: (...args: Parameters<UsersApi['list']>) => client().users().list(...args),
    providers: (...args: Parameters<UsersApi['providers']>) => client().users().providers(...args),
    async readConnections(userId: string) {
      const users = client().users()
      const [sessions, providers] = await Promise.all([users.sessions(userId), users.providers(userId)])
      return { sessions, providers }
    },
    remove: (...args: Parameters<UsersApi['remove']>) => client().users().remove(...args),
    removeProvider: (...args: Parameters<UsersApi['removeProvider']>) => client().users().removeProvider(...args),
    resetPassword: (...args: Parameters<UsersApi['resetPassword']>) => client().users().resetPassword(...args),
    revokeSessions: (...args: Parameters<UsersApi['revokeSessions']>) => client().users().revokeSessions(...args),
    sessions: (...args: Parameters<UsersApi['sessions']>) => client().users().sessions(...args),
    setDisabled: (...args: Parameters<UsersApi['setDisabled']>) => client().users().setDisabled(...args),
    setLdap: (...args: Parameters<UsersApi['setLdap']>) => client().users().setLdap(...args),
    setRole: (...args: Parameters<UsersApi['setRole']>) => client().users().setRole(...args),
    testLdap: (...args: Parameters<UsersApi['testLdap']>) => client().users().testLdap(...args),
    testLdapUser: (...args: Parameters<UsersApi['testLdapUser']>) => client().users().testLdapUser(...args),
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
