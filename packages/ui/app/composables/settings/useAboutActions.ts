import { ref, watch } from 'vue'
import { useCopyText } from '~/composables/platform/useCopyText'
import { isDesktop, openExternal, openWithDefaultApp } from '~~/modules/platform/desktop'
import { useSettingsAction } from './useSettingsAction'

const COPY_FEEDBACK_MS = 1500

/**
 * @returns About links, independent copy feedback and one error notice for device diagnostics.
 */
export function useAboutActions() {
  const device = useDeviceStore()
  const copyText = useCopyText()
  const { run, error } = useSettingsAction()

  const copied = ref<boolean>(false)
  const diagCopied = ref<boolean>(false)
  for (const feedback of [copied, diagCopied]) {
    watch(feedback, (shown, _, onCleanup) => {
      if (!shown) return
      const timer = setTimeout(() => (feedback.value = false), COPY_FEEDBACK_MS)
      onCleanup(() => clearTimeout(timer))
    })
  }

  const methods = {
    async copyCommands(commands: string) {
      copied.value = false
      copied.value = await copyText(commands)
    },
    diagnostics(action: 'copy' | 'logs') {
      error.value = ''
      if (action === 'copy') diagCopied.value = false
      return run(async () => {
        const report = await device.getDiagnostics()
        if (action === 'logs') return openWithDefaultApp(report.logsDir)
        diagCopied.value = await copyText(report.text)
      })
    }
  }

  return { desktop: isDesktop(), openExternal, copied, diagCopied, diagError: error, ...methods }
}
