import { computed } from 'vue'
import { paneActions, type PaneName } from '~/lib/panes/registry'
import type { SessionState } from '~/lib/session/types'
import { keepAwakeAvailable } from '~/utils/keepAwake'
import { isDesktop } from '~~/modules/platform/desktop'

/**
 * Bind workspace actions and device controls to the current session.
 * @param select Close the menu after opening a pane or recording picker.
 * @returns Visible tool entries, selection state and actions for the active session.
 */
export function useComposerTools(select: () => void) {
  const { isOpen, togglePane } = usePanes()
  const store = useSessionStore()
  const device = useDeviceStore()
  const picker = useDemoRecordingPicker()

  const methods = {
    choose(pane: PaneName) {
      togglePane(pane)
      select()
    },
    recordDemo() {
      if (store.currentId) picker.open(store.currentId)
      select()
    },
    toggleAwake() {
      // Wait for the client's update before changing the check mark.
      if (store.currentId) store.quietly(store.setKeepAwake(store.currentId, !current.value?.meta.keepAwake))
    }
  }

  const current = computed<SessionState | undefined>(() => store.sessions[store.currentId])
  const local = computed<boolean>(() => !!current.value && !current.value.meta.remote)
  const items = computed<ReturnType<typeof paneActions>>(() => paneActions('tool', local.value, current.value?.meta.unsupported))
  const canRecord = computed<boolean>(() => local.value && device.canRecord && !current.value?.demoRecording?.recording)
  const showAwake = computed<boolean>(() => !!current.value && keepAwakeAvailable(current.value.meta, {
    desktop: isDesktop(),
    controlling: !!store.remoteControl[store.currentId]
  }))
  const awake = computed<boolean | undefined>(() => current.value?.meta.keepAwake)

  return { items, canRecord, showAwake, awake, isOpen, methods }
}
