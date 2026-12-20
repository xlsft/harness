// @vitest-environment happy-dom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '~/stores/session.store'
import { markRaw, computed, shallowRef, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TranscriptAttempts from '~/components/transcript/Attempts.vue'
import { MockTransport } from '~~/test/fixtures/transport'
import { tt } from '~~/modules/locales/runtime'

const states = new Map<string, unknown>()
let wrapper: VueWrapper | undefined
let transport: MockTransport
let groupId: string
const view = ref('')

beforeEach(async () => {
  view.value = ''
  states.clear()
  transport = new MockTransport({ tick: 0 })
  const group = transport.attempts.start('old', 'compare two fixes')
  view.value = group.id
  groupId = group.id
  setActivePinia(createPinia())
  useSessionStore().transport = markRaw(transport)
  const store = { transport, sessions: {}, isSessionMissing: () => true, refreshList: vi.fn(async () => {}), openLinked: vi.fn() }
  for (const [name, fn] of Object.entries({ ref, shallowRef, computed, watch })) vi.stubGlobal(name, fn)
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useSessionStore', () => store)
  vi.stubGlobal('useRoute', () => ({ query: { get group() {
    return view.value
  } } }))
  vi.stubGlobal('navigateTo', vi.fn())
  vi.stubGlobal('useState', (key: string, init: () => unknown) => {
    if (!states.has(key)) states.set(key, ref(init()))
    return states.get(key)
  })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function render() {
  wrapper = mount(TranscriptAttempts, {
    global: { stubs: { UiButton: { template: '<button><slot /></button>' }, UiLoader: true, DiffPane: true }, mocks: { tt } }
  })
  await flushPromises()
  return wrapper
}

describe('inline attempts comparison', () => {
  it('renders as a page with Keep/Discard and no creation modal', async () => {
    const wrapper = await render()
    expect(wrapper.find('u-modal').exists()).toBe(false)
    expect(wrapper.find('[data-attempts-form]').exists()).toBe(false)
    expect(wrapper.find('[data-attempts-compare]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Keep this one')
    expect(wrapper.text()).not.toContain('Best of N…')
  })

  it.each(['switch', 'reconnect', 'accepted'])('respects the selection outcome after opening an attempt (%s)', async (operation) => {
    const next = transport.attempts.start('next', 'another comparison')
    const delayed = Promise.withResolvers<boolean>()
    const openLinked = vi.fn((_id: string, _source: string, _signal: AbortSignal) => delayed.promise)
    vi.stubGlobal('useSessionStore', () => ({ sessions: {}, isSessionMissing: () => true, refreshList: vi.fn(), openLinked }))
    const page = await render()
    await page.findAll('button').find(button => button.text() === 'Open')!.trigger('click')
    expect(openLinked).toHaveBeenCalledWith('old-0', 'work', expect.any(AbortSignal))
    if (operation === 'switch') view.value = next.id
    await flushPromises()
    expect(openLinked.mock.calls[0]![2].aborted).toBe(operation === 'switch')
    delayed.resolve(operation !== 'reconnect')
    await flushPromises()
    if (operation === 'accepted') {
      expect(navigateTo).toHaveBeenCalledWith('/')
      return
    }
    expect(view.value).toBe(operation === 'switch' ? next.id : groupId)
    if (operation === 'switch') expect(page.text()).toContain(next.prompt)
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('streams the selection and waits for confirmation before deleting other attempts', async () => {
    const page = await render()
    async function click(text: string) {
      await page.findAll('button').find(button => button.text() === text)!.trigger('click')
      await flushPromises()
    }
    await click('Keep this one')
    expect(page.text()).toContain('Kept')
    await click('Discard the others…')
    expect(page.text()).toContain('attempt-1')
    await click('Discard them for good')
    expect(page.text()).not.toContain('attempt-1')
    expect(page.text()).toContain('attempt-0')
  })
})
