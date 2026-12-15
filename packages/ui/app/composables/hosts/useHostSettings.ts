import { computed, ref } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useActionConfirmation } from '~/composables/settings/useActionConfirmation'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import { useAccess } from '~/composables/users/useAccess'
import type { HostChanges, NewHost } from '~/lib/hosts/types'
import { useHostsStore } from '~/stores/hosts.store'

/**
 * @param refresh Reload the directory after a successful machine mutation.
 * @returns Access flags, actions and the notice, token and confirmation for this section.
 */
export function useHostSettings(refresh: () => void | Promise<void>) {
  const hosts = useHostsStore()
  const access = useAccess()
  const { error, run } = useSettingsAction()
  const { confirming, confirmAction } = useActionConfirmation()
  const registration = useSubmissionLock()
  const token = ref<string>('')

  async function change(action: () => Promise<unknown>, saved?: () => void) {
    if (!await run(action)) return
    saved?.()
    await refresh()
  }

  const methods = {
    loadAccess: access.load,
    create(input: NewHost, reset: () => void) {
      return registration.run(() => change(async () => {
        token.value = (await hosts.create(input)).deviceToken
        reset()
      }))
    },
    update: (id: string, changes: HostChanges, saved?: () => void) => change(() => hosts.update(id, changes), saved),
    setLimit(id: string, key: 'maxSessions' | 'maxSessionsPerUser', value: string) {
      return methods.update(id, { [key]: Number(value) || 0 })
    },
    remove(id: string) {
      if (confirmAction(id)) return change(() => hosts.remove(id))
    },
    setAway: (id: string) => change(() => hosts.setAway(id)),
    cancel: (id: string) => change(() => hosts.cancel(id))
  }
  const canAll = computed<boolean>(() => access.can('hosts.read'))
  const canWrite = computed<boolean>(() => access.can('hosts.write'))
  return { error, run, creating: registration.pending, confirming, token, canAll, canWrite, ...methods }
}
