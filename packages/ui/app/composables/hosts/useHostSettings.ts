import { computed, ref, type Ref } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useActionConfirmation } from '~/composables/settings/useActionConfirmation'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import { useAccess } from '~/composables/users/useAccess'
import { runnerConfigFromForm, type HostChanges, type NewHost, type RunnerConfigForm } from '~/lib/hosts/types'
import { useHostsStore } from '~/stores/hosts.store'

/**
 * @param refresh Reload the directory after a successful machine mutation.
 * @param runner Optional configuration for a cloud runner instead of a regular host.
 * @returns Access flags, actions and the notice, token and confirmation for this section.
 */
export function useHostSettings(refresh: () => void | Promise<void>, runner?: Ref<RunnerConfigForm>) {
  const hosts = useHostsStore()
  const access = useAccess()
  const { error, run } = useSettingsAction()
  const { confirming, confirmAction } = useActionConfirmation()
  const registration = useSubmissionLock()
  const token = ref<string>('')
  const adding = ref<boolean>(false)
  const draft = ref({ name: '', team: false, groupId: '', maxSessions: runner ? '8' : '4', maxSessionsPerUser: '0' })
  const canAdd = computed<boolean>(() => !registration.pending.value && (!draft.value.team || !!draft.value.groupId))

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
    addMachine() {
      const { name, team, groupId, maxSessions, maxSessionsPerUser } = draft.value
      if (!canAdd.value || !name.trim()) return
      return methods.create({
        name, team, groupId,
        maxSessions: Number(maxSessions) || 0,
        maxSessionsPerUser: Number(maxSessionsPerUser) || 0,
        allowedRepositories: [],
        ...(runner && { runner: runnerConfigFromForm(runner.value) })
      }, () => {
        if (draft.value.name !== name) return
        draft.value.name = ''
        if (runner) adding.value = false
      })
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
  return { adding, draft, canAdd, error, run, creating: registration.pending, confirming, token, canAll, canWrite, ...methods }
}
