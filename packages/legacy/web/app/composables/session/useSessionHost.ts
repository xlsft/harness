import { computed, ref } from 'vue'
import { CLOUD_HOST, type HostView, type StartWork, type WorkLanding } from '~/lib/hosts/types'
import { useHostsStore } from '~/stores/hosts.store'
import { tt } from '~~/modules/locales/runtime'

type LandingChoice = { value: WorkLanding, label: string }
type HostDraft = Pick<StartWork, 'hostId' | 'repositoryKey' | 'baseRef' | 'landing' | 'freshClone'>

/** @returns The shared host choice, checkout draft and landing options for both new-session menus. */
export function useSessionHost() {
  const store = useHostsStore()
  const hosts = ref<HostView[]>([])
  const draft = ref<HostDraft>({ hostId: '', repositoryKey: '', baseRef: '', landing: 'pull_request', freshClone: false })

  async function load() {
    try {
      hosts.value = await store.list()
    } catch {
      // Clients without host support can still start a local session.
      hosts.value = []
    }
  }

  const host = computed<string>({
    get: () => draft.value.hostId,
    set(id) {
      draft.value.hostId = id
      if (id !== CLOUD_HOST) return
      draft.value.freshClone = false
      if (draft.value.landing === 'none') draft.value.landing = 'branch'
    }
  })
  const cloud = computed<boolean>(() => host.value === CLOUD_HOST)
  const hostName = computed<string>(() => cloud.value ? tt('Cloud') : hosts.value.find(h => h.id === host.value)?.name ?? '')
  const landingOptions = computed<LandingChoice[]>(() => {
    const choices: LandingChoice[] = [
      { value: 'pull_request', label: tt('A draft pull request') },
      { value: 'branch', label: tt('A branch') }
    ]
    if (!cloud.value) choices.push({ value: 'none', label: tt('Nothing: it stays on that machine') })
    return choices
  })

  return { hosts, host, draft, cloud, hostName, landingOptions, load }
}
