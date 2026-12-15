// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import AgentsHistory from '~/components/agents/History.vue'

const agent = { id: 'worker', state: 'running', toolCalls: 1 } as const

function history() {
  const requests: ReturnType<typeof Promise.withResolvers<string[]>>[] = []
  const subagentTranscript = vi.fn(() => {
    const request = Promise.withResolvers<string[]>()
    requests.push(request)
    return request.promise
  })
  vi.stubGlobal('useTasksStore', () => ({ subagentTranscript }))
  const wrapper = mount(AgentsHistory, {
    props: { sessionId: 'one', agent },
    global: { stubs: { AgentsTranscript: { props: ['items', 'error'], template: '<div>{{ error }}{{ items.join() }}</div>' } } }
  })
  return { wrapper, requests, subagentTranscript }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

it('fetches once on open and ignores superseded results and failures', async () => {
  const { wrapper, requests } = history()
  expect(requests).toHaveLength(1)
  await wrapper.setProps({ agent: { ...agent, toolCalls: 2 } })
  await wrapper.setProps({ agent: { ...agent, toolCalls: 3 } })
  requests[2]!.resolve(['latest'])
  requests[1]!.reject(new Error('stale'))
  requests[0]!.resolve(['old'])
  await flushPromises()
  expect(wrapper.text()).toBe('latest')
})

it('drops the previous session transcript and recovers from a failed refresh', async () => {
  const { wrapper, requests, subagentTranscript } = history()
  requests[0]!.resolve(['private'])
  await flushPromises()
  expect(wrapper.text()).toBe('private')
  await wrapper.setProps({ sessionId: 'two' })
  expect(subagentTranscript).toHaveBeenLastCalledWith('two', agent.id)
  expect(wrapper.text()).toBe('')
  requests[1]!.reject(new Error('offline'))
  await flushPromises()
  expect(wrapper.text()).toBe('offline')
  await wrapper.setProps({ agent: { ...agent, state: 'finished' } })
  requests[2]!.resolve(['recovered'])
  await flushPromises()
  expect(wrapper.text()).toBe('recovered')
})
