import { storeToRefs } from 'pinia'
import { computed, onMounted, onScopeDispose, proxyRefs, ref, shallowRef, watch } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import { sortSchedules, type Schedule } from '~/lib/schedule/types'
import { SCHEDULE_REFRESH, useScheduleStore } from '~/stores/schedule.store'
import { tt } from '~~/modules/locales/runtime'

/** @returns Sorted tasks, editor choices, selected history and commands scoped to the mounted schedule list. */
export function useScheduleList() {
  const schedules = useScheduleStore()
  const { connection, data, folders, hosts, runs, openRuns } = storeToRefs(schedules)
  const list = computed<Schedule[]>(() => sortSchedules(data.value?.schedules ?? []))
  let active = true

  function createActions() {
    const version = connection.value
    const current = () => active && version === connection.value
    const { error, run } = useSettingsAction()
    const writes = useSubmissionLock()
    const history = useSubmissionLock()
    const notice = ref<string>()
    const load = () => run(() => schedules.load())
    const refresh = () => run(() => schedules.load({ force: true }))

    function change(action: () => Promise<unknown>) {
      return writes.run(async () => {
        notice.value = undefined
        if (await run(action) && current()) await refresh()
      })
    }

    return proxyRefs({
      error, notice, busy: writes.pending, loading: history.pending,
      load, refresh,
      trust: (id: string) => change(() => schedules.trust(id)),
      remove: (id: string) => change(() => schedules.remove(id)),
      rotateWebhook: (id: string) => change(() => schedules.rotateWebhook(id)),
      moveHere: (id: string) => change(() => schedules.moveHere(id)),
      togglePaused: ({ id, paused }: Schedule) => change(() => schedules.setPaused(id, !paused)),
      toggleRuns(id: string) {
        return history.run(() => run(() => schedules.loadRuns(openRuns.value === id ? undefined : id)))
      },
      runNow({ id, deviceName }: Schedule) {
        return change(async () => {
          const { queued } = await schedules.runNow(id)
          if (queued) notice.value = tt('Asked {0} to run it. It starts when that machine is up.', [deviceName || tt('its machine')])
        })
      }
    })
  }

  const actions = shallowRef(createActions())
  const initialize = () => Promise.all([actions.value.load(), schedules.loadChoices()])
  watch(connection, () => {
    actions.value = createActions()
    void initialize()
  }, { flush: 'sync' })

  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => {
    timer = setInterval(() => {
      const { busy, loading, load } = actions.value
      if (!busy && !loading) void load()
    }, SCHEDULE_REFRESH)
  })
  onScopeDispose(() => {
    active = false
    clearInterval(timer)
    void schedules.loadRuns()
  })
  return { connection, data, folders, hosts, runs, openRuns, list, actions, ready: initialize() }
}
