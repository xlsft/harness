// @vitest-environment happy-dom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useHostsStore } from '~/stores/hosts.store'
import { useSessionStore } from '~/stores/session.store'
import { markRaw, computed, onBeforeUnmount, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TranscriptAttempts from '~/components/transcript/Attempts.vue'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import { tt } from '~~/modules/locales/runtime'

const states = new Map<string, unknown>()
let wrapper: VueWrapper | undefined
let transport: MockTransport
let groupId: string

beforeEach(async () => {
  states.clear()
  transport = new MockTransport({ tick: 0 })
  const group = await transport.hosts().startAttempts({ hostId: '', count: 2, prompt: 'compare two fixes', title: '', repositoryKey: '', baseRef: 'main', model: '', testCommand: '', parallel: 2, budgetUsd: 0, cwd: '/tmp', idempotencyKey: 'inline' })
  groupId = group.id
  setActivePinia(createPinia())
  useSessionStore().transport = markRaw(transport)
  vi.stubGlobal('useHostsStore', useHostsStore)
  const store = { transport, sessions: {}, refreshList: vi.fn(async () => {}), openLinked: vi.fn() }
  for (const [name, fn] of Object.entries({ ref, computed, watch, onBeforeUnmount })) vi.stubGlobal(name, fn)
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useSessionStore', () => store)
  vi.stubGlobal('useRoute', () => ({ query: { group: groupId } }))
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  vi.stubGlobal('useAttemptsView', () => ref(''))
  vi.stubGlobal('navigateTo', vi.fn())
  vi.stubGlobal('useState', (key: string, init: () => unknown) => {
    if (!states.has(key)) states.set(key, ref(init()))
    return states.get(key)
  })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
})

describe('inline attempts comparison', () => {
  it('renders as a page with Keep/Discard and no creation modal', async () => {
    wrapper = mount(TranscriptAttempts, {
      global: { stubs: { UiButton: { template: '<button><slot /></button>' }, UiLoader: true, DiffPane: true }, mocks: { tt } }
    })
    await flushPromises()
    expect(wrapper.find('u-modal').exists()).toBe(false)
    expect(wrapper.find('[data-attempts-form]').exists()).toBe(false)
    expect(wrapper.find('[data-attempts-compare]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Keep this one')
    expect(wrapper.text()).not.toContain('Best of N…')
  })
})
