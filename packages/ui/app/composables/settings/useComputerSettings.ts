import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import { isDesktop, openExternal, revealInFolder } from '~~/modules/platform/desktop'
import type { ComputerProfileVM, ComputerTierName } from '~/lib/session/types'
import type { ComputerUseAppVM, ComputerUseStatusVM } from '~~/modules/rpc/runtime/types'

/**
 * Coordinate profile writes, permission requests and focus refreshes for one device panel.
 * @returns Device status, custom profile choices and actions for the mounted editor.
 */
export function useComputerSettings() {
  const deviceStore = useDeviceStore()
  const { pending: saving, run: submit } = useSubmissionLock()
  const { error, run } = useSettingsAction()
  const status = ref<ComputerUseStatusVM>()
  const apps = ref<ComputerUseAppVM[]>([])
  let revision = 0
  let refreshPending = false

  function update(operation: () => Promise<ComputerUseStatusVM>) {
    const current = ++revision
    return run(async () => {
      const next = await operation()
      if (current === revision) status.value = next
    })
  }

  function load() {
    if (!deviceStore.connected) return
    // A focus read during a write can still see the previous profile.
    if (saving.value) {
      refreshPending = true
      return
    }
    void update(deviceStore.getComputerUseStatus)
  }

  function save(write: () => Promise<ComputerUseStatusVM>) {
    void submit(async () => {
      const saved = await update(write)
      if (saved && refreshPending) void update(deviceStore.getComputerUseStatus)
      refreshPending = false
    })
  }

  async function allow(p: { id: string, settingsUrl: string }) {
    const current = saving.value ? undefined : ++revision
    try {
      const next = await deviceStore.requestComputerUsePermission(p.id)
      if (current === revision) status.value = next
    } catch {
      // The user can still add the app by hand in System Settings.
    }
    await openExternal(p.settingsUrl)
  }

  function setEnabled(enabled: boolean) {
    save(() => deviceStore.setComputerUseEnabled(enabled))
  }

  function selectProfile(id: string) {
    save(() => deviceStore.setComputerUseProfile(id))
  }

  function revealApp() {
    if (status.value?.appPath) return revealInFolder(status.value.appPath)
  }

  function saveCustom(patch: Partial<ComputerProfileVM>) {
    const c = custom.value
    if (!c) return
    save(() => deviceStore.setComputerUseProfile('custom', { ...c, ...patch }))
  }

  function toggleLifted(id: string, on: boolean) {
    const lifted = custom.value?.lifted ?? []
    saveCustom({ lifted: on ? [...lifted, id] : lifted.filter(x => x !== id) })
  }

  function setAppTier(id: string, tier: ComputerTierName | null) {
    const list = (custom.value?.apps ?? []).filter(a => a.id !== id)
    saveCustom({ apps: tier ? [...list, { id, name: appName(id), tier }] : list })
  }

  function appName(id: string) {
    return apps.value.find(a => a.id === id)?.name || id
  }

  const active = computed(() => status.value?.activeProfileId ?? 'strict')
  const custom = computed(() => status.value?.profiles.find(p => p.id === 'custom') ?? null)
  const editing = computed(() => active.value === 'custom' && custom.value)

  const availableApps = computed<ComputerUseAppVM[]>(() => {
    const taken = new Set(custom.value?.apps.map(a => a.id))
    return apps.value.filter(a => !taken.has(a.id))
  })

  onMounted(() => {
    load()
    window.addEventListener('focus', load)
  })
  onBeforeUnmount(() => {
    revision++
    refreshPending = false
    window.removeEventListener('focus', load)
  })

  watch(editing, async (on) => {
    if (!on || apps.value.length || !deviceStore.connected) return
    await run(async () => {
      apps.value = await deviceStore.listComputerUseApps()
    })
  }, { immediate: true })

  return {
    desktop: isDesktop(), status, active, custom, editing, availableApps, saving, error,
    load, setEnabled, selectProfile, saveCustom, toggleLifted, setAppTier, appName, allow, revealApp
  }
}
