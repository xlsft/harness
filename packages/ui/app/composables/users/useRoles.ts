import { storeToRefs } from 'pinia'
import { useAccessStore } from '~/stores/access.store'
import { ROLE_HINT, ROLE_LABEL } from '~/lib/enterprise/types'

/** Supplies role names and options for settings screens using the same directory. */
export function useRoles() {
  const access = useAccessStore()
  const { roles, rolesLoaded: loaded } = storeToRefs(access)
  const load = (force = false) => access.loadRoles({ force })
  const label = (id: string) => roles.value.find(r => r.id === id)?.name || ROLE_LABEL[id] || id
  const hint = (id: string) => roles.value.find(r => r.id === id)?.description || ROLE_HINT[id] || ''
  const options = computed(() => roles.value.map(r => ({ value: r.id, label: r.name || r.id, hint: r.description || undefined })))

  return { roles, load, refresh: access.refreshRoles, label, hint, options, loaded }
}
