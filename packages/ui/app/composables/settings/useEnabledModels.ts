import { computed } from 'vue'
import type { ProviderModelView, ProviderView } from '~/lib/providers/types'
import type { EffortName } from '~/lib/session/types'
import { ALL_EFFORTS, modelEfforts } from '~/utils/composer'
import type { ProviderMutations } from './useProviderCard'

/**
 * Coordinate per-browser defaults and the separate provider effort controls.
 * @param props Current provider and the card's mutation boundary.
 * @returns Enabled rows, selected defaults and actions for the supported and recommended levels.
 */
export function useEnabledModels(props: { provider: ProviderView } & ProviderMutations) {
  const sessions = useSessionStore()
  const defaults = useSessionDefaults()
  const providers = useProvidersStore()
  const preferredModel = computed<string | undefined>(() => defaults.prefs.value.engine ? undefined : defaults.prefs.value.model)
  const defaultModel = computed<string | undefined>(() => preferredModel.value || sessions.defaultModel || sessions.models[0]?.id)
  const catalog = computed(() => new Map(sessions.models.map(model => [model.id, model])))
  const levelsKey = (id: string) => `levels:${id}`
  const enabledModels = computed(() => props.provider.models.map((model) => {
    const entry = catalog.value.get(model.id)
    return { model, savingLevels: props.busy.has(levelsKey(model.id)), levels: entry ? modelEfforts(entry) : [], selected: entry && defaults.effortOf(entry) }
  }))

  function toggleDefault(id: string) {
    defaults.save('model', preferredModel.value === id ? '' : id)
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
