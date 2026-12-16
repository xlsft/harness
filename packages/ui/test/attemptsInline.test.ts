// @vitest-environment happy-dom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useHostsStore } from '~/stores/hosts.store'
import { useSessionStore } from '~/stores/session.store'
import { markRaw, computed, nextTick, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TranscriptAttempts from '~/components/transcript/Attempts.vue'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import { tt } from '~~/modules/locales/runtime'

const states = new Map<string, unknown>()
let wrapper: VueWrapper | undefined
let transport: MockTransport
let groupId: string
const view = ref('')
const notify = vi.fn()

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  view.value = ''
  notify.mockClear()
  states.clear()
  transport = new MockTransport({ tick: 0 })
  const group = await transport.hosts().startAttempts({ hostId: '', count: 2, prompt: 'compare two fixes', title: '', repositoryKey: '', baseRef: 'main', model: '', testCommand: '', parallel: 2, budgetUsd: 0, cwd: '/tmp', idempotencyKey: 'inline' })
  groupId = group.id
  setActivePinia(createPinia())
  useSessionStore().transport = markRaw(transport)
  vi.stubGlobal('useHostsStore', useHostsStore)
  const store = { transport, sessions: {}, isSessionMissing: () => true, refreshList: vi.fn(async () => {}), openLinked: vi.fn() }
  for (const [name, fn] of Object.entries({ ref, computed, watch })) vi.stubGlobal(name, fn)
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useSessionStore', () => store)
  vi.stubGlobal('useRoute', () => ({ query: { group: groupId } }))
  vi.stubGlobal('useToast', () => ({ add: notify }))
  vi.stubGlobal('useAttemptsView', () => view)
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
  vi.useRealTimers()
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
    const original = await transport.hosts().getGroup(groupId)
    const first = { ...original, attempts: [{ ...original.attempts[0]!, sessionId: 'old' }] }
    const next = { ...original, id: 'next', prompt: 'another comparison' }
    vi.spyOn(useHostsStore(), 'getGroup').mockResolvedValueOnce(first).mockResolvedValue(next)
    const delayed = Promise.withResolvers<boolean>()
    const openLinked = vi.fn((_id: string, _source: string, _signal: AbortSignal) => delayed.promise)
    vi.stubGlobal('useSessionStore', () => ({ sessions: {}, isSessionMissing: () => true, refreshList: vi.fn(), openLinked }))
    const page = await render()
    await page.findAll('button').find(button => button.text() === 'Open')!.trigger('click')
    expect(openLinked).toHaveBeenCalledWith('old', 'work', expect.any(AbortSignal))
    if (operation === 'switch') view.value = next.id
    await flushPromises()
    expect(openLinked.mock.calls[0]![2].aborted).toBe(operation === 'switch')
    delayed.resolve(operation !== 'reconnect')
    await flushPromises()
    if (operation === 'accepted') {
      expect(view.value).toBe('')
      expect(navigateTo).toHaveBeenCalledWith('/')
      return
    }
    expect(view.value).toBe(operation === 'switch' ? next.id : groupId)
    if (operation === 'switch') expect(page.text()).toContain(next.prompt)
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it.each(['success', 'failure'])('drops late reads after switching groups (%s)', async (outcome) => {
    const original = await transport.hosts().getGroup(groupId)
    const delayed = Promise.withResolvers<typeof original>()
    const next = { ...original, id: 'next', prompt: 'another comparison' }
    vi.spyOn(useHostsStore(), 'getGroup').mockReturnValueOnce(delayed.promise).mockResolvedValue(next)
    const page = await render()
    view.value = next.id
    await flushPromises()
    if (outcome === 'success') delayed.resolve(original)
    else delayed.reject(new Error('Late failure'))
    await flushPromises()
    expect(page.text()).toContain(next.prompt)
    expect(page.find('[role="alert"]').exists()).toBe(false)
  })

  it('keeps confirmed changes when earlier polls finish late and resumes polling on schedule', async () => {
    // Keep and Discard mutate the mock's backing object. RPC callers receive separate snapshots.
    const hosts = useHostsStore()
    vi.spyOn(hosts, 'keepAttempt').mockImplementation(async (id, index) => structuredClone(await transport.hosts().keepAttempt(id, index)))
    vi.spyOn(hosts, 'discardAttempts').mockImplementation(async id => structuredClone(await transport.hosts().discardAttempts(id)))
    const page = await render()
    const read = vi.spyOn(hosts, 'getGroup')
    const click = async (label: string) => {
      await page.findAll('button').find(button => button.text() === label)!.trigger('click')
      await flushPromises()
    }
    for (const action of ['keep', 'discard']) {
      const snapshot = structuredClone(await transport.hosts().getGroup(groupId))
      const poll = Promise.withResolvers<typeof snapshot>()
      read.mockReturnValueOnce(poll.promise)
      await vi.advanceTimersByTimeAsync(3000)
      if (action === 'keep') await click('Keep this one')
      else {
        await click('Discard the others…')
        await click('Discard them for good')
      }
      poll.resolve(snapshot)
      await flushPromises()
      expect(page.text()).toContain('Kept')
      expect(page.findAll('[data-attempts-compare] section')).toHaveLength(action === 'keep' ? 2 : 1)
    }
    await vi.advanceTimersByTimeAsync(3000)
    expect(read).toHaveBeenCalledTimes(3)
    page.unmount()
    wrapper = undefined
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ignores a delayed discard response and its toast after leaving the group', async () => {
    const kept = await transport.hosts().keepAttempt(groupId, 0)
    const pending = Promise.withResolvers<typeof kept>()
    vi.spyOn(useHostsStore(), 'discardAttempts').mockReturnValueOnce(pending.promise)
    const page = await render()
    const read = vi.spyOn(useHostsStore(), 'getGroup')
    await page.get('footer button').trigger('click')
    await page.get('footer button').trigger('click')
    await vi.advanceTimersByTimeAsync(3000)
    expect(read).not.toHaveBeenCalled()
    view.value = ''
    await nextTick()
    pending.resolve(kept)
    await flushPromises()
    expect(page.find('footer').exists()).toBe(false)
    expect(notify).not.toHaveBeenCalled()
  })
})
