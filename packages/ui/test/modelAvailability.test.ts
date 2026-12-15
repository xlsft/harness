// @vitest-environment happy-dom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent, h, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ComposerFrame from '~/components/composer/Frame.vue'
import ComposerSessionControls from '~/components/composer/SessionControls.vue'
import { createSessionState, sessionMeta } from '~/lib/session/reducer'
import type { SessionState } from '~/lib/session/types'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import { MODELS } from '~~/modules/rpc/runtime/scenario'
import type { ModelInfo } from '~~/modules/rpc/runtime/types'
import { tt } from '~~/modules/locales/runtime'

const states = new Map<string, unknown>()

function makeStore(models: ModelInfo[]) {
  return reactive({
    models,
    drafts: {} as Record<string, string>,
    draftFiles: {} as Record<string, File[]>,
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
  for (const [name, fn] of Object.entries({ ref, computed, watch, nextTick, onBeforeUnmount })) vi.stubGlobal(name, fn)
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
  vi.stubGlobal('composerRoute', () => undefined)
  const transport = new MockTransport({ tick: 0 })
  const info = (await transport.listSessions()).find(s => s.id === 's-proto')!
  session = createSessionState(info.id, sessionMeta(info))
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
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
        components: { UPopover: PopoverStub },
        mocks: { tt },
        stubs: { ComposerModels: true, ComposerEffort: true }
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
