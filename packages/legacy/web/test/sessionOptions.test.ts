// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { createPinia, setActivePinia } from 'pinia'
import { effectScope, nextTick, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSessionDefaults, type SessionDefaults } from '~/composables/session/useSessionDefaults'
import { useSessionOptions } from '~/composables/session/useSessionOptions'
import { AcpAgentSchema, SessionFeature } from '~/gen/harness/agent/v1/acp_pb'
import { useSessionStore } from '~/stores/session.store'

const SESSION_DEFAULTS_KEY = 'harness-new-session'
let scope: ReturnType<typeof effectScope>

beforeEach(() => {
  setActivePinia(createPinia())
  scope = effectScope()
  const prefs = ref<SessionDefaults>({})
  vi.stubGlobal('useState', () => prefs)
  useSessionStore().models = [
    { id: 'one', displayName: 'First', provider: 'test', contextWindow: 0, price: '', efforts: ['low', 'medium', 'high'], defaultEffort: 'high' },
    { id: 'two', provider: 'test', contextWindow: 0, price: '', efforts: ['low', 'medium'] },
    { id: 'three', provider: 'test', contextWindow: 0, price: '', efforts: [] }
  ]
})

afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
  localStorage.clear()
})

function draft(prefs: SessionDefaults, forked = ref<boolean>(false)) {
  localStorage.setItem(SESSION_DEFAULTS_KEY, JSON.stringify(prefs))
  const options = scope.run(() => useSessionOptions(() => forked.value))!
  options.restore()
  return options
}

it('shows the first model without making it explicit and keeps recommendations out of saved choices', () => {
  const options = draft({ cwd: '/old', worktree: true, effort: 'low' })
  expect(options.model.value).toBe('')
  expect(options.controls.value).toMatchObject({ model: 'one', label: 'First', effort: 'high' })
  options.worktree.value = false
  options.remember(false)
  const { prefs } = useSessionDefaults()
  expect(prefs.value).toMatchObject({ model: '', worktree: true, effort: 'low' })
  expect(prefs.value).not.toHaveProperty('cwd')
  expect(prefs.value).not.toHaveProperty('effortByModel')
})

it('shares per-model effort with settings and retains a concurrent update from another window', async () => {
  const options = draft({ effortByModel: { one: 'medium' } })
  const settings = useSessionDefaults()
  expect(options.controls.value.effort).toBe('medium')
  options.pickEffort('low')
  expect(settings.effortOf(useSessionStore().models[0]!)).toBe('low')
  localStorage.setItem(SESSION_DEFAULTS_KEY, JSON.stringify({ effortByModel: { one: 'low', two: 'medium' } }))
  options.pickModel('two', '')
  await nextTick()
  expect(options.serverEffort.value).toBe('medium')
  options.pickModel('three', '')
  await nextTick()
  expect(options.resolveChoice().effort).toBeUndefined()
  options.remember(true)
  expect(settings.prefs.value).toMatchObject({ effort: 'low', effortByModel: { one: 'low', two: 'medium' } })
})

it('waits for the agent catalog and respects its capabilities and server-only forks', async () => {
  const store = useSessionStore()
  const forked = ref<boolean>(false)
  const options = draft({ engine: 'acp:test', model: 'gone', acpMode: 'gone', worktree: true }, forked)
  expect(options.controls.value.model).toBe('gone')
  store.acpAgents = [create(AcpAgentSchema, {
    engine: 'acp:test', selectable: true, models: [{ id: 'one', name: 'Agent model' }],
    modes: [{ id: 'plan', name: 'Plan' }], currentModeId: 'plan',
    efforts: [{ id: 'deep', name: 'Deep' }], unsupportedFeatures: [SessionFeature.WORKTREE]
  })]
  store.acpLoaded = true
  await nextTick()
  expect(options.controls.value).toMatchObject({ model: 'one', label: 'Agent model', acpModes: { current: 'plan' } })
  options.pickEffort('deep')
  expect(options.resolveChoice({ baseRef: 'main' })).toMatchObject({
    engine: 'acp:test', worktree: undefined, mode: undefined, effort: undefined, acpModeId: undefined, acpEffortId: 'deep'
  })
  options.worktree.value = false
  options.remember(true)
  expect(useSessionDefaults().prefs.value).toMatchObject({ worktree: true, acpEffort: 'deep' })
  forked.value = true
  await nextTick()
  expect(options.controls.value).toMatchObject({ modelEngine: '', label: 'First', scope: { kind: 'server' } })
  expect(options.resolveChoice({ baseRef: 'main' }).worktree).toEqual({ baseRef: 'main' })
})

it('reconciles a changed permission policy while the form is open', async () => {
  const options = draft({ mode: 'plan' })
  expect(options.mode.value).toBe('plan')
  useSessionStore().disabledModes = ['plan']
  await nextTick()
  expect(options.mode.value).toBe('default')
})

it('does not offer guessed levels while the provider has no effort list', () => {
  const model = useSessionStore().models[0]!
  delete model.efforts
  const options = draft({ effort: 'high' })
  expect(options.controls.value.efforts).toEqual([])
  expect(options.resolveChoice().effort).toBeUndefined()
})
