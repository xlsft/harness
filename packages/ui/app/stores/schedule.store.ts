import { defineStore } from 'pinia'
import { usePreferencesStore } from '~/stores/preferences.store'
import { useHostsStore } from '~/stores/hosts.store'
import { useEnvironmentStore } from '~/stores/environment.store'
import { createSharedRead } from '~/lib/sharedRead'
import { computed, shallowRef, watch } from 'vue'
import { useConnectionStore } from '~/stores/connection.store'
import { useSessionClient } from '~/lib/session/client'
import { AgentService, type RecentFolder } from '~/gen/harness/agent/v1/agent_pb'
import type { HostView } from '~/lib/hosts/types'
import { scheduleOfDraft, type Schedule, type ScheduleDraft, type ScheduleList, type ScheduleRun } from '~/lib/schedule/types'

/** Refresh interval for runs started independently on the client. */
export const SCHEDULE_REFRESH = 5000

/** Owns the schedules, run history and machine choices for the active connection. */
export const useScheduleStore = defineStore('schedule', () => {
  const { client, connected } = useSessionClient()
  const connection = useConnectionStore()
  const preferences = usePreferencesStore()
  const environment = useEnvironmentStore()
  const machines = useHostsStore()
  const agent = () => client().rpc(AgentService)
  const state = { list: 0, runs: 0, choices: 0, enabled: false }
  const data = shallowRef<ScheduleList>()
  const folders = shallowRef<RecentFolder[]>([])
  const hosts = shallowRef<HostView[]>([])
  const runs = shallowRef<ScheduleRun[]>([])
  const openRuns = shallowRef<string>()

  const schedules = createSharedRead(async () => {
    const id = ++state.list
    const next = await agent().listSchedules({})
    if (id !== state.list) return
    data.value = next
    if (!next.enabled && !state.enabled) {
      state.enabled = true
      await preferences.update({ schedulesEnabled: true })
    }
    if (id === state.list && openRuns.value) await methods.loadRuns(openRuns.value)
  })

  async function update(schedule: Schedule) {
    return (await agent().updateSchedule({ schedule })).schedule!
  }

  const methods = {
    async load(options: { force?: boolean } = {}) {
      if (connected.value) await schedules.read(options)
    },
    async loadRuns(schedule?: string) {
      const id = ++state.runs
      if (openRuns.value !== schedule) runs.value = []
      openRuns.value = schedule
      if (!schedule) return
      const next = await agent().listScheduleRuns({ id: schedule })
      if (id === state.runs) runs.value = next.runs
    },
    async loadChoices() {
      if (!connected.value) return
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
      if (draft.id) return update(schedule)
      return (await agent().createSchedule({ schedule })).schedule!
    },
    async runNow(id: string): Promise<{ schedule?: Schedule, queued: boolean }> {
      const { schedule, queuedOnOtherDevice } = await agent().runScheduleNow({ id })
      return { schedule, queued: queuedOnOtherDevice }
    },
    async trust(id: string) {
      return (await agent().trustSchedule({ id })).schedule!
    },
    async setPaused(id: string, paused: boolean) {
      return (await agent().setSchedulePaused({ id, paused })).schedule!
    },
    async remove(id: string) {
      await agent().deleteSchedule({ id })
    },
    async rotateWebhook(id: string) {
      return (await agent().rotateScheduleWebhook({ id })).schedule!
    },
    moveHere(id: string) {
      const schedule = data.value?.schedules.find(s => s.id === id)
      if (!schedule || !data.value?.deviceId) throw new Error('Schedule unavailable')
      return update({ ...schedule, deviceId: data.value.deviceId })
    }
  }

  watch(() => connection.version, () => {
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
  }, { flush: 'sync' })

  return {
    connection: computed(() => connection.version),
    data: data as Readonly<typeof data>,
    folders: folders as Readonly<typeof folders>,
    hosts: hosts as Readonly<typeof hosts>,
    runs: runs as Readonly<typeof runs>,
    openRuns: openRuns as Readonly<typeof openRuns>,
    ...methods
  }
})
