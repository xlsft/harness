import { ref } from 'vue'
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

  async function load() {
    state.value = await enterprise.getScim()
    mappings.value = copyRoleMappings(state.value.roleMappings)
  }

  const { submit: create, pending: creating } = useSubmission(async () => {
    const { token, value } = await enterprise.createScimToken(name.value)
    revealed.value = { name: token.name, value }
    name.value = ''
    await load()
  })

  async function revoke(id: string) {
    if (!confirmAction(id)) return
    if (await run(() => enterprise.revokeScimToken(id))) await run(load)
  }

  const { submit: saveMappings, pending: saving } = useSubmission(async () => {
    const saved = await enterprise.setScimMappings(copyRoleMappings(mappings.value))
    mappings.value = copyRoleMappings(saved)
  })

  return {
    state, mappings, name, revealed, writable, error, confirming,
    create, creating, revoke, saveMappings, saving
  }
}
