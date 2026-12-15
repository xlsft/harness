// @vitest-environment happy-dom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent, h, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ComposerFrame from '~/components/composer/Frame.vue'
import { createSessionState, sessionMeta } from '~/lib/session/reducer'
import type { SessionState } from '~/lib/session/types'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import { MODELS } from '~~/modules/rpc/runtime/scenario'
import { tt } from '~~/modules/locales/runtime'

const states = new Map<string, unknown>()
const BoxStub = defineComponent({
  props: { busy: Boolean, suggestion: { type: String, default: '' } },
  setup(props, { expose }) {
    expose({ focusEnd: () => {} })
    return () => h('div', { 'data-next-prompt': true }, props.suggestion)
  }
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

let store: ReturnType<typeof reactive>
let session: SessionState
let wrapper: VueWrapper | undefined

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
  vi.stubGlobal('MENTION_EXTRAS', [])
  vi.stubGlobal('composerFile', (file: File) => ({ file }))
  vi.stubGlobal('fileMentionOptions', () => [])
  vi.stubGlobal('composerRoute', () => undefined)
  store = reactive({
    models: [MODELS[0]!],
    drafts: {} as Record<string, string>,
    draftFiles: {} as Record<string, File[]>,
    mcpCommands: async () => [],
    interrupt: vi.fn(),
    suggestNextPrompt: vi.fn(async () => 'Run the focused tests')
  })
  vi.stubGlobal('useSessionStore', () => store)
  const transport = new MockTransport({ tick: 0 })
  const info = (await transport.listSessions()).find(s => s.id === 's-proto')!
  session = reactive(createSessionState(info.id, sessionMeta(info)))
  session.meta.status = 'idle'
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
})

async function mountComposer() {
  wrapper = mount(ComposerFrame, {
    props: { session },
    global: {
      components: { ComposerBox: BoxStub, ComposerFooter: { template: '<footer />' } },
      stubs: { UiIcon: true, UiButton: true, LimitsBanner: true, SessionGoal: true, SessionDelegate: true, ComposerComputer: true, ComposerRecording: true },
      mocks: { tt }
    }
  })
  await flushPromises()
}

describe('composer turn controls', () => {
  it('keeps Stop available through input requests and targets the displayed session', async () => {
    await mountComposer()
    const box = wrapper!.getComponent(BoxStub)
    expect(box.props('busy')).toBe(false)
    session.meta.status = 'working'
    await nextTick()
    expect(box.props('busy')).toBe(true)
    session.meta.status = 'needs_input'
    await nextTick()
    expect(box.props('busy')).toBe(true)
    box.vm.$emit('stop')
    expect(store.interrupt).toHaveBeenCalledExactlyOnceWith(session.meta.id)
    session.meta.status = 'waiting_for_connection'
    await nextTick()
    expect(box.props('busy')).toBe(false)
  })
})

describe('next-prompt suggestion in the composer', () => {
  it('shows the auxiliary answer only while the session is idle', async () => {
    await mountComposer()
    expect(wrapper!.get('[data-next-prompt]').text()).toBe('Run the focused tests')
    expect(store.suggestNextPrompt).toHaveBeenCalledWith('s-proto')
  })

  it('discards an answer that arrives after a new turn starts', async () => {
    const pending = deferred<string>()
    store.suggestNextPrompt = vi.fn(() => pending.promise)
    await mountComposer()
    session.meta.status = 'working'
    pending.resolve('stale suggestion')
    await flushPromises()
    expect(wrapper!.get('[data-next-prompt]').text()).toBe('')
  })

  it('discards an answer that arrives after the draft changes', async () => {
    const pending = deferred<string>()
    store.suggestNextPrompt = vi.fn(() => pending.promise)
    await mountComposer()
    store.drafts['s-proto'] = 'a different next step'
    await nextTick()
    pending.resolve('stale suggestion')
    await flushPromises()
    expect(wrapper!.get('[data-next-prompt]').text()).toBe('')
  })

  it('does not request suggestions for ACP sessions', async () => {
    session.meta.engine = 'acp:codex-acp'
    await mountComposer()
    expect(store.suggestNextPrompt).not.toHaveBeenCalled()
    expect(wrapper!.get('[data-next-prompt]').text()).toBe('')
  })
})
