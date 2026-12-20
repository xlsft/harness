import { computed, onMounted, onScopeDispose, reactive, ref, shallowRef } from 'vue'
import { useSettingsAction } from './useSettingsAction'
import type { LocalModel, LocalProvider, LocalProvidersState, PullHandle } from '~~/modules/rpc/runtime/localModels'

function createDraft() {
  return { name: '', baseUrl: 'http://', apiKey: '' }
}

/** @returns Local endpoint drafts, provider operations, probe state and the active Ollama download. */
export function useLocalModels() {
  const models = useModelsStore()
  const device = useDeviceStore()
  const { run, error } = useSettingsAction()
  const state = shallowRef<LocalProvidersState>({ providers: [], disabledByPolicy: false })
  const loading = ref<boolean>(true)
  const refreshing = ref<boolean>(false)
  const pending = reactive(new Set<string>())
  const adding = ref<boolean>(false)
  const draft = ref<ReturnType<typeof createDraft>>(createDraft())
  const pullName = ref<string>('')
  const pulling = shallowRef<{ provider: string, model: string, status: string, percent: number }>()
  let pullHandle: PullHandle | undefined
  let disposed = false
  let revision = 0

  const reachable = computed(() => state.value.providers.filter(p => p.reachable || !p.builtin))
  const offline = computed(() => state.value.providers.filter(p => !p.reachable && p.builtin))
  const addingPending = computed<boolean>(() => pending.has('add'))
  const providerKey = (id: string) => `provider:${id}`
  const busy = (id: string) => pending.has(providerKey(id))

  async function probe(refresh: boolean) {
    const current = ++revision
    refreshing.value = refresh
    try {
      const result = await models.list({ refresh })
      if (current === revision) state.value = { ...result, providers: result.providers.filter(p => p.kind !== 'images') }
    } finally {
      if (current === revision) {
        loading.value = false
        refreshing.value = false
        // A failed local probe can still leave new models available to session pickers.
        if (refresh && models.connected) await device.refreshModels()
      }
    }
  }

  async function change(key: string, mutate: () => Promise<unknown>) {
    if (pending.has(key)) return false
    pending.add(key)
    try {
      return await run(async () => {
        await mutate()
        if (!disposed) await probe(true)
      })
    } finally {
      pending.delete(key)
    }
  }

  const methods = {
    refresh() {
      if (!refreshing.value) return run(() => probe(true))
    },
    toggle: (p: LocalProvider) => change(providerKey(p.id), () => models.update(p.id, { enabled: !p.enabled })),
    remove: (p: LocalProvider) => change(providerKey(p.id), () => models.remove(p.id)),
    deleteModel: (p: LocalProvider, m: LocalModel) => change(providerKey(p.id), () => models.deleteOllamaModel(m.name, p.id)),
    add() {
      return change('add', async () => {
        const { name, baseUrl, apiKey } = draft.value
        await models.add({ kind: 'custom', name: name.trim() || undefined, baseUrl: baseUrl.trim(), apiKey: apiKey.trim() || undefined })
        if (name !== draft.value.name || baseUrl !== draft.value.baseUrl || apiKey !== draft.value.apiKey) return
        adding.value = false
        draft.value = createDraft()
      })
    },
    async pull(provider: LocalProvider) {
      const model = pullName.value.trim()
      if (!model || pulling.value) return
      pulling.value = { provider: provider.id, model, status: 'starting', percent: 0 }
      try {
        await change('pull', async () => {
          pullHandle = models.pullOllamaModel(model, {
            onProgress({ status, completed, total }) {
              if (!pulling.value || disposed) return
              const percent = total ? Math.round(completed / total * 100) : pulling.value.percent
              pulling.value = { ...pulling.value, status, percent }
            }
          }, provider.id)
          await pullHandle.done
          if (pullName.value.trim() === model) pullName.value = ''
        })
      } finally {
        pulling.value = undefined
        pullHandle = undefined
      }
    }
  }

  onMounted(() => run(() => probe(false)))
  onScopeDispose(() => {
    revision++
    disposed = true
    pullHandle?.cancel()
  })

  return { state, loading, refreshing, error, reachable, offline, adding, draft, addingPending, busy, pullName, pulling, methods }
}
