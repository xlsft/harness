import { computed, onScopeDispose, reactive, ref, shallowRef, watch } from 'vue'
import { useHostSettings } from './useHostSettings'
import { runnerConfigFromForm, runnerForm, type CloudSessionView, type HostView, type RunnerConfigForm } from '~/lib/hosts/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useHostsStore } from '~/stores/hosts.store'
import { tt } from '~~/modules/locales/runtime'

/**
 * @param runners Current cloud machines from the polled host directory.
 * @param refresh Reload the host directory after registration or a configuration edit.
 * @returns Runner drafts and the personal and administrative views of cloud sessions.
 */
export function useRunnerDirectory(runners: () => HostView[], refresh: () => void) {
  const hosts = useHostsStore()
  const connection = useConnectionStore()
  const toast = useToast()
  const newConfig = ref<RunnerConfigForm>(runnerForm(null))
  const settings = useHostSettings(refresh, newConfig)
  const forms = ref<Record<string, RunnerConfigForm>>({})
  const sessions = shallowRef<Record<string, CloudSessionView[]>>({})
  const mine = shallowRef<CloudSessionView[]>([])
  const stopping = reactive(new Set<string>())
  const ids = computed(() => runners().map(runner => runner.id))
  let revision = 0
  let disposed = false

  const baseline = new Map<string, string>()
  const conflicts = reactive(new Map<string, RunnerConfigForm>())
  const saving = reactive(new Set<string>())

  function reload(id: string) {
    const remote = conflicts.get(id)
    if (!remote) return
    forms.value[id] = remote
    baseline.set(id, JSON.stringify(remote))
    conflicts.delete(id)
  }

  async function save(id: string) {
    const form = forms.value[id]
    if (!form || saving.has(id)) return
    const version = connection.version
    const runner = runnerConfigFromForm(form)
    saving.add(id)
    try {
      await settings.update(id, { runner }, () => {
        if (forms.value[id] !== form) return
        baseline.set(id, JSON.stringify(runnerForm(runner)))
        conflicts.delete(id)
        toast.add({ title: tt('Saved') })
      })
    } finally {
      if (connection.version === version) saving.delete(id)
    }
  }

  function load() {
    const request = ++revision
    const server = connection.version
    const current = () => request === revision && server === connection.version
    return settings.run(async () => {
      const personal = await hosts.listCloudSessions()
      if (!current()) return
      mine.value = personal
      if (!settings.canAll.value) return
      const all: Record<string, CloudSessionView[]> = {}
      for (const id of ids.value) {
        all[id] = await hosts.listCloudSessions(id)
        if (!current() || !settings.canAll.value) return
      }
      sessions.value = all
    })
  }

  async function stop(id: string, end: boolean) {
    if (stopping.has(id)) return
    const server = connection.version
    stopping.add(id)
    try {
      const saved = await settings.run(() => hosts.stopCloudSession(id, end))
      if (saved && !disposed && server === connection.version) await load()
    } finally {
      stopping.delete(id)
    }
  }

  watch(() => connection.version, () => {
    forms.value = {}
    newConfig.value = runnerForm(null)
    baseline.clear()
    conflicts.clear()
    saving.clear()
  }, { flush: 'sync' })

  watch(runners, (rows) => {
    const live = new Set(rows.map(row => row.id))
    for (const id of baseline.keys()) {
      if (live.has(id)) continue
      baseline.delete(id)
      conflicts.delete(id)
    }
    forms.value = Object.fromEntries(rows.map(({ id, cloud }) => {
      const next = runnerForm(cloud)
      const remote = JSON.stringify(next)
      const draft = forms.value[id]
      const previous = baseline.get(id)
      if (draft && JSON.stringify(draft) !== previous && JSON.stringify(draft) !== remote) {
        if (previous !== remote) conflicts.set(id, next)
        else conflicts.delete(id)
        return [id, draft]
      }
      baseline.set(id, remote)
      conflicts.delete(id)
      return [id, next]
    }))
  }, { immediate: true })

  watch([() => connection.version, settings.canAll, () => JSON.stringify(ids.value)], ([server], [previous]) => {
    revision++
    sessions.value = {}
    if (previous !== server) mine.value = []
    if (server) void load()
  }, { immediate: true })

  onScopeDispose(() => {
    revision++
    disposed = true
  })

  return { ...settings, sessions, mine, forms, newConfig, save, saving, conflicts, reload, stop, stopping }
}
