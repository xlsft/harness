import { computed, onScopeDispose, reactive, ref, watch } from 'vue'
import { errorText } from '~/lib/error'
import type { LocalSpeechModelView, SpeechKindName, SpeechProviderView } from '~/lib/speech/types'

/**
 * Manage speech providers for one dictation or read-aloud section.
 * @param props Current catalog, permissions and local models.
 * @param emit Refresh the catalog after a change or report the failed operation.
 * @returns Provider groups, an isolated key draft and independent key and model actions.
 */
export function useSpeechProviders(props: {
  kind: SpeechKindName
  providers: SpeechProviderView[]
  models: LocalSpeechModelView[]
  canManageGlobal: boolean
}, emit: {
  (event: 'reload'): void
  (event: 'error', message: string): void
}) {
  const store = useSpeechStore()
  const draft = ref<{ id: string, key: string }>()
  const pending = reactive({ keys: new Set<string>(), models: new Set<string>() })
  const progress = reactive(new Map<string, number>())
  let disposed = false

  const local = computed<SpeechProviderView[]>(() => props.providers.filter(p => p.location === 'local'))
  const global = computed<SpeechProviderView[]>(() => props.providers.filter(p => p.location === 'global'))
  const providerRows = computed(() => {
    const models = new Map<string, LocalSpeechModelView[]>()
    for (const provider of local.value) models.set(provider.id, [])
    for (const model of props.models) {
      if (model.kind === props.kind) models.get(model.providerId)?.push(model)
    }
    return [...local.value, ...global.value].map((provider) => {
      const canManage = provider.location === 'global' && props.canManageGlobal
      const status = provider.location === 'global' ? 'not set up' : 'not installed'
      return {
        provider,
        models: models.get(provider.id) ?? [],
        canManage,
        status: provider.available ? 'ready' : status,
        reason: provider.available || (canManage && !provider.keySet) ? '' : provider.unavailableReason
      }
    })
  })

  async function change(scope: keyof typeof pending, id: string, action: () => Promise<unknown>) {
    const busy = pending[scope]
    if (busy.has(id)) return
    busy.add(id)
    try {
      await action()
      if (!disposed) emit('reload')
    } catch (error) {
      if (!disposed) emit('error', errorText(error))
    } finally {
      busy.delete(id)
    }
  }

  const editable = computed<boolean>(() => props.canManageGlobal && global.value.some(p => p.id === draft.value?.id && !p.keySet))
  watch(editable, (allowed) => {
    if (!allowed) draft.value = undefined
  })

  const keys = {
    edit(id?: string) {
      draft.value = id ? { id, key: '' } : undefined
    },
    save() {
      const current = draft.value
      const key = current?.key.trim()
      if (!current || !editable.value || !key) return
      return change('keys', current.id, async () => {
        await store.setProviderKey(current.id, key)
        if (draft.value === current) draft.value = undefined
      })
    },
    clear(id: string) {
      if (props.canManageGlobal) return change('keys', id, () => store.clearProviderKey(id))
    }
  }

  const models = {
    remove: (id: string) => change('models', id, () => store.deleteModel(id)),
    download: (id: string) => change('models', id, async () => {
      progress.set(id, 0)
      try {
        await store.downloadModel(id, (got, total) => {
          if (!disposed) progress.set(id, total ? Math.round(got / total * 100) : 0)
        }).done
      } finally {
        progress.delete(id)
      }
    })
  }

  onScopeDispose(() => {
    disposed = true
    draft.value = undefined
  })

  return { providerRows, draft, keys, models, pending, progress }
}
