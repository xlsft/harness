// @vitest-environment happy-dom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent, h, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ComposerFrame from '~/components/composer/Frame.vue'
import { createSessionState, sessionMeta } from '~/lib/session/reducer'
import type { SessionState } from '~/lib/session/types'
import { MockTransport } from '~~/test/fixtures/transport'
import { MODELS } from '~~/test/fixtures/session/scenario'
import { tt } from '~~/modules/locales/runtime'

const connection = reactive({ version: 1 })
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))

const states = new Map<string, unknown>()
const BoxStub = defineComponent({
  props: { busy: Boolean, text: String, mode: String, files: Array, error: Boolean, suggestion: { type: String, default: '' } },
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
  connection.version = 1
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

describe('session draft delivery', () => {
  it('retries a rejected message once without clearing the next draft', async () => {
    const pending = Promise.withResolvers<undefined>()
    store.send = vi.fn().mockReturnValueOnce(pending.promise)
    await mountComposer()
    const box = wrapper!.getComponent(BoxStub)
    box.vm.$emit('update:text', 'first')
    box.vm.$emit('submit')
    await flushPromises()
    box.vm.$emit('update:text', 'next')
    pending.reject(new Error('rejected'))
    await flushPromises()
    expect(box.props('text')).toBe('next')
    expect(box.props('error')).toBe(true)
    box.vm.$emit('retry')
    box.vm.$emit('retry')
    await flushPromises()
    expect(store.send).toHaveBeenCalledTimes(2)
    expect(store.send).toHaveBeenLastCalledWith('s-proto', 'first', [])
    expect(box.props('text')).toBe('next')
  })

  it('restores a refused shell command and keeps a later edit when retrying it', async () => {
    store.runShell = vi.fn().mockRejectedValueOnce(new Error('refused'))
    await mountComposer()
    const box = wrapper!.getComponent(BoxStub)
    box.vm.$emit('update:mode', 'shell')
    box.vm.$emit('update:text', ' pwd ')
    box.vm.$emit('submit')
    await flushPromises()
    expect(box.props('mode')).toBe('shell')
    expect(box.props('text')).toBe('pwd')
    box.vm.$emit('update:text', 'next')
    box.vm.$emit('retry')
    await flushPromises()
    expect(store.runShell).toHaveBeenCalledTimes(2)
    expect(store.runShell).toHaveBeenLastCalledWith('s-proto', 'pwd')
    expect(box.props('text')).toBe('next')
    expect(box.props('error')).toBe(false)
  })

  it('allows a second queued message while the first is pending and retains its retry', async () => {
    const pending = Promise.withResolvers<undefined>()
    store.send = vi.fn().mockReturnValueOnce(pending.promise)
    await mountComposer()
    const box = wrapper!.getComponent(BoxStub)
    box.vm.$emit('update:text', 'first')
    box.vm.$emit('submit')
    await flushPromises()
    box.vm.$emit('update:text', 'second')
    box.vm.$emit('submit')
    await flushPromises()
    expect(store.send).toHaveBeenCalledTimes(2)
    pending.reject(new Error('rejected'))
    await flushPromises()
    expect(box.props('error')).toBe(true)
    box.vm.$emit('retry')
    await flushPromises()
    expect(store.send).toHaveBeenLastCalledWith('s-proto', 'first', [])
  })

  it('keeps independent retries without dispatching the next failure on double click', async () => {
    store.send = vi.fn().mockRejectedValueOnce(new Error('one')).mockRejectedValueOnce(new Error('two'))
    await mountComposer()
    const box = wrapper!.getComponent(BoxStub)
    for (const text of ['first', 'second']) {
      box.vm.$emit('update:text', text)
      box.vm.$emit('submit')
      await flushPromises()
    }
    box.vm.$emit('retry')
    box.vm.$emit('retry')
    await flushPromises()
    expect(store.send).toHaveBeenCalledTimes(3)
    expect(store.send).toHaveBeenLastCalledWith('s-proto', 'first', [])
    expect(box.props('text')).toBe('second')
    box.vm.$emit('retry')
    await flushPromises()
    expect(store.send).toHaveBeenLastCalledWith('s-proto', 'second', [])
    expect(box.props('text')).toBe('')
    expect(box.props('error')).toBe(false)
  })

  it('does not dispatch an attachment to a replacement connection', async () => {
    const pending = Promise.withResolvers<ArrayBuffer>()
    const file = new File(['a'], 'a.txt', { type: 'text/plain' })
    store.account = { server: 'https://example.test' }
    store.userEmail = 'me@example.test'
    const read = vi.spyOn(file, 'arrayBuffer').mockReturnValue(pending.promise)
    store.send = vi.fn()
    await mountComposer()
    const box = wrapper!.getComponent(BoxStub)
    box.vm.$emit('update:files', [{ name: file.name, size: file.size, file }])
    box.vm.$emit('submit')
    expect(read).toHaveBeenCalledOnce()
    connection.version++
    pending.resolve(new ArrayBuffer(1))
    await flushPromises()
    expect(store.send).not.toHaveBeenCalled()
    expect(box.props('files')).toMatchObject([{ name: 'a.txt' }])
    expect(box.props('error')).toBe(false)
  })
})
