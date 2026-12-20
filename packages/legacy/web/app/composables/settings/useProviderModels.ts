import { useModelRemoval } from '~/composables/settings/useProviderRemoval'
import { computed, onMounted, onScopeDispose, ref, shallowRef } from 'vue'
import { errorText } from '~/lib/error'
import type { ModelCandidateView, NewModel, ProviderModelView, ProviderView } from '~/lib/providers/types'
import type { ProviderMutations, useProviderCard } from './useProviderCard'

const MODEL_FILTER_THRESHOLD = 10
const MODEL_RESULT_LIMIT = 80

/**
 * Share discovery and per-upstream mutations between offered and manual entries.
 * @param props The current provider and the owning card's mutation controls.
 * @param emit Notify the catalog of enrichment or a current discovery error.
 * @returns Discovery state, editor fields and operations for the model list.
 */
export function useProviderModels(props: { provider: ProviderView, autoOpen?: boolean } & ProviderMutations, emit: Parameters<typeof useProviderCard>[1]) {
  const providersStore = useProvidersStore()
  const remove = useModelRemoval(() => props.provider)
  const open = ref<boolean>(false)
  const candidates = shallowRef<ModelCandidateView[]>()
  const discovering = ref<boolean>(false)
  const filter = ref<string>('')
  const manual = ref<string>('')
  let revision = 0

  // Aggregate availability by upstream, but display each saved alias as its own removal target.
  const enabledIds = computed<Map<string, string>>(() => {
    const ids = new Map<string, string>()
    for (const { upstream, id } of props.provider.models) {
      if (!ids.has(upstream)) ids.set(upstream, id)
    }
    return ids
  })

  // Manual entries remain visible even when offered models are filtered or capped.
  const unlisted = computed<ProviderModelView[]>(() => {
    const offered = new Set(candidates.value?.map(model => model.upstream))
    return props.provider.models.filter(model => !offered.has(model.upstream))
  })
  const canFilter = computed<boolean>(() => props.provider.group === 'classifier' || (candidates.value?.length ?? 0) > MODEL_FILTER_THRESHOLD)
  const shown = computed<(ProviderModelView | ModelCandidateView)[]>(() => {
    const q = canFilter.value ? filter.value.trim().toLowerCase() : ''
    const matches = (c: ProviderModelView | ModelCandidateView) => !q || c.upstream.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)
    const manual = props.provider.group === 'classifier' ? unlisted.value.filter(matches) : unlisted.value
    const byUpstream = new Map<string, ProviderModelView[]>()
    for (const model of props.provider.models) {
      const entries = byUpstream.get(model.upstream) ?? []
      entries.push(model)
      byUpstream.set(model.upstream, entries)
    }
    const offered = (candidates.value ?? []).flatMap<ProviderModelView | ModelCandidateView>((item) => {
      const aliases = byUpstream.get(item.upstream)
      if (matches(item)) return aliases ?? [item]
      return aliases?.filter(matches) ?? []
    })
    return [...offered.slice(0, MODEL_RESULT_LIMIT), ...manual]
  })

  async function discover(refreshCatalog: boolean) {
    const current = ++revision
    discovering.value = true
    try {
      const result = await providersStore.discover(props.provider.id)
      if (current !== revision) return
      candidates.value = result
      // Discovery can enrich enabled models. A primary edit already requested a refresh.
      if (refreshCatalog && props.provider.models.length) emit('changed')
    } catch (cause) {
      if (current === revision) emit('error', errorText(cause))
    } finally {
      if (current === revision) discovering.value = false
    }
  }

  function refresh() {
    revision++
    candidates.value = undefined
    discovering.value = false
    if (open.value) void discover(false)
  }

  function toggle() {
    open.value = !open.value
    if (open.value && !candidates.value && !discovering.value) void discover(true)
  }

  function resolveModelKey(upstream: string) {
    return `m:${upstream}`
  }

  function pending(upstream: string) {
    return props.busy.has('decision-models') || props.busy.has(resolveModelKey(upstream))
  }

  function setModel({ id, upstream, name, contextWindow }: NewModel, on: boolean) {
    if (!props.provider.editable || on === enabledIds.value.has(upstream)) return
    if (!on && (!id || !props.provider.models.some(model => model.id === id && model.upstream === upstream))) return
    if (props.provider.group === 'classifier') {
      const ids = [...enabledIds.value.keys()]
      const decisionModels = on ? [...ids, upstream] : ids.filter(value => value !== upstream)
      return props.mutate('decision-models', () => providersStore.update(props.provider.id, { decisionModels }))
    }
    return props.mutate(resolveModelKey(upstream), () => !on && id
      ? remove(id)
      : providersStore.addModel(props.provider.id, { upstream, name: name && name !== upstream ? name : undefined, contextWindow: contextWindow || undefined }))
  }

  async function addManual() {
    const draft = manual.value
    const upstream = draft.trim()
    if (!upstream) return
    if (await setModel({ upstream }, true) && draft === manual.value) manual.value = ''
  }

  onMounted(() => {
    if (props.autoOpen && props.provider.editable) toggle()
  })
  onScopeDispose(() => {
    revision++
  })

  return { open, toggle, refresh, discovering, candidates, canFilter, filter, manual, shown, enabledIds, pending, setModel, addManual }
}
