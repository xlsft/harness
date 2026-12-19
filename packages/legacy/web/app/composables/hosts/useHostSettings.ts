import { computed, getCurrentScope, ref, shallowRef, watch, type Ref } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useActionConfirmation } from '~/composables/settings/useActionConfirmation'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import { useAccess } from '~/composables/users/useAccess'
import { runnerConfigFromForm, type HostChanges, type NewHost, type RunnerConfigForm } from '~/lib/hosts/types'
import { useConnectionStore } from '~/stores/connection.store'
import { canRetry } from '~/stores/recovery.store'
import { tt } from '~~/modules/locales/runtime'
import { useHostsStore } from '~/stores/hosts.store'

/**
 * @param refresh Reload the directory after a successful machine mutation.
 * @param runner Optional configuration for a cloud runner instead of a regular host.
 * @returns Access flags, actions and the notice, token and confirmation for this section.
 */
export function useHostSettings(refresh: () => void | Promise<void>, runner?: Ref<RunnerConfigForm>) {
  const hosts = useHostsStore()
  const access = useAccess()
  const connection = useConnectionStore()
  const scope = getCurrentScope()
  const actions = shallowRef(useSettingsAction())
  const error = computed<string>(() => actions.value.error.value)
  const { confirming, confirmAction } = useActionConfirmation()
  const registration = shallowRef(useSubmissionLock())
  const creating = computed<boolean>(() => registration.value.pending.value)
  const token = ref<string>('')
  const adding = ref<boolean>(false)
  const draft = ref({ name: '', team: false, groupId: '', maxSessions: runner ? '8' : '4', maxSessionsPerUser: '0' })
  const canAdd = computed<boolean>(() => !creating.value && (!draft.value.team || !!draft.value.groupId))

  function current(version: number) {
    return scope?.active !== false && version === connection.version
  }

  function run(action: () => Promise<unknown>) {
    return actions.value.run(action)
  }

  async function change(action: (version: number) => Promise<unknown>, saved?: () => void) {
    const version = connection.version
    if (!await run(() => action(version)) || !current(version)) return
    saved?.()
    await refresh()
  }

  const methods = {
    loadAccess: access.load,
    create(input: NewHost, reset: () => void) {
      return registration.value.run(() => change(async (version) => {
        let result
        try {
          result = await hosts.create(input)
        } catch (cause) {
          if (!current(version) || !canRetry(cause)) throw cause
          await refresh()
          throw new Error(tt('Registration was not confirmed. Check the machine list before retrying. If a new entry was created without a token, remove that entry before registering again.'), { cause })
        }
        if (!current(version)) return
        token.value = result.deviceToken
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
        adding.value = false
      })
    },
    update: (id: string, changes: HostChanges, saved?: () => void) => change(() => hosts.update(id, changes), saved),
    setLimit(id: string, key: 'maxSessions' | 'maxSessionsPerUser', value: string) {
      return methods.update(id, { [key]: Number(value) || 0 })
    },
    remove(id: string) {
      if (confirmAction(id)) return change(() => hosts.deleteAgentHost({ id }))
    },
    setAway: (hostId: string) => change(() => hosts.setAwayHost({ hostId })),
    cancel: (id: string) => change(() => hosts.cancel(id))
  }
  const canAll = computed<boolean>(() => access.can('hosts.read'))
  const canWrite = computed<boolean>(() => access.can('hosts.write'))

  watch(() => connection.version, () => {
    actions.value = useSettingsAction()
    registration.value = useSubmissionLock()
    confirming.value = ''
    token.value = ''
    draft.value.team = false
    draft.value.groupId = ''
  }, { flush: 'sync' })

  return { adding, draft, canAdd, error, run, creating, confirming, token, canAll, canWrite, ...methods }
}
