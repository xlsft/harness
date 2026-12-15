import { defineStore } from 'pinia'
import { usePreferencesStore } from '~/stores/preferences.store'
import { useHostsStore } from '~/stores/hosts.store'
import { useEnvironmentStore } from '~/stores/environment.store'
import { createSharedRead } from '~/lib/sharedRead'
import { computed, shallowRef, watch } from 'vue'
import { useSessionStore } from '~/stores/session.store'
import type { RecentFolder } from '~/gen/harness/agent/v1/agent_pb'
import type { HostView } from '~/lib/hosts/types'
import { scheduleOfDraft, type ScheduleDraft, type ScheduleList, type ScheduleRun } from '~/lib/schedule/types'

/** Refresh interval for runs started independently on the client. */
export const SCHEDULE_REFRESH = 5000

/** Owns the schedules, run history and machine choices for the active connection. */
export const useScheduleStore = defineStore('schedule', () => {
  const session = useSessionStore()
  const preferences = usePreferencesStore()
  const environment = useEnvironmentStore()
  const machines = useHostsStore()
  const api = computed(() => session.transport?.schedules())
  const state = { list: 0, runs: 0, choices: 0, enabled: false }
  const data = shallowRef<ScheduleList>()
  const folders = shallowRef<RecentFolder[]>([])
  const hosts = shallowRef<HostView[]>([])
  const runs = shallowRef<ScheduleRun[]>([])
  const openRuns = shallowRef<string>()
  const connection = shallowRef<number>(0)

  function client() {
    if (!api.value) throw new Error('Not connected')
    return api.value
  }

  const schedules = createSharedRead(async () => {
    const id = ++state.list
    const next = await client().list()
    if (id !== state.list) return
    data.value = next
    if (!next.enabled && !state.enabled) {
      state.enabled = true
      await preferences.update({ schedulesEnabled: true })
    }
    if (id === state.list && openRuns.value) await methods.loadRuns(openRuns.value)
  })

  const methods = {
    async load(options: { force?: boolean } = {}) {
      if (api.value) await schedules.read(options)
    },
    async loadRuns(schedule?: string) {
      const id = ++state.runs
      if (openRuns.value !== schedule) runs.value = []
      openRuns.value = schedule
      if (!schedule) return
      const next = await client().runs(schedule)
      if (id === state.runs) runs.value = next
    },
    async loadChoices() {
      if (!session.transport) return
      const id = ++state.choices
      const [available, recent] = await Promise.allSettled([
        machines.list(),
        environment.listRecentFolders()
      ])
      if (id !== state.choices) return
      hosts.value = available.status === 'fulfilled' ? available.value : []
      folders.value = recent.status === 'fulfilled' ? recent.value : []
    },
    async save(draft: ScheduleDraft) {
      const schedule = scheduleOfDraft(draft)
      return draft.id ? client().update(schedule) : client().create(schedule)
    },
    runNow: (id: string) => client().runNow(id),
    trust: (id: string) => client().trust(id),
    setPaused: (id: string, paused: boolean) => client().setPaused(id, paused),
    remove: (id: string) => client().remove(id),
    rotateWebhook: (id: string) => client().rotateWebhook(id),
    moveHere(id: string) {
      const schedule = data.value?.schedules.find(s => s.id === id)
      if (!schedule || !data.value?.deviceId) throw new Error('Schedule unavailable')
      return client().update({ ...schedule, deviceId: data.value.deviceId })
    }
  }

  watch(api, () => {
    state.list++
    schedules.invalidate()
    state.runs++
    state.choices++
    state.enabled = false
    data.value = undefined
    folders.value = []
    hosts.value = []
    runs.value = []
    openRuns.value = undefined
    connection.value++
  }, { flush: 'sync' })

  return {
    connection: connection as Readonly<typeof connection>,
    data: data as Readonly<typeof data>,
    folders: folders as Readonly<typeof folders>,
    hosts: hosts as Readonly<typeof hosts>,
    runs: runs as Readonly<typeof runs>,
    openRuns: openRuns as Readonly<typeof openRuns>,
    ...methods
  }
})
