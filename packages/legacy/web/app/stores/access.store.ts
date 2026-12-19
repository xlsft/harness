import { Code, ConnectError } from '@connectrpc/connect'
import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import { useSessionStore } from './session.store'
import type { RoleView } from '~/lib/enterprise/types'
import { ROLE_HINT, ROLE_LABEL } from '~/lib/enterprise/types'

const ROLE_BUILTINS: RoleView[] = (['user', 'admin', 'auditor', 'billing'] as const).map(id => ({
  id,
  name: ROLE_LABEL[id]!,
  description: ROLE_HINT[id]!,
  builtin: true,
  editable: false,
  permissions: [],
  memberCount: 0
}))

/** Caches directory permissions and roles only for the current server connection. */
export const useAccessStore = defineStore('access', () => {
  const session = useSessionStore()
  let reads: { access?: Promise<void>, roles?: Promise<RoleView[]> } = {}
  const capabilities = shallowRef<string[]>([])
  const loaded = shallowRef<boolean>(false)
  const roles = shallowRef<RoleView[]>(ROLE_BUILTINS)
  const rolesLoaded = shallowRef<boolean>(false)

  const methods = {
    can: (capability: string) => capabilities.value.includes(capability),
    async readAccess() {
      const current = reads
      const source = session.transport
      if (!source) return
      let next: string[]
      try {
        next = (await source.enterprise().access()).capabilities
      } catch (cause) {
        if (current !== reads) return
        // Only a missing discovery method identifies a legacy server.
        capabilities.value = []
        loaded.value = false
        if (ConnectError.from(cause).code !== Code.Unimplemented) return
        try {
          const admin = await source.users().isAdmin()
          next = admin ? ['users.read', 'users.write', 'sign_in.read', 'sign_in.write'] : []
        } catch {
          // Leave discovery uncached. The next load can retry without stale grants.
          return
        }
      }
      if (current !== reads) return
      capabilities.value = next
      loaded.value = true
    },
    // The editor needs real rows and errors. A mutation must supersede any pre-edit read.
    async refreshRoles() {
      const source = session.transport
      if (!source) return
      const pending = reads.roles = source.enterprise().listRoles()
      try {
        const next = await pending
        if (pending !== reads.roles) return
        roles.value = next.length ? next : ROLE_BUILTINS
        return next
      } catch (cause) {
        if (pending !== reads.roles) return
        roles.value = ROLE_BUILTINS
        throw cause
      } finally {
        if (pending === reads.roles) {
          reads.roles = undefined
          rolesLoaded.value = true
        }
      }
    },
    async load({ force = false } = {}) {
      if (loaded.value && !force) return
      const current = reads
      return current.access ??= methods.readAccess().finally(() => {
        current.access = undefined
      })
    },
    async loadRoles({ force = false } = {}) {
      if (rolesLoaded.value && !force) return
      try {
        await (reads.roles ?? methods.refreshRoles())
      } catch {
        // Pickers can still offer the built-ins installed by refreshRoles on older servers.
        return
      }
    }
  }

  watch(() => session.transport, () => {
    // A reconnect can reuse the same transport. Retire the requests as a group.
    reads = {}
    capabilities.value = []
    loaded.value = false
    roles.value = ROLE_BUILTINS
    rolesLoaded.value = false
  }, { flush: 'sync' })

  return {
    capabilities: capabilities as Readonly<typeof capabilities>,
    loaded: loaded as Readonly<typeof loaded>,
    roles: roles as Readonly<typeof roles>,
    rolesLoaded: rolesLoaded as Readonly<typeof rolesLoaded>,
    can: methods.can,
    load: methods.load,
    loadRoles: methods.loadRoles,
    refreshRoles: methods.refreshRoles
  }
})
