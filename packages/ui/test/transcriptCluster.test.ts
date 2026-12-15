// @vitest-environment happy-dom
// XH-30: answer text between tool calls renders as full Markdown blocks at transcript level;
// only thinking folds into the tool cluster as notes.
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent, h, nextTick, onBeforeUnmount, provide, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TranscriptFrame from '~/components/transcript/Frame.vue'
import { createSessionState } from '~/lib/session/reducer'
import type { AssistantItem, SessionState, ToolItem, TurnItem } from '~/lib/session/types'
import { tt } from '~~/modules/locales/runtime'

const ToolClusterStub = defineComponent({
  name: 'TranscriptToolCluster',
  props: ['entries', 'sessionId'],
  setup: () => () => h('div')
})
const MarkdownBlockStub = defineComponent({
  name: 'TranscriptMarkdownBlock',
  props: ['text', 'streaming'],
  setup: () => () => h('div')
})
const ThinkingBlockStub = defineComponent({
  name: 'TranscriptMessageThinking',
  props: ['text', 'durationMs', 'streaming'],
  setup: () => () => h('div')
})

let wrapper: VueWrapper | undefined

beforeEach(() => {
  for (const [name, fn] of Object.entries({ ref, computed, watch, onBeforeUnmount, provide, nextTick })) vi.stubGlobal(name, fn)
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useNow', () => ref(Date.now()))
  vi.stubGlobal('useState', (key: string, init: () => unknown) => ref(init()))
  vi.stubGlobal('useRoute', () => ({ query: {}, path: '/' }))
  vi.stubGlobal('usePanes', () => ({ openPane: vi.fn() }))
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  vi.stubGlobal('useReadAloud', () => ({ speaking: ref(''), loading: ref(''), toggle: vi.fn(), stop: vi.fn() }))
  vi.stubGlobal('useAutoReadAloud', () => ref(false))
  vi.stubGlobal('useSessionStore', () => ({
    outbox: {},
    sessions: {},
    remoteControl: {},
    inlineShells: {},
    refreshList: vi.fn(async () => {}),
    send: vi.fn(),
    rewind: vi.fn(),
    fork: vi.fn(),
    removeQueued: vi.fn(),
    sendNow: vi.fn(),
    editQueued: vi.fn()
  }))
  vi.stubGlobal('formatDuration', () => '1m 00s')
  vi.stubGlobal('formatTokens', (n: number) => String(n))
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
})

function assistant(id: string, blocks: AssistantItem['blocks'], streaming = false): AssistantItem {
  return { kind: 'assistant', id, model: 'm', blocks, streaming, toolUseIds: [] }
}
function tool(id: string, messageId: string): ToolItem {
  return { kind: 'tool', id, name: 'Bash', input: { command: 'ls' }, summary: '', status: 'ok', output: '', result: null, resultSummary: '', durationMs: 5, startedAt: 1, messageId, grouped: false }
}
function sessionWith(items: SessionState['items']): SessionState {
  const s = createSessionState('s1')
  s.items.push(...items)
  return s
}
function mountTranscript(session: SessionState) {
  wrapper = mount(TranscriptFrame, {
    props: { session },
    global: {
      components: { TranscriptToolCluster: ToolClusterStub, TranscriptMarkdownBlock: MarkdownBlockStub, TranscriptMessageThinking: ThinkingBlockStub },
      stubs: {
        UiIcon: true, UiMark: true, TranscriptMessageSelection: true, ImageViewer: true, TranscriptToolGroup: true, TranscriptOutputVisual: true,
        TranscriptOutputFiles: true, TranscriptOutputFindings: true, TranscriptMessageUser: true, TranscriptMessageActions: true,
        TranscriptSessionCard: true, TranscriptToolCall: true, TranscriptRequestPermission: true, TranscriptRequestQuestion: true, TranscriptRequestSite: true,
        TranscriptRequestComputer: true, TranscriptRequestSkill: true, TranscriptRequestPlan: true, TranscriptToolTodo: true, TranscriptToolTask: true,
        TranscriptToolShell: true, TranscriptSessionEvent: true, TranscriptToolWorktree: true, TranscriptSessionNext: true, TranscriptSessionChapters: true
      },
      mocks: { tt, formatDuration: () => '1m 00s', formatTokens: (n: number) => String(n) }
    }
  })
  return wrapper
}

describe('answer text around tool calls', () => {
  it('stays a full block between calls; the thinking before it stays a TranscriptMessageThinking', async () => {
    const w = mountTranscript(sessionWith([
      { kind: 'user', id: 'u1', text: 'go', attachments: [], at: 1 },
      assistant('a1', [{ type: 'thinking', text: 'let me check', durationMs: 5 }, { type: 'text', text: 'Checking the port first.' }]),
      tool('t1', 'a1'),
      assistant('a2', [{ type: 'text', text: 'Port is closed.' }])
    ]))
    await flushPromises()
    const texts = w.findAllComponents(MarkdownBlockStub).map(c => c.props('text'))
    expect(texts).toEqual(['Checking the port first.', 'Port is closed.'])
    // No cluster note carries answer text: the only cluster is the lone tool call.
    const clusters = w.findAllComponents(ToolClusterStub)
    expect(clusters).toHaveLength(1)
    expect(clusters[0]!.props('entries').map((e: { kind: string }) => e.kind)).toEqual(['tool'])
  })

  it('folds thinking between calls into the cluster as notes, the answer after stays full', async () => {
    const w = mountTranscript(sessionWith([
      { kind: 'user', id: 'u1', text: 'go', attachments: [], at: 1 },
      assistant('a1', [{ type: 'thinking', text: 'first thought', durationMs: 5 }]),
      tool('t1', 'a1'),
      assistant('a2', [{ type: 'thinking', text: 'second thought', durationMs: 5 }]),
      tool('t2', 'a2'),
      assistant('a3', [{ type: 'text', text: 'All done.\n\n```\nport 22 closed\n```' }])
    ]))
    await flushPromises()
    // Thinking before the first call stays a collapsed TranscriptMessageThinking of its own.
    expect(w.findAllComponents(ThinkingBlockStub).map(c => c.props('text'))).toEqual(['first thought'])
    const clusters = w.findAllComponents(ToolClusterStub)
    expect(clusters).toHaveLength(1)
    const entries = clusters[0]!.props('entries') as { kind: string, text?: string, thinking?: boolean }[]
    expect(entries.map(e => e.kind)).toEqual(['tool', 'note', 'tool'])
    expect(entries[1]).toMatchObject({ text: 'second thought', thinking: true })
    const texts = w.findAllComponents(MarkdownBlockStub).map(c => c.props('text'))
    expect(texts).toEqual(['All done.\n\n```\nport 22 closed\n```'])
  })

  it('keeps the streaming flag on the last text block', async () => {
    const w = mountTranscript(sessionWith([
      { kind: 'user', id: 'u1', text: 'go', attachments: [], at: 1 },
      tool('t1', 'a0'),
      assistant('a2', [{ type: 'text', text: 'still writing' }], true)
    ]))
    await flushPromises()
    const md = w.findAllComponents(MarkdownBlockStub)
    expect(md).toHaveLength(1)
    expect(md[0]!.props('streaming')).toBe(true)
  })
})

describe('automatic speech in the transcript', () => {
  it('stops on session changes and only reads subsequent answers in the same session', async () => {
    const stop = vi.fn()
    const toggle = vi.fn()
    vi.stubGlobal('useAutoReadAloud', () => ref(true))
    vi.stubGlobal('useReadAloud', () => ({ speaking: ref(''), loading: ref(''), toggle, stop }))
    const turn: TurnItem = {
      kind: 'turn', id: 't1', model: 'm', result: 'success', durationMs: 1, costUsd: 0, errorMessage: '',
      usage: { inputTokens: 1, outputTokens: 2, cacheReadTokens: 0, cacheCreationTokens: 0 }
    }
    const w = mountTranscript(sessionWith([turn]))
    const next = createSessionState('s2')
    next.items.push(assistant('a2', [{ type: 'text', text: 'Previous answer' }]), { ...turn, id: 't2' })
    await w.setProps({ session: next })
    expect(stop).toHaveBeenCalledOnce()
    expect(toggle).not.toHaveBeenCalled()

    await w.setProps({ session: {
      ...next,
      items: [
        ...next.items, { kind: 'user', id: 'u3', text: 'Continue', attachments: [] },
        assistant('a3', [{ type: 'text', text: 'New answer' }]), { ...turn, id: 't3' }
      ]
    } })
    expect(toggle).toHaveBeenCalledExactlyOnceWith('t3', 'New answer')
  })
})
