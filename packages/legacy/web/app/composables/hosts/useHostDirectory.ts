import { computed, nextTick, shallowRef, watch } from 'vue'
import { useHostSettings } from '~/composables/hosts/useHostSettings'
import type { HostView, HostWorkView } from '~/lib/hosts/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useEnterpriseStore } from '~/stores/enterprise.store'
import { useHostsStore } from '~/stores/hosts.store'
import type { UiSelectOption } from '~~/modules/ui/types'

const HOST_REFRESH_MS = 15_000

/** @returns Machine settings and the directory polled for this connection while the panel is open. */
export function useHostDirectory() {
  const connection = useConnectionStore()
  const machines = useHostsStore()
  const enterprise = useEnterpriseStore()
  const settings = useHostSettings(refresh)
  const all = shallowRef<HostView[]>([])
  const work = shallowRef<HostWorkView[]>([])
  const groups = shallowRef<UiSelectOption[]>([])
  let pending: symbol | undefined

  async function load(force = false) {
    if (!connection.version || (pending && !force)) return
    const request = Symbol()
    pending = request
    await settings.run(async () => {
      // Let permission invalidation finish before reading the replacement connection.
      await nextTick()
      if (pending !== request) return
      await settings.loadAccess()
      if (pending !== request) return
      const [rows, jobs] = await Promise.all([machines.list(settings.canAll.value, { force }), machines.listWork()])
      if (pending !== request) return
      all.value = rows
      work.value = jobs
      if (!settings.canWrite.value || groups.value.length) return
      const choices = await enterprise.listGroups()
      if (pending === request) groups.value = choices.map(group => ({ value: group.id, label: group.name }))
    })
    if (pending === request) pending = undefined
  }

  function refresh() {
    return load(true)
  }

  const hosts = computed(() => all.value.filter(host => host.scope !== 'cloud'))
  const runners = computed(() => all.value.filter(host => host.scope === 'cloud'))

  watch(() => connection.version, (version, _, cleanup) => {
    all.value = []
    work.value = []
    groups.value = []
    if (!version) return
    void load()
    const timer = setInterval(load, HOST_REFRESH_MS)
    cleanup(() => {
      pending = undefined
      clearInterval(timer)
    })
  }, { immediate: true, flush: 'sync' })

  return { ...settings, hosts, runners, work, groups, refresh }
}
