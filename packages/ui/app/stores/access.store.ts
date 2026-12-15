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
  const state: { access?: Promise<void>, roles?: Promise<void> } = {}
  const capabilities = shallowRef<string[]>([])
  const loaded = shallowRef<boolean>(false)
  const roles = shallowRef<RoleView[]>(ROLE_BUILTINS)
  const rolesLoaded = shallowRef<boolean>(false)

  const methods = {
    can: (capability: string) => capabilities.value.includes(capability),
    async readAccess() {
      const source = session.transport
      if (!source) return
      let next: string[]
      try {
        next = (await source.enterprise().access()).capabilities
      } catch {
        if (session.transport !== source) return
        let admin: boolean
        try {
          admin = await source.users().isAdmin()
        } catch {
          admin = session.account.role === 'admin'
        }
        next = admin ? ['users.read', 'users.write', 'sign_in.read', 'sign_in.write'] : []
      }
      if (session.transport !== source) return
      capabilities.value = next
      loaded.value = true
    },
    async readRoles() {
      const source = session.transport
      if (!source) return
      let next: RoleView[]
      try {
        next = await source.enterprise().listRoles()
      } catch {
        next = ROLE_BUILTINS
      }
      if (session.transport !== source) return
      roles.value = next.length ? next : ROLE_BUILTINS
      rolesLoaded.value = true
    },
    async load({ force = false } = {}) {
      if (loaded.value && !force) return
      const pending = state.access ??= methods.readAccess()
      try {
        await pending
      } finally {
        if (state.access === pending) state.access = undefined
      }
    },
    async loadRoles({ force = false } = {}) {
      if (rolesLoaded.value && !force) return
      const pending = state.roles ??= methods.readRoles()
      try {
        await pending
      } finally {
        if (state.roles === pending) state.roles = undefined
      }
    }
  }

  watch(() => session.transport, () => {
    state.access = undefined
    state.roles = undefined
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
    loadRoles: methods.loadRoles
  }
})
