// @vitest-environment happy-dom
// XH-35: a long tool target in the agent card stays inside the card (truncated, full text in title).
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TranscriptToolAgent from '~/components/transcript/tool/Agent.vue'
import { tt } from '~~/modules/locales/runtime'

let wrapper: VueWrapper | undefined
const states = new Map<string, unknown>()

const step = { id: 's1', tool: 'Read', target: 'server/gateway/providers/a-very-long-file-name-that-keeps-going.ts', status: 'done', meta: '' }
const tool = {
  id: 't1',
  name: 'Task',
  status: 'running',
  startedAt: Date.now(),
  input: { subagent_type: 'Explore' },
  subagent: { agentId: 'a1', toolCalls: 1, tokens: 120, steps: [step] }
}

beforeEach(() => {
  states.clear()
  for (const [name, fn] of Object.entries({ ref, computed, watch, onBeforeUnmount })) vi.stubGlobal(name, fn)
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useState', (key: string, init: () => unknown) => {
    if (!states.has(key)) states.set(key, ref(init()))
    return states.get(key)
  })
  vi.stubGlobal('useNow', () => ref(Date.now()))
  vi.stubGlobal('useSessionStore', () => ({
    sessions: { s1: { subagents: { a1: { id: 'a1', state: 'running', startedAt: Date.now(), steps: [step], report: '', error: '' } } } }
  }))
  vi.stubGlobal('useTasksStore', () => ({ stopSubagent: vi.fn() }))
  vi.stubGlobal('usePanes', () => ({ openPane: vi.fn() }))
  vi.stubGlobal('useRoute', () => ({ query: {} }))
  vi.stubGlobal('useRouter', () => ({ push: vi.fn() }))
  vi.stubGlobal('formatDuration', () => '1m 00s')
  vi.stubGlobal('formatTokens', (n: number) => String(n))
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
})

function mountCard() {
  wrapper = mount(TranscriptToolAgent, {
    props: { tool, sessionId: 's1' },
    global: {
      stubs: { UiIcon: true, UiButton: true, TranscriptMarkdownBlock: true },
      mocks: { tt, toolTarget: () => 'find where usage is collected across the whole gateway', formatDuration: () => '1m 00s', formatTokens: (n: number) => String(n) }
    }
  })
  return wrapper
}

describe('the agent card with long tool targets', () => {
  it('truncates a step target and keeps the full text in the title', async () => {
    const card = mountCard()
    await flushPromises()
    const row = card.get(`span[title="Read ${step.target}"]`)
    expect(row.classes()).toContain('truncate')
    expect(row.classes()).toContain('min-w-0')
    expect(row.text()).toContain('server/gateway/providers/')
  })

  it('truncates the header target too', async () => {
    const card = mountCard()
    await flushPromises()
    const head = card.get('span[title="find where usage is collected across the whole gateway"]')
    expect(head.classes()).toContain('truncate')
  })
})
