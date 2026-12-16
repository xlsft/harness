import { useCopyFeedback } from '~/composables/platform/useCopyText'
import { isDesktop, openWithDefaultApp } from '~~/modules/platform/desktop'
import { useSettingsAction } from './useSettingsAction'

const COPY_FEEDBACK_MS = 1500

/**
 * @returns Independent copy feedback and one error notice for device diagnostics.
 */
export function useAboutActions() {
  const device = useDeviceStore()
  const { copied, copy: copyCommands } = useCopyFeedback(COPY_FEEDBACK_MS)
  const { copied: diagCopied, copy: copyReport } = useCopyFeedback(COPY_FEEDBACK_MS)
  const { run, error } = useSettingsAction()

  const methods = {
    copyCommands,
    diagnostics(action: 'copy' | 'logs') {
      error.value = ''
      if (action === 'copy') diagCopied.value = false
      return run(async () => {
        const report = await device.getDiagnostics()
        if (action === 'logs') return openWithDefaultApp(report.logsDir)
        await copyReport(report.text)
      })
    }
  }

  return { desktop: isDesktop(), copied, diagCopied, diagError: error, ...methods }
}
