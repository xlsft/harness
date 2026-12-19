import { useAppUpdate } from '~/composables/platform/useAppUpdate'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import { isNewer } from '~/lib/releases'
import { logout, type DesktopUpgrade } from '~~/modules/platform/desktop'

/**
 * @param upgrade Required release and account state reported by the desktop client.
 * @param disconnected Return to sign-in after leaving the incompatible server.
 * @returns Serialized update and disconnect actions and their feedback.
 */
export function useDesktopUpgrade(upgrade: DesktopUpgrade, disconnected: () => void) {
  const update = useAppUpdate()
  const { submit, run, pending, error } = useFormSubmission(async () => {
    if (update.phase.value === 'installed') return update.restart()
    await update.check()
    if (update.phase.value !== 'available' || isNewer(upgrade.minimum, update.version.value)) {
      throw new Error(update.unavailable.value || tt('No compatible update is available on this channel.'))
    }
    await update.install()
  })

  function disconnect() {
    return run(async () => {
      if (upgrade.saved) await logout()
      disconnected()
    })
  }
  return { update, submit, disconnect, pending, error }
}
