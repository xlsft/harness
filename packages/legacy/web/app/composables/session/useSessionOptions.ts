import { computed, ref, watch } from 'vue'
import { SessionFeature, type AcpAgent } from '~/gen/harness/agent/v1/acp_pb'
import { fitAcpChoice, newSessionAgentEffort, newSessionChoice, type ModelScope } from '~/lib/acp/modelChoices'
import type { EffortName, PermissionModeName } from '~/lib/session/types'
import { useSessionStore } from '~/stores/session.store'
import { fitMode, harnessEffortLevels, modelEfforts, startEffort } from '~/utils/composer'
import type { ModelInfo } from '~/lib/session/catalog'
import { useSessionDefaults } from './useSessionDefaults'

/**
 * Keep a new session's model, effort and permission controls consistent with the current catalog.
 * @param forked Whether the draft continues another machine's transcript using server models only.
 * @param cloud Whether sessions run inside a cloud instance without ACP access.
 * @returns Editable options, supported choices and persistence for this draft.
 */
export function useSessionOptions(forked: () => boolean, cloud: () => boolean = () => false) {
  const store = useSessionStore()
  const defaults = useSessionDefaults()
  const model = ref<string>('')
  const engine = ref<string>('')
  const acpMode = ref<string>('')
  const acpEffort = ref<string>('')
  const mode = ref<PermissionModeName>('auto')
  const worktree = ref<boolean>(false)
  const effort = ref<EffortName>('medium')
  // A recommended level never replaces the last level chosen by hand.
  let generalEffort: EffortName = 'medium'

  function fitChoice() {
    if ((forked() || cloud()) && engine.value) {
      engine.value = ''
      model.value = ''
    }
    if (!store.acpLoaded || !engine.value) return
    const fit = fitAcpChoice({ engine: engine.value, model: model.value }, store.acpAgents)
    engine.value = fit.engine
    model.value = fit.model
  }

  function fitStartEffort() {
    if (engine.value) return
    effort.value = startEffort({
      own: defaults.read().effortByModel?.[modelId.value],
      recommended: recommended.value,
      fallback: generalEffort,
      levels: efforts.value
    }) ?? effort.value
  }

  function resolveDefaults(hasFolder: boolean) {
    return {
      model: model.value,
      engine: engine.value,
      acpMode: acpMode.value,
      acpEffort: acpEffort.value,
      effort: generalEffort,
      mode: mode.value,
      ...(hasFolder && !noWorktree.value && { worktree: worktree.value })
    }
  }

  const methods = {
    restore() {
      const prefs = defaults.read()
      worktree.value = prefs.worktree ?? false
      model.value = prefs.model ?? ''
      engine.value = prefs.engine ?? ''
      acpMode.value = prefs.acpMode ?? ''
      acpEffort.value = prefs.acpEffort ?? ''
      fitChoice()
      generalEffort = prefs.effort ?? 'medium'
      fitStartEffort()
      mode.value = fitMode(prefs.mode ?? 'auto', store.disabledModes)
    },
    resolveChoice(branch?: Parameters<typeof newSessionChoice>[0]['worktree']) {
      return newSessionChoice({
        engine: engine.value,
        agent: agent.value,
        acpMode: acpMode.value,
        acpEffort: acpEffort.value,
        effort: serverEffort.value,
        mode: mode.value,
        worktree: branch
      })
    },
    prepareLocal(cwd: string, branch?: Parameters<typeof newSessionChoice>[0]['worktree']) {
      const accepted = resolveDefaults(!!cwd)
      return {
        request: { cwd, model: model.value, ...methods.resolveChoice(branch) },
        remember: () => defaults.remember(accepted)
      }
    },
    remember(hasFolder: boolean) {
      defaults.remember(resolveDefaults(hasFolder))
    },
    pickModel(id: string, from: string) {
      model.value = id
      engine.value = from
      acpMode.value = ''
      acpEffort.value = ''
    },
    pickEffort(level: string) {
      if (engine.value) {
        acpEffort.value = level
        return
      }
      generalEffort = level as EffortName
      effort.value = generalEffort
      defaults.setEffort(modelId.value, generalEffort)
    }
  }

  const agent = computed<AcpAgent | undefined>(() => engine.value ? store.acpAgents.find(a => a.engine === engine.value) : undefined)
  const noWorktree = computed<boolean>(() => !!agent.value?.unsupportedFeatures.includes(SessionFeature.WORKTREE))
  const modelId = computed<string>(() => engine.value ? model.value : model.value || store.models[0]?.id || '')
  const serverModel = computed<ModelInfo | undefined>(() => store.models.find(m => m.id === modelId.value))
  const efforts = computed<EffortName[]>(() => engine.value ? [] : modelEfforts(serverModel.value))
  const recommended = computed<EffortName | undefined>(() => engine.value ? undefined : serverModel.value?.defaultEffort)
  const serverEffort = computed<EffortName | undefined>(() => efforts.value.length ? effort.value : undefined)
  function resolveControls() {
    const current = agent.value
    const label = engine.value
      ? current?.models.find(m => m.id === model.value)?.name || model.value || current?.name || 'Agent'
      : serverModel.value?.displayName || modelId.value || 'default model'
    const choice = engine.value
      ? newSessionAgentEffort(current, acpEffort.value)
      : { levels: harnessEffortLevels(efforts.value), current: serverEffort.value, recommended: recommended.value }
    const scope: ModelScope = cloud() ? { kind: 'server', cloud: true } : { kind: forked() ? 'server' : 'new' }
    return {
      model: modelId.value,
      modelEngine: engine.value,
      label,
      scope,
      efforts: choice.levels,
      effort: choice.current,
      recommended: choice.recommended,
      mode: mode.value,
      acpModes: current ? { modes: current.modes, current: acpMode.value || current.currentModeId } : undefined
    }
  }

  const controls = computed<ReturnType<typeof resolveControls>>(resolveControls)

  watch(() => store.disabledModes, (disabled) => {
    mode.value = fitMode(mode.value, disabled)
  })
  watch([() => store.acpLoaded, () => store.acpAgents, forked, cloud], fitChoice)
  watch(agent, (current) => {
    if (!current) return
    if (!current.modes.some(m => m.id === acpMode.value)) acpMode.value = ''
    if (!current.efforts.some(e => e.id === acpEffort.value)) acpEffort.value = ''
  })
  watch([model, efforts, recommended], fitStartEffort)

  return { model, engine, mode, worktree, acpMode, serverEffort, noWorktree, controls, ...methods }
}
