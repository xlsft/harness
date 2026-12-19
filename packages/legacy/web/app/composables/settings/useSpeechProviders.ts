import { create } from '@bufbuild/protobuf'
import { SetProviderKeyRequestSchema, type SetProviderKeyRequest } from '~/gen/harness/speech/v1/speech_pb'
import { computed, onScopeDispose, ref, watch } from 'vue'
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
  const draft = ref<SetProviderKeyRequest>()
  const pending = ref<Record<'keys' | 'models', Set<string>>>({ keys: new Set(), models: new Set() })
  const progress = ref<Map<string, number>>(new Map())
  let disposed = false

  const groups = computed(() => {
    const local: SpeechProviderView[] = []
    const global: SpeechProviderView[] = []
    for (const provider of props.providers) {
      if (provider.location === 'local') local.push(provider)
      if (provider.location === 'global') global.push(provider)
    }
    return { local, global }
  })

  const localModels = computed(() => {
    const models = new Map(groups.value.local.map(provider => [provider.id, [] as LocalSpeechModelView[]]))
    for (const model of props.models) {
      if (model.kind === props.kind) models.get(model.providerId)?.push(model)
    }
    return models
  })

  const providerRows = computed(() => {
    const { local, global } = groups.value
    return [...local, ...global].map((provider) => {
      const hosted = provider.location === 'global'
      const canManage = hosted && props.canManageGlobal
      const canSetKey = canManage && !provider.keySet
      return {
        provider,
        models: (localModels.value.get(provider.id) ?? []).map(model => ({
          model,
          busy: pending.value.models.has(model.id),
          percent: progress.value.get(model.id) ?? (model.downloading ? 0 : undefined)
        })),
        canManage,
        editing: canSetKey && draft.value?.providerId === provider.id,
        saving: pending.value.keys.has(provider.id),
        status: provider.available ? 'ready' : hosted ? 'not set up' : 'not installed',
        reason: provider.available || canSetKey ? '' : provider.unavailableReason
      }
    })
  })

  async function change(scope: keyof typeof pending.value, id: string, action: () => Promise<unknown>) {
    const busy = pending.value[scope]
    if (busy.has(id)) return false
    busy.add(id)
    try {
      await action()
      if (!disposed) emit('reload')
      return true
    } catch (error) {
      if (!disposed) emit('error', errorText(error))
      return false
    } finally {
      busy.delete(id)
    }
  }

  const editable = computed<boolean>(() => providerRows.value.some(row => row.editing))
  watch(editable, (allowed) => {
    if (!allowed) draft.value = undefined
  })

  const keys = {
    edit(id?: string) {
      draft.value = id ? create(SetProviderKeyRequestSchema, { providerId: id }) : undefined
    },
    save() {
      const current = draft.value
      const key = current?.apiKey.trim()
      if (!current || !editable.value || !key) return
      return change('keys', current.providerId, async () => {
        await store.setProviderKey({ providerId: current.providerId, apiKey: key })
        if (draft.value === current) draft.value = undefined
      })
    },
    async clear(id: string) {
      if (!props.canManageGlobal) return false
      return change('keys', id, () => store.clearProviderKey({ providerId: id }))
    }
  }

  const models = {
    remove: (id: string) => change('models', id, () => store.deleteSpeechModel({ id })),
    download: (id: string) => change('models', id, async () => {
      progress.value.set(id, 0)
      try {
        await store.downloadModel(id, (got, total) => {
          if (!disposed) progress.value.set(id, total ? Math.round(got / total * 100) : 0)
        }).done
      } finally {
        progress.value.delete(id)
      }
    })
  }

  onScopeDispose(() => {
    disposed = true
    draft.value = undefined
  })

  return { groups, providerRows, draft, keys, models }
}
