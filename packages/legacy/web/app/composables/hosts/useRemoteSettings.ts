import { computed, onMounted, onScopeDispose, ref, shallowRef } from 'vue'
import { tt } from '~~/modules/locales/runtime'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useChatActions } from '~/composables/settings/useChatBotForm'
import { useRemoteChat } from '~/composables/hosts/useRemoteChat'
import type { HostView } from '~/lib/hosts/types'
import type { MachineView } from '~/lib/remote/types'
import type { ChatDefaults } from '~~/modules/rpc/runtime/types'

/**
 * Coordinate device policy and the synced destination without coupling either to bot edits.
 * @returns Remote controls, destination options and feedback for the submitted snapshot.
 */
export function useRemoteSettings() {
  const connection = useConnectionStore()
  const server = connection.version
  let disposed = false
  const current = () => !disposed && server === connection.version
  onScopeDispose(() => {
    disposed = true
  })
  const remoteStore = useRemoteStore()
  const hostsStore = useHostsStore()
  const preferences = usePreferencesStore()
  const store = useSessionStore()

  const policyOff = ref<boolean>(false)
  const chatPolicyOff = ref<boolean>(false)
  const machines = ref<MachineView[]>([])
  const agentHosts = ref<HostView[]>([])
  const defaults = ref<Required<ChatDefaults>>({ deviceId: '', folder: '', mode: '', agentHostId: '', repositoryKey: '' })
  const { error, run } = useChatActions()
  const remoteChat = useRemoteChat(run, current)
  const { pending: saving, run: submit } = useSubmissionLock()
  function snapshot(value?: ChatDefaults) {
    return JSON.stringify([value?.deviceId ?? '', value?.folder ?? '', value?.mode ?? '', value?.agentHostId ?? '', value?.repositoryKey ?? ''])
  }
  let baseline: string | undefined
  let confirmation: { remote: string, draft: ChatDefaults } | undefined
  const accepted = shallowRef<ChatDefaults>()
  const destination = computed<ChatDefaults>(() => ({
    ...defaults.value,
    repositoryKey: defaults.value.agentHostId ? defaults.value.repositoryKey.trim() : ''
  }))
  const saved = computed<boolean>(() => accepted.value === destination.value)

  async function load() {
    if (!remoteStore.connected) return
    await run(async () => {
      await store.refreshDeviceSettings()
      if (!current()) return
      const prefs = await preferences.read().catch(() => undefined)
      if (!current()) return
      policyOff.value = prefs?.managedPolicy?.remoteStartsDisabled ?? false
      chatPolicyOff.value = prefs?.managedPolicy?.chatAppsDisabled ?? false
      if (prefs) baseline = snapshot(prefs.chatDefaults)
      if (prefs?.chatDefaults) Object.assign(defaults.value, { agentHostId: '', repositoryKey: '', ...prefs.chatDefaults })
      await remoteChat.chat.load()
      if (!current()) return
      const [devices, hosts] = await Promise.all([
        remoteStore.machines().catch(() => []),
        hostsStore.list().catch(() => [])
      ])
      if (!current()) return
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
        await run(async () => {
          const prefs = await preferences.read()
          if (!current() || chatDefaults !== destination.value) return
          const remote = snapshot(prefs.chatDefaults)
          if (remote !== baseline && remote !== snapshot(chatDefaults)
            && (confirmation?.remote !== remote || confirmation.draft !== chatDefaults)) {
            confirmation = { remote, draft: chatDefaults }
            throw new Error(tt('The destination changed on another device. Save again to replace it with your draft, or reopen settings to load the other destination.'))
          }
          confirmation = undefined
          if (remote !== snapshot(chatDefaults)) await preferences.update({ chatDefaults })
          if (!current()) return
          baseline = snapshot(chatDefaults)
          accepted.value = chatDefaults
        })
      })
    }
  }

  const allowed = computed<boolean>(() => store.deviceSettings.allowRemoteStarts && !policyOff.value)
  onMounted(load)

  return {
    remoteChat, allowed, policyOff, chatPolicyOff, error, methods, defaults, saved, saving,
    agentHosts, machines
  }
}
