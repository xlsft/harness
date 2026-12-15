import { computed, onMounted, ref } from 'vue'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import { useSettingsAction } from './useSettingsAction'

/**
 * @param read Refresh the active sign-in section from its domain store.
 * @returns Shared role access and notices, with a separate submission lock for each form.
 */
export function useIdentitySettings(read: () => Promise<void>) {
  const access = useAccess()
  const roles = useRoles()
  const { error, run } = useSettingsAction()
  const loading = ref<boolean>(true)
  const writable = computed<boolean>(() => access.can('sign_in.write'))

  function useSubmission(action: () => Promise<void>) {
    return useFormSubmission(async () => {
      if (!loading.value && writable.value) await run(action)
    })
  }

  onMounted(async () => {
    void roles.load()
    await run(read)
    loading.value = false
  })

  return { roles, writable, error, run, loading, useSubmission }
}
