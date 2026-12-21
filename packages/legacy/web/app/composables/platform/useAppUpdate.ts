import { onScopeDispose } from 'vue'
import { usePreferencesStore } from '~/stores/preferences.store'
// The desktop app's own updates: looks at start and every few hours, stays quiet unless there is one, and only touches
// anything when the user says so. The update is downloaded and verified by the shell (src-tauri/src/update.rs); restarting
// stops whatever runs here, so it warns first and the user can keep working and restart later.
import { askConfirm, isDesktop, updateCheck, updateInstall, updateRestart } from '~~/modules/platform/desktop'
import { upgradeNotes } from '~/lib/releases'

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000

export type AppUpdatePhase = 'idle' | 'available' | 'installing' | 'installed'

export function useAppUpdate() {
  const phase = useState<AppUpdatePhase>('app-update-phase', () => 'idle')
  const version = useState('app-update-version', () => '')
  const notes = useState('app-update-notes', () => '')
  const current = useState('app-update-current', () => '')
  // Why this build can't update; empty when it can.
  const unavailable = useState('app-update-unavailable', () => '')
  const error = useState('app-update-error', () => '')
  // A newer release the organization's maximum version holds back ('' when none), and that maximum.
  const held = useState('app-update-held', () => ({ version: '', max: '' }))
  const { runningWork } = useRunningWork()
  const preferences = usePreferencesStore()

  /** Managed maximum and release channel as the client merged them. */
  async function updatePolicy() {
    try {
      const policy = (await preferences.read())?.managedPolicy
      return { maxVersion: policy?.maxClientVersion ?? '', releaseChannel: policy?.releaseChannel || 'stable' }
    } catch {
      return { maxVersion: '', releaseChannel: 'stable' }
    }
  }

  async function check() {
    // Once installed, the next start is what's left; a found update stays until it's acted on.
    if (!isDesktop() || phase.value === 'installing' || phase.value === 'installed') return
    try {
      const policy = await updatePolicy()
      const r = await updateCheck(policy.maxVersion, policy.releaseChannel)
      current.value = r.current
      unavailable.value = r.state === 'unavailable' ? r.reason : ''
      held.value = r.state === 'held' ? { version: r.version, max: r.max } : { version: '', max: '' }
      if (r.state === 'available') {
        version.value = r.version
        notes.value = r.notes
        phase.value = 'available'
        void loadReleaseNotes(r.current, r.version, r.notes)
      } else {
        phase.value = 'idle'
      }
    } catch {
      // Offline, or GitHub is having a moment: the next check will do.
    }
  }

  /** The release description people see and edit on GitHub; the signed metadata's notes stand when it can't be read. */
  async function loadReleaseNotes(installed: string, tag: string, fallback: string) {
    try {
      const body = await upgradeNotes(installed, tag, fallback)
      if (body && current.value === installed && version.value === tag && phase.value !== 'idle') notes.value = body
    } catch {
      // Offline, rate-limited, or a mirror without GitHub: keep the notes the update carried.
    }
  }

  async function restart() {
    const work = runningWork('Restarting stops them.')
    if (work && !(await askConfirm(work, 'Restart to update?', 'Restart'))) return
    await updateRestart()
  }

  /** Downloads and installs, then restarts unless work began meanwhile and the user would rather finish it. */
  async function install() {
    if (phase.value !== 'available') return
    const work = runningWork('They keep running while the update downloads; you decide when to restart.')
    if (work && !(await askConfirm(work, 'Download the update?', 'Download'))) return
    phase.value = 'installing'
    error.value = ''
    try {
      await updateInstall()
      phase.value = 'installed'
    } catch (e) {
      phase.value = 'available'
      error.value = e instanceof Error ? e.message : String(e)
      return
    }
    await restart()
  }

  return { phase, version, notes, current, unavailable, held, error, check, install, restart }
}

let started = false

/** Keep one periodic update check for the lifetime of the desktop root. */
export function startAppUpdateChecks() {
  if (started || !isDesktop()) return
  started = true
  const { check } = useAppUpdate()
  void check()
  const timer = setInterval(() => void check(), CHECK_EVERY_MS)
  onScopeDispose(() => {
    clearInterval(timer)
    started = false
  })
}
