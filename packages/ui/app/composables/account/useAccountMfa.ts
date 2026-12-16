import { computed, ref, shallowRef, watch } from 'vue'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import type { MfaEnrollment, MfaStatus } from '~/lib/enterprise/types'
import { useConnectionStore } from '~/stores/connection.store'

type Management = 'disable' | 'regenerate'
type Action = { kind: 'enroll', enrollment: MfaEnrollment } | { kind: Management }

/**
 * Keep authenticator setup, verification and one-time recovery codes on the current connection.
 * @returns The selected code form, status and commands sharing the connection's submission lock.
 */
export function useAccountMfa() {
  const enterprise = useEnterpriseStore()
  const connection = useConnectionStore()
  const status = shallowRef<MfaStatus>()
  const action = shallowRef<Action>()
  const enrollment = computed<MfaEnrollment | undefined>(() => action.value?.kind === 'enroll' ? action.value.enrollment : undefined)
  const recovery = shallowRef<string[]>([])
  const code = ref<string>('')
  const form = shallowRef<ReturnType<typeof useFormSubmission>>()
  const pending = computed<boolean>(() => !!form.value?.pending.value)
  const error = computed<string | undefined>(() => form.value?.error.value)

  async function load() {
    const owner = form.value
    const next = await enterprise.mfaStatus()
    if (owner === form.value) status.value = next
  }

  function start() {
    const owner = form.value
    if (!owner || status.value?.enabled !== false || action.value) return
    return owner.run(async () => {
      const next = await enterprise.startMfa()
      if (owner !== form.value) return
      action.value = { kind: 'enroll', enrollment: next }
      code.value = ''
    })
  }

  function select(kind?: Management) {
    if (pending.value) return
    if (kind && (!status.value?.enabled || (kind === 'disable' && status.value.required))) return
    action.value = kind && action.value?.kind !== kind ? { kind } : undefined
  }

  async function verify() {
    const owner = form.value
    const kind = action.value?.kind
    if (!owner || !kind) return
    const value = code.value.trim()
    let codes: string[] | undefined
    if (kind === 'enroll') codes = await enterprise.confirmMfa(value)
    else if (kind === 'regenerate') codes = await enterprise.regenerateRecoveryCodes(value)
    else await enterprise.disableMfa(value)
    if (owner !== form.value) return
    if (codes) recovery.value = codes
    code.value = ''
    action.value = undefined
    await load()
  }

  watch(() => connection.version, (version, _, cleanup) => {
    if (!version) return
    form.value = useFormSubmission(verify)
    cleanup(() => {
      form.value = undefined
      status.value = undefined
      action.value = undefined
      recovery.value = []
      code.value = ''
    })
    void form.value.run(load)
  }, { immediate: true, flush: 'sync' })

  return { status, action, enrollment, recovery, code, pending, error, start, select, submit: () => form.value?.submit() }
}
