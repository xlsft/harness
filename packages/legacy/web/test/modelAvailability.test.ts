// @vitest-environment happy-dom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { create } from '@bufbuild/protobuf'
import { ModelSchema } from '~/gen/harness/llm/v1/gateway_pb'
import { AcpModeSchema } from '~/gen/harness/agent/v1/acp_pb'
import { MODES } from '~/utils/composer'
import ComposerEffort from '~/components/composer/Effort.vue'
import ComposerModels from '~/components/composer/Models.vue'
import UiPicker from '../modules/ui/components/overlay/picker/Picker.vue'
import UiInput from '../modules/ui/components/form/input/Input.vue'
import UiMenu from '../modules/ui/components/overlay/menu/Menu.vue'
import UiMenuItem from '../modules/ui/components/overlay/menu-item/MenuItem.vue'
import ComposerFrame from '~/components/composer/Frame.vue'
import ComposerSessionControls from '~/components/composer/SessionControls.vue'
import { createSessionState, sessionMeta } from '~/lib/session/reducer'
import type { SessionState } from '~/lib/session/types'
import { MockTransport } from '~~/test/fixtures/transport'
import { MODELS } from '~~/test/fixtures/session/scenario'
import type { ModelInfo } from '~~/modules/rpc/runtime/types'
import { tt } from '~~/modules/locales/runtime'

vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => ({ version: 1 }) }))

const states = new Map<string, unknown>()

function makeStore(models: ModelInfo[]) {
  return reactive({
    models,
    drafts: {} as Record<string, string>,
    draftFiles: {} as Record<string, File[]>,
    fork: vi.fn(async () => 'child'),
    refreshModels: vi.fn(async () => {}),
    quietly: (p: Promise<unknown>) => p.catch(() => {}),
    mcpCommands: async () => [],
    availableModes: []
  })
}

const ButtonStub = defineComponent({
  setup(_, { slots }) {
    return () => h('button', slots.default?.())
  }
})

const ComposerBoxStub = defineComponent({
  setup(_, { slots }) {
    return () => h('section', [
      slots.top?.(),
      slots.instead ? h('div', { class: 'instead' }, slots.instead()) : h('textarea', { 'aria-label': 'Message' }),
      slots.bottom?.()
    ])
  }
})

const PopoverStub = defineComponent({
  setup(_, { slots }) {
    return () => h('div', slots.default?.())
  }
})

let store: ReturnType<typeof makeStore>
let session: SessionState
let wrapper: VueWrapper | undefined

async function mountComposer() {
  wrapper = mount(ComposerFrame, {
    props: { session },
    global: {
      components: { ComposerBox: ComposerBoxStub, ComposerFooter: { template: '<footer />' }, UiButton: ButtonStub },
      mocks: { tt },
      stubs: {
        UiIcon: true,
        LimitsBanner: true,
        SessionGoal: true,
        SessionDelegate: true,
        ComposerComputer: true,
        ComposerRecording: true
      }
    }
  })
  await flushPromises()
}

beforeEach(async () => {
  states.clear()
  localStorage.clear()
  for (const [name, fn] of Object.entries({ ref, computed, watch, nextTick, onBeforeUnmount, onMounted })) vi.stubGlobal(name, fn)
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useState', (key: string, init: () => unknown) => {
    if (!states.has(key)) states.set(key, ref(init()))
    return states.get(key)
  })
  vi.stubGlobal('useQuoteRequests', () => ({ reply: ref('') }))
  vi.stubGlobal('useSlashMenu', () => ref([]))
  vi.stubGlobal('usePickerRequest', () => ref(''))
  vi.stubGlobal('MENTION_EXTRAS', [])
  vi.stubGlobal('composerFile', (file: File) => ({ file }))
  vi.stubGlobal('fileMentionOptions', () => [])
  const transport = new MockTransport({ tick: 0 })
  const info = (await transport.listSessions()).find(s => s.id === 's-proto')!
  session = createSessionState(info.id, sessionMeta(info))
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
})

it('forks an ended session once and allows retry after a refusal', async () => {
  store = makeStore([])
  store.fork.mockRejectedValueOnce(new Error('not connected'))
  session.meta.status = 'ended'
  vi.stubGlobal('useSessionStore', () => store)
  await mountComposer()
  const button = wrapper!.get('button')
  await Promise.all([button.trigger('click'), button.trigger('click')])
  await flushPromises()
  expect(store.fork).toHaveBeenCalledExactlyOnceWith(session.meta.id)
  expect(wrapper!.get('[role="alert"]').text()).toContain('Could not fork')
  await button.trigger('click')
  await flushPromises()
  expect(store.fork).toHaveBeenCalledTimes(2)
  expect(wrapper!.find('[role="alert"]').exists()).toBe(false)
})

describe('composer model availability', () => {
  it('replaces the field with an error when no models are available', async () => {
    store = makeStore([])
    session.meta.model = 'removed-model'
    vi.stubGlobal('useSessionStore', () => store)
    await mountComposer()

    expect(wrapper!.get('[role="alert"]').text()).toContain('No models are available')
    expect(wrapper!.get('[role="alert"]').attributes('aria-disabled')).toBe('true')
    expect(wrapper!.find('textarea[aria-label="Message"]').exists()).toBe(false)
    await wrapper!.get('button').trigger('click')
    expect(store.refreshModels).toHaveBeenCalledOnce()
  })

  it('blocks sending on a stale model but keeps manual model selection possible', async () => {
    store = makeStore([MODELS[0]!])
    session.meta.model = 'removed-model'
    vi.stubGlobal('useSessionStore', () => store)
    await mountComposer()

    expect(wrapper!.get('[role="alert"]').text()).toContain('This session\'s model is unavailable')
    expect(wrapper!.find('textarea[aria-label="Message"]').exists()).toBe(false)
    expect(wrapper!.find('button').exists()).toBe(false)
  })

  it('does not apply server catalog state to ACP sessions', async () => {
    store = makeStore([])
    session.meta.engine = 'acp:codex-acp'
    session.meta.model = 'agent-model'
    vi.stubGlobal('useSessionStore', () => store)
    await mountComposer()

    expect(wrapper!.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper!.find('textarea[aria-label="Message"]').exists()).toBe(true)
  })
})

describe('model selector availability', () => {
  it('is disabled only while a Harness session has no online server models', async () => {
    store = makeStore([])
    vi.stubGlobal('useSessionStore', () => store)
    wrapper = mount(ComposerSessionControls, {
      props: {
        model: 'removed-model',
        label: 'removed-model',
        efforts: [],
        scope: { kind: 'session', engine: 'harness', acp: null }
      },
      global: {
        components: { UPopover: PopoverStub, UiMenu, ComposerEffort },
        mocks: { tt },
        stubs: { ComposerModels: true, UiLevelSlider: true }
      }
    })
    const button = wrapper.get('button[aria-label="Model"]')
    expect(button.attributes('disabled')).toBeDefined()

    store.models.push(MODELS[0]!)
    await nextTick()
    expect(button.attributes('disabled')).toBeUndefined()

    store.models.splice(0)
    await wrapper.setProps({ scope: { kind: 'session', engine: 'acp:codex-acp', acp: null } })
    expect(button.attributes('disabled')).toBeUndefined()
  })
})

it('uses the active engine’s mode list and closes the picker after a selection', async () => {
  vi.stubGlobal('useSessionStore', () => ({ ...makeStore([]), availableModes: MODES }))
  wrapper = mount(ComposerSessionControls, {
    props: { model: 'm', label: 'Model', efforts: [{ id: 'low', label: 'Low' }, { id: 'high', label: 'High' }], effort: 'low', recommended: 'high', mode: 'auto' },
    global: {
      components: { ComposerEffort, UiPicker, UiMenu, UiMenuItem },
      mocks: { tt },
      stubs: {
        ComposerModels: true,
        UiIcon: true,
        UPopover: {
          props: ['open'],
          emits: ['update:open'],
          template: `<div><div @click="$emit('update:open', !open)"><slot /></div><slot v-if="open" name="content" /></div>`
        }
      }
    }
  })
  const effort = wrapper.get('button[aria-label="Effort"]')
  await effort.trigger('click')
  const range = wrapper.get('input[type="range"]')
  expect(range.attributes('aria-valuetext')).toBe('Low')
  const marks = wrapper.get('.effort-track .justify-between')
  const ticks = marks.findAll('span')
  expect(ticks).toHaveLength(2)
  expect(ticks[0]!.classes()).toEqual(expect.arrayContaining(['h-1.5', 'opacity-45']))
  expect(ticks[1]!.classes()).toEqual(expect.arrayContaining(['h-3.5', 'opacity-90']))
  await range.setValue('1')
  expect(wrapper.emitted('update:effort')).toEqual([['high']])
  await wrapper.setProps({ effort: 'high' })
  expect(range.attributes('aria-valuetext')).toBe('High · Recommended')
  expect(effort.classes()).toContain('text-accent!')
  expect(wrapper.get('.text-accent').text()).toBe('High')
  expect(marks.classes()).toContain('opacity-0')
  expect(wrapper.find('.effort-flow').exists()).toBe(true)
  await wrapper.setProps({ efforts: [{ id: 'low', label: 'Low' }, { id: 'high', label: 'High' }, { id: 'deep', label: 'Deep' }] })
  expect(wrapper.find('.effort-flow').exists()).toBe(false)
  expect(effort.classes()).not.toContain('text-accent!')
  expect(marks.classes()).not.toContain('opacity-0')
  expect(ticks[0]!.classes()).toContain('bg-on-accent')
  await wrapper.setProps({ effort: 'deep' })
  expect(wrapper.find('.effort-flow').exists()).toBe(true)
  await wrapper.setProps({ efforts: [{ id: 'deep', label: 'Deep' }] })
  expect(range.attributes('disabled')).toBeDefined()
  expect(wrapper.find('.effort-flow').exists()).toBe(false)
  await wrapper.get('button[aria-label="Permission mode"]').trigger('click')
  expect(wrapper.get('[aria-checked="true"]').text()).toContain('Auto')
  await wrapper.get('[role="menuitemradio"]').trigger('click')
  expect(wrapper.emitted('update:mode')).toEqual([['default']])
  expect(wrapper.find('[role="menu"]').exists()).toBe(false)

  await wrapper.setProps({ acpModes: { current: 'auto', modes: [create(AcpModeSchema, { id: 'auto', name: 'Agent auto' })] } })
  await wrapper.get('button[aria-label="Agent mode"]').trigger('click')
  expect(wrapper.findAll('[role="menuitemradio"]')).toHaveLength(1)
  await wrapper.get('[aria-checked="true"]').trigger('click')
  expect(wrapper.emitted('update:acpMode')).toEqual([['auto']])
  expect(wrapper.find('[role="menu"]').exists()).toBe(false)
  await wrapper.setProps({ acpModes: { current: '', modes: [] } })
  expect(wrapper.find('button[aria-label$="mode"]').exists()).toBe(false)
})

it('filters model menu items and picks the matching server model', async () => {
  vi.stubGlobal('useSessionStore', () => makeStore(MODELS))
  wrapper = mount(ComposerSessionControls, {
    props: { model: 'glm-4.6', label: 'GLM', scope: { kind: 'server' }, efforts: [] },
    global: {
      components: { ComposerEffort, UiMenu, UiMenuItem, ComposerModels, UiInput },
      mocks: { tt },
      stubs: {
        UiIcon: true,
        UiLevelSlider: true,
        UPopover: { template: '<div><slot /><slot name="content" /></div>' }
      }
    }
  })
  expect(wrapper.get('[role="menu"] [aria-checked="true"]').text()).toContain('glm-4.6')
  await wrapper.get('button[aria-pressed="false"]').trigger('click')
  expect(wrapper.emitted('update:model')).toBeUndefined()
  await wrapper.get('button[aria-pressed="true"]').trigger('click')
  expect(wrapper.emitted('update:model')).toBeUndefined()
  await wrapper.get('input').setValue('sonnet')
  const choices = wrapper.findAll('[role="menuitemradio"]')
  expect(choices).toHaveLength(1)
  await choices[0]!.trigger('click')
  expect(wrapper.emitted('update:model')).toEqual([['claude-sonnet-5-5', '']])
})

it('uses the gateway catalog in the shared picker without refreshing desktop models', async () => {
  const desktop = makeStore(MODELS)
  vi.stubGlobal('useSessionStore', () => desktop)
  const model = create(ModelSchema, {
    id: 'web-only', providerName: 'Hosted', displayName: 'Browser model',
    contextWindow: 128000n, pricing: { input: 1, output: 3 }
  })
  wrapper = mount(ComposerSessionControls, {
    props: { model: model.id, label: model.displayName, catalog: [model], scope: { kind: 'server' }, efforts: [] },
    global: {
      components: { ComposerEffort, UiMenu, UiMenuItem, ComposerModels, UiInput },
      mocks: { tt },
      stubs: { UiIcon: true, UPopover: { template: '<div><slot /><slot name="content" /></div>' } }
    }
  })
  await wrapper.get('button[aria-label="Model"]').trigger('click')
  expect(desktop.refreshModels).not.toHaveBeenCalled()
  expect(wrapper.text()).toContain('Hosted')
  expect(wrapper.findAll('[role="menuitemradio"]')).toHaveLength(1)
  expect(wrapper.get('[aria-checked="true"]').text()).toContain('$1 / $3')
  await wrapper.get('input').setValue('browser')
  await wrapper.get('input').trigger('keydown.enter')
  expect(wrapper.emitted('update:model')).toEqual([[model.id, '']])
  await wrapper.setProps({ modelDisabled: true })
  expect(wrapper.get('button[aria-label="Model"]').attributes('disabled')).toBeDefined()
})
