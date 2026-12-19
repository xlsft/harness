import { useRecoveryStore, canRetry } from '~/stores/recovery.store'
import { tt } from '~~/modules/locales/runtime'
import { computed, proxyRefs, ref, shallowRef } from 'vue'
import { usePreferenceSwitch } from './usePreferenceFields'
import { useSettingsRead } from './useSettingsRead'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useDeviceStore } from '~/stores/device.store'
import { useSessionStore } from '~/stores/session.store'
import type { ConfiguredHookVM } from '~~/modules/rpc/runtime/types'

/** @returns The account switch, hook list and device trust actions scoped to one connection. */
export function useHookSettings() {
  const device = useDeviceStore()
  const recovery = useRecoveryStore()
  const session = useSessionStore()
  const cwd = computed<string | undefined>(() => session.current?.meta.cwd)

  const sessionId = computed<string | undefined>(() => session.current?.meta.id)
  const scope = computed(() => ({ sessionId: sessionId.value, cwd: cwd.value }))
  const settings = useSettingsRead(async (current) => {
    const hooks = shallowRef<ConfiguredHookVM[]>([])
    const trusting = ref<Set<string>>(new Set())
    const lock = useSubmissionLock()
    let revision = 0

    async function refresh() {
      if (!current()) return
      const request = ++revision
      const rows = await device.listHooks(scope.value)
      if (current() && request === revision) hooks.value = rows
    }

    async function refreshAfterSave() {
      try {
        await refresh()
      } catch (cause) {
        if (!current()) return
        if (!canRetry(cause)) throw cause
        const original = scope.value
        const retried = await recovery.offer(cause, {
          title: tt('Refresh hooks?'),
          explanation: tt('Your change was saved. Try loading the hook list again?'),
          current: () => current() && scope.value === original,
          perform: refresh
        })
        if (!retried && current()) throw cause
      }
    }

    const preference = usePreferenceSwitch('hooksEnabled', refreshAfterSave)
    await preference.read()
    await refresh()

    function setEnabled(value: boolean) {
      if (current()) return lock.run(() => preference.setEnabled(value))
    }

    async function trust({ trustHash }: ConfiguredHookVM) {
      if (!current() || !trustHash || trusting.value.has(trustHash)) return
      trusting.value.add(trustHash)
      try {
        await preference.run(() => device.setHooksTrust(trustHash, true))
      } finally {
        trusting.value.delete(trustHash)
      }
    }

    return proxyRefs({ hooks, trusting, trust, setEnabled, pending: lock.pending, enabled: preference.enabled, error: preference.error })
  }, undefined, scope)

  return { ...settings, cwd }
}
