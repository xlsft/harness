import { computed, ref } from 'vue'
import type { RoleMapping, ScimState } from '~/lib/enterprise/types'
import { useActionConfirmation } from './useActionConfirmation'
import { copyRoleMappings, useIdentitySettings } from './useIdentitySettings'

/**
 * Edit ordered provisioning rules and reveal each new token once.
 * @returns Directory data, editable fields, token confirmation and submission state.
 */
export function useScimForm() {
  const enterprise = useEnterpriseStore()
  const state = ref<ScimState>()
  const mappings = ref<RoleMapping[]>([])
  const name = ref<string>('')
  const revealed = ref<{ name: string, value: string }>()
  const { writable, error, run, useSubmission } = useIdentitySettings(load)
  const { confirming, confirmAction } = useActionConfirmation()

  let revision = 0
  const accepted = ref(mappings.value)
  const dirty = computed(() => mappings.value !== accepted.value)

  async function load() {
    const current = ++revision
    const before = accepted.value
    const directory = await enterprise.getScim()
    if (current !== revision) return
    state.value = directory
    if (mappings.value !== before || accepted.value !== before || saving.value) return
    mappings.value = copyRoleMappings(directory.roleMappings)
    accepted.value = mappings.value
  }

  const { submit: create, pending: creating } = useSubmission(async () => {
    const submitted = name.value
    const { token, value } = await enterprise.createScimToken(submitted)
    revealed.value = { name: token.name, value }
    if (name.value === submitted) name.value = ''
    await load()
  })

  async function revoke(id: string) {
    if (!confirmAction(id)) return
    if (await run(() => enterprise.revokeScimToken({ id }))) await run(load)
  }

  const { submit: saveMappings, pending: saving } = useSubmission(async () => {
    const submitted = mappings.value
    const saved = await enterprise.setScimMappings(copyRoleMappings(submitted))
    if (mappings.value !== submitted) return
    mappings.value = copyRoleMappings(saved)
    accepted.value = mappings.value
  })

  return {
    state, mappings, dirty, name, revealed, writable, error, confirming,
    create, creating, revoke, saveMappings, saving
  }
}
