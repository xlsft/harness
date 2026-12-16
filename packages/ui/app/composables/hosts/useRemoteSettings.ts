import { computed, onMounted, reactive, ref, shallowRef } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useRemoteFolders } from '~/composables/hosts/useRemoteFolders'
import { useChatActions } from '~/composables/settings/useChatBotForm'
import { useRemoteChat } from '~/composables/hosts/useRemoteChat'
import type { HostView } from '~/lib/hosts/types'
import { REMOTE_MODES, type MachineView } from '~/lib/remote/types'
import type { ChatDefaults } from '~~/modules/rpc/runtime/types'
import { tt } from '~~/modules/locales/runtime'

/**
 * Coordinate device policy and the synced destination without coupling either to bot edits.
 * @returns Remote controls, destination options and feedback for the submitted snapshot.
 */
export function useRemoteSettings() {
  const remoteStore = useRemoteStore()
  const hostsStore = useHostsStore()
  const preferences = usePreferencesStore()
  const store = useSessionStore()

  const policyOff = ref<boolean>(false)
  const chatPolicyOff = ref<boolean>(false)
  const machines = ref<MachineView[]>([])
  const agentHosts = ref<HostView[]>([])
  const defaults = reactive<Required<ChatDefaults>>({ deviceId: '', folder: '', mode: '', agentHostId: '', repositoryKey: '' })
  const { error, run } = useChatActions()
  const remoteChat = useRemoteChat(run)
  const { pending: saving, run: submit } = useSubmissionLock()
  const accepted = shallowRef<ChatDefaults>()
  const destination = computed<ChatDefaults>(() => ({
    ...defaults,
    repositoryKey: defaults.agentHostId ? defaults.repositoryKey.trim() : ''
  }))
  const saved = computed<boolean>(() => accepted.value === destination.value)

  async function load() {
    if (!remoteStore.connected) return
    await run(async () => {
      await store.refreshDeviceSettings()
      const prefs = await preferences.read().catch(() => undefined)
      policyOff.value = prefs?.managedPolicy?.remoteStartsDisabled ?? false
      chatPolicyOff.value = prefs?.managedPolicy?.chatAppsDisabled ?? false
      if (prefs?.chatDefaults) Object.assign(defaults, { agentHostId: '', repositoryKey: '', ...prefs.chatDefaults })
      await remoteChat.chat.load()
      const [devices, hosts] = await Promise.all([
        remoteStore.machines().catch(() => []),
        hostsStore.list().catch(() => [])
      ])
      machines.value = devices
      agentHosts.value = hosts
    })
  }

  const methods = {
    setAllow(allowRemoteStarts: boolean) {
      return run(() => store.updateDeviceSettings({ allowRemoteStarts }))
    },
    saveDefaults() {
      return submit(async () => {
        accepted.value = undefined
        const chatDefaults = destination.value
        if (await run(() => preferences.update({ chatDefaults }))) accepted.value = chatDefaults
      })
    }
  }

  const machine = computed(() => machines.value.find(m => m.deviceId === defaults.deviceId))
  const listing = useRemoteFolders(() => machine.value?.online && machine.value.remoteStarts ? machine.value.hostId : undefined)
  const machineOptions = computed(() => [{ value: '', label: tt('The most recently seen machine that takes remote starts') }, ...machines.value.filter(m => m.remoteStarts || m.daemon).map(m => ({ value: m.deviceId, label: m.name || tt('Unnamed machine'), hint: m.online ? '' : tt('offline') }))])
  const hostOptions = computed(() => [{ value: '', label: tt('None: one of my machines') }, ...agentHosts.value.map(h => ({ value: h.id, label: h.name, hint: h.unavailableReason || (h.online ? '' : tt('offline')) }))])
  const folderOptions = computed(() => {
    const { folders } = listing.value
    const opts = [{ value: '', label: tt('Its most recent folder') }, ...folders.map(f => ({ value: f.path, label: f.name || f.path, hint: f.path }))]
    if (defaults.folder && !folders.some(f => f.path === defaults.folder)) opts.push({ value: defaults.folder, label: defaults.folder, hint: '' })
    return opts
  })
  const modeOptions = [{ value: '', label: tt('Default') }, ...REMOTE_MODES.filter(m => m !== 'default').map(m => ({ value: m, label: m }))]

  const allowed = computed<boolean>(() => store.deviceSettings.allowRemoteStarts && !policyOff.value)
  onMounted(load)

  return {
    remoteChat, allowed, policyOff, chatPolicyOff, error, methods, defaults, saved, saving,
    agentHosts, machineOptions, hostOptions, folderOptions, modeOptions
  }
}
