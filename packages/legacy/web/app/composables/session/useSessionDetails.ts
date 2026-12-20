import { computed, onScopeDispose, ref, watch } from 'vue'
import { errorText } from '~/lib/error'
import { resolveSessionActivity, resolveSessionOutputs } from '~/lib/session/details'
import type { SessionState } from '~/lib/session/types'
import { useConnectionStore } from '~/stores/connection.store'
import { tt } from '~~/modules/locales/runtime'

/**
 * @param session Session displayed in the details pane.
 * @returns Session summaries, pull request availability and independently locked controls.
 */
export function useSessionDetails(session: () => SessionState) {
  const store = useSessionStore()
  const vcs = useVcsStore()
  const connection = useConnectionStore()
  const toast = useToast()
  const meta = computed(() => session().meta)
  const outputs = computed<string[]>(() => resolveSessionOutputs(session()))
  const activity = computed(() => resolveSessionActivity(session()))
  const showAutoFix = computed<boolean>(() => !meta.value.noFolder && !meta.value.remote && meta.value.engine === 'harness')

  const pending = ref<Set<'relay' | 'monitor'>>(new Set())
  function retire() {
    pending.value = new Set()
  }
  watch([() => meta.value.id, () => connection.version], retire, { flush: 'sync' })
  onScopeDispose(retire)

  const switches = computed(() => {
    const { relayAvailable, remote, relayReason, deviceName, relayEnabled, pullRequest } = meta.value
    const reason = remote
      ? tt('Switched on {0}', [deviceName || tt('the session host')])
      : relayReason || tt('Remote control is not available')
    return [
      {
        key: 'relay', icon: 'relay', label: tt('Remote control'), value: relayEnabled,
        title: tt('Follow and answer this session from your phone or the web'),
        locked: remote || !relayAvailable ? reason : '',
        failure: (on: boolean) => on ? tt('Could not turn on remote control') : tt('Could not turn off remote control'),
        save: store.setSessionRelay
      },
      {
        key: 'monitor', icon: 'pull-request', label: tt('Auto-fix'), value: pullRequest?.monitoring ?? false,
        title: tt('Watch this session\'s pull request: a CI failure, a conflict or a new comment wakes the session'),
        locked: '',
        failure: (on: boolean) => on ? tt('Could not turn on auto-fix') : tt('Could not turn off auto-fix'),
        save: vcs.setPrMonitor
      }
    ] as const
  })
  const controls = computed(() => switches.value.filter(item => item.key === 'relay' || showAutoFix.value))

  async function update(control: typeof controls.value[number], on: boolean) {
    const active = pending.value
    if (control.locked || active.has(control.key)) return
    active.add(control.key)
    try {
      await control.save(meta.value.id, on)
    } catch (cause) {
      if (active === pending.value) toast.add({ title: control.failure(on), description: errorText(cause), color: 'error' })
    } finally {
      active.delete(control.key)
    }
  }

  return { outputs, activity, showAutoFix, controls, pending, update }
}
