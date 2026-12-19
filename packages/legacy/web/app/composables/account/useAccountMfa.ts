import { computed, ref, shallowRef } from 'vue'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import type { StartMfaEnrollmentResponse, GetMfaStatusResponse } from '~/gen/harness/auth/v1/mfa_pb'
import { useAccountConnection } from './useAccountConnection'

type Management = 'disable' | 'regenerate'
type Action = { kind: 'enroll', enrollment: StartMfaEnrollmentResponse } | { kind: Management }

/**
 * Keep authenticator setup, verification and one-time recovery codes on the current connection.
 * @returns The selected code form, status and commands sharing the connection's submission lock.
 */
export function useAccountMfa() {
  const enterprise = useEnterpriseStore()
  const status = shallowRef<GetMfaStatusResponse>()
  const action = shallowRef<Action>()
  const enrollment = computed<StartMfaEnrollmentResponse | undefined>(() => action.value?.kind === 'enroll' ? action.value.enrollment : undefined)
  const recovery = shallowRef<string[]>([])
  const code = ref<string>('')
  const form = shallowRef<ReturnType<typeof useFormSubmission>>()
  const pending = computed<boolean>(() => !!form.value?.pending.value)
  const error = computed<string | undefined>(() => form.value?.error.value)

  async function load() {
    const owner = form.value
    const next = await enterprise.getMfaStatus({})
    if (owner === form.value) status.value = next
  }

  function start() {
    const owner = form.value
    if (!owner || status.value?.enabled !== false || action.value) return
    return owner.run(async () => {
      const next = await enterprise.startMfaEnrollment({})
      if (owner !== form.value) return
      action.value = { kind: 'enroll', enrollment: next }
      code.value = ''
    })
  }

  function select(kind?: Management) {
    if (pending.value) return
    if (kind && (!status.value?.enabled || (kind === 'disable' && status.value.required))) return
    code.value = ''
    recovery.value = []
    action.value = kind && action.value?.kind !== kind ? { kind } : undefined
  }

  async function verify() {
    const owner = form.value
    const kind = action.value?.kind
    if (!owner || !kind) return
    const value = code.value.trim()
    let codes: string[] | undefined
    if (kind === 'enroll') codes = (await enterprise.confirmMfaEnrollment({ code: value })).recoveryCodes
    else if (kind === 'regenerate') codes = (await enterprise.regenerateRecoveryCodes({ code: value })).recoveryCodes
    else await enterprise.disableMfa({ code: value })
    if (owner !== form.value) return
    recovery.value = codes ?? []
    code.value = ''
    action.value = undefined
    await load()
  }

  useAccountConnection(() => {
    form.value = useFormSubmission(verify)
    void form.value.run(load)
  }, () => {
    form.value = undefined
    status.value = undefined
    action.value = undefined
    recovery.value = []
    code.value = ''
  })

  return { status, action, enrollment, recovery, code, pending, error, start, select, submit: () => form.value?.submit() }
}
