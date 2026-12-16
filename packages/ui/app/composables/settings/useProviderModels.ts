import { computed, onMounted, onScopeDispose, ref, shallowRef } from 'vue'
import { errorText } from '~/lib/error'
import type { ModelCandidateView, NewModel, ProviderModelView, ProviderView } from '~/lib/providers/types'
import type { EffortName } from '~/lib/session/types'
import { ALL_EFFORTS, modelEfforts } from '~/utils/composer'
import { type ProviderMutations, useProviderCard } from './useProviderCard'

const MODEL_RESULT_LIMIT = 80

/**
 * Coordinate model discovery and catalog membership for one provider card.
 * @param props The mounted provider and whether to open its catalog on first render.
 * @param emit Notify the section of accepted changes and current discovery failures.
 * @returns Card actions, discovery results and catalog operations.
 */
export function useProviderModels(props: { provider: ProviderView, autoOpen?: boolean }, emit: Parameters<typeof useProviderCard>[1]) {
  const card = useProviderCard(props, emit, refreshDiscovery)
  const { provider, providersStore, mutate } = card
  const open = ref<boolean>(false)
  const candidates = shallowRef<ModelCandidateView[]>()
  const discovering = ref<boolean>(false)
  const filter = ref<string>('')
  const manual = ref<string>('')
  let revision = 0

  const classifier = computed<boolean>(() => provider.value.group === 'classifier')
  // The first enabled alias identifies the upstream model when removing it.
  const enabledIds = computed<Map<string, string>>(() => {
    const ids = new Map<string, string>()
    for (const { upstream, id } of provider.value.models) {
      if (!ids.has(upstream)) ids.set(upstream, id)
    }
    return ids
  })

  // Manual entries remain visible even when offered models are filtered or capped.
  const unlisted = computed<ProviderModelView[]>(() => {
    const offered = new Set(candidates.value?.map(model => model.upstream))
    return provider.value.models.filter(model => !offered.has(model.upstream))
  })
  const shown = computed<(ProviderModelView | ModelCandidateView)[]>(() => {
    const q = filter.value.toLowerCase()
    const matches = (candidates.value ?? []).filter(c => !q || c.upstream.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))
    return [...matches.slice(0, MODEL_RESULT_LIMIT), ...unlisted.value]
  })

  async function discover(refreshCatalog: boolean) {
    const current = ++revision
    discovering.value = true
    try {
      const result = await providersStore.discover(provider.value.id)
      if (current !== revision) return
      candidates.value = result
      // Discovery can enrich enabled models. A primary edit already requested a refresh.
      if (refreshCatalog && provider.value.models.length) emit('changed')
    } catch (cause) {
      if (current === revision) emit('error', errorText(cause))
    } finally {
      if (current === revision) discovering.value = false
    }
  }

  function refreshDiscovery() {
    revision++
    candidates.value = undefined
    discovering.value = false
    if (open.value && !classifier.value) void discover(false)
  }

  function openModels() {
    open.value = !open.value
    if (open.value && !candidates.value && !discovering.value) void discover(true)
  }

  function setModel({ upstream, name, contextWindow }: NewModel, on: boolean) {
    const id = enabledIds.value.get(upstream)
    if (!provider.value.editable || on === !!id) return
    return mutate(`m:${upstream}`, () => id
      ? providersStore.removeModel(id)
      : providersStore.addModel(provider.value.id, { upstream, name: name && name !== upstream ? name : undefined, contextWindow: contextWindow || undefined }))
  }

  async function addManual() {
    const draft = manual.value
    const upstream = draft.trim()
    if (!upstream) return
    if (await setModel({ upstream }, true) && draft === manual.value) manual.value = ''
  }

  onMounted(() => {
    if (props.autoOpen && provider.value.editable && !classifier.value) openModels()
  })
  onScopeDispose(() => {
    revision++
  })

  return {
    card, classifier,
    open, openModels, discovering, candidates, filter, manual, shown, enabledIds, setModel, addManual
  }
}

/**
 * Coordinate per-browser defaults and the separate provider effort controls.
 * @param props Current provider and the card's mutation boundary.
 * @returns Enabled rows, selected defaults and actions for the supported and recommended levels.
 */
export function useEnabledModels(props: { provider: ProviderView } & ProviderMutations) {
  const sessions = useSessionStore()
  const defaults = useSessionDefaults()
  const providers = useProvidersStore()
  const defaultModel = computed(() => {
    const { engine, model } = defaults.prefs.value
    return (!engine && model) || sessions.defaultModel || sessions.models[0]?.id
  })
  const catalog = computed(() => new Map(sessions.models.map(model => [model.id, model])))
  const levelsKey = (id: string) => `levels:${id}`
  const enabledModels = computed(() => props.provider.models.map((model) => {
    const entry = catalog.value.get(model.id)
    return { model, savingLevels: props.busy.has(levelsKey(model.id)), levels: entry ? modelEfforts(entry) : [], selected: entry && defaults.effortOf(entry) }
  }))

  function toggleDefault(id: string) {
    defaults.save('model', defaults.prefs.value.model === id ? '' : id)
  }

  // Omitting the recommendation keeps it. An empty string explicitly clears it.
  function saveLevels(id: string, levels: EffortName[], recommendation?: EffortName | '') {
    if (!props.provider.editable) return
    return props.mutate(levelsKey(id), () => providers.setModelEfforts(id, levels, recommendation))
  }

  function toggleLevel(model: ProviderModelView, level: EffortName) {
    const next = ALL_EFFORTS.filter(e => e === level ? !model.efforts.includes(e) : model.efforts.includes(e))
    return saveLevels(model.id, next)
  }

  function recommend(model: ProviderModelView, level: EffortName | '' = '') {
    return saveLevels(model.id, [...model.efforts], level)
  }

  return { enabledModels, defaultModel, toggleDefault, setEffort: defaults.setEffort, toggleLevel, recommend }
}
