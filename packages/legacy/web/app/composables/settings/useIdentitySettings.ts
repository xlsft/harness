import { computed, onMounted, ref } from 'vue'
import type { RoleMapping } from '~/lib/enterprise/types'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useSettingsAction } from './useSettingsAction'

/**
 * @param mappings Ordered role rules from a server response or editable form.
 * @returns Independent rows for the next edit or outbound request.
 */
export function copyRoleMappings(mappings: readonly RoleMapping[]): RoleMapping[] {
  return mappings.map(rule => ({ ...rule }))
}

/**
 * @param read Refresh the active sign-in section from its domain store.
 * @returns Shared role access and notices, with a separate submission lock for each form.
 */
export function useIdentitySettings(read: () => Promise<void>) {
  const access = useAccess()
  const roles = useRoles()
  const { error, run } = useSettingsAction()
  const status = ref<'loading' | 'loaded' | 'failed'>('loading')
  const loading = computed<boolean>(() => status.value === 'loading')
  const loaded = computed<boolean>(() => status.value === 'loaded')
  const writable = computed<boolean>(() => access.can('sign_in.write'))

  function useAction<Args extends unknown[]>(action: (...args: Args) => Promise<unknown>) {
    const lock = useSubmissionLock()
    function submit(...args: Args) {
      if (loading.value || !writable.value) return
      return lock.run(() => action(...args))
    }
    return { submit, pending: lock.pending }
  }

  function useSubmission<Args extends unknown[]>(action: (...args: Args) => Promise<void>) {
    return useAction((...args: Args) => run(() => action(...args)))
  }

  onMounted(async () => {
    void roles.load()
    status.value = await run(read) ? 'loaded' : 'failed'
  })

  return { roles, writable, error, run, loading, loaded, useAction, useSubmission }
}
