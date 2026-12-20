// @vitest-environment happy-dom
// XH-30: answer text between tool calls renders as full Markdown blocks at transcript level;
// only thinking folds into the tool cluster as notes.
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent, h, nextTick, onBeforeUnmount, provide, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TranscriptSessionChapters from '~/components/transcript/session/Chapters.vue'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import TranscriptMessageThinking from '~/components/transcript/message/Thinking.vue'
import TranscriptFrame from '~/components/transcript/Frame.vue'
import { createSessionState } from '~/lib/session/reducer'
import type { AssistantItem, SessionState, ToolItem, TurnItem } from '~/lib/session/types'
import { resolveContext } from '~/lib/context'
import { useReaction } from '~/composables/account/useReaction'
import { tt } from '~~/modules/locales/runtime'

const ToolClusterStub = defineComponent({
  name: 'TranscriptToolCluster',
  props: ['entries', 'sessionId'],
  setup: () => () => h('div')
})
const MarkdownBlockStub = defineComponent({
  name: 'MarkdownBlock',
  props: ['text', 'streaming'],
  setup: () => () => h('div')
})
let wrapper: VueWrapper | undefined

beforeEach(() => {
  for (const [name, fn] of Object.entries({ ref, computed, watch, onBeforeUnmount, provide, nextTick })) vi.stubGlobal(name, fn)
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useNow', () => ref(Date.now()))
  vi.stubGlobal('useState', (key: string, init: () => unknown) => ref(init()))
  vi.stubGlobal('usePickerRequest', () => ref(''))
  vi.stubGlobal('useSlashMenu', () => ref([]))
  vi.stubGlobal('useRoute', () => ({ query: {}, path: '/' }))
  vi.stubGlobal('usePanes', () => ({ openPane: vi.fn() }))
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  vi.stubGlobal('useReadAloud', () => ({ available: ref(true), speaking: ref(''), loading: ref(''), toggle: vi.fn(), stop: vi.fn() }))
  vi.stubGlobal('useAutoReadAloud', () => ref(false))
  vi.stubGlobal('useSessionStore', () => ({
    outbox: {},
    sessions: {},
    remoteControl: {},
    inlineShells: {},
    isSessionMissing: () => true,
    refreshList: vi.fn(async () => {}),
    send: vi.fn(),
    react: vi.fn(),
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
      components: { UiButton, TranscriptSessionChapters, TranscriptToolCluster: ToolClusterStub, MarkdownBlock: MarkdownBlockStub, TranscriptMessageThinking },
      stubs: {
        UiIcon: true, UiMark: true, TranscriptMessageSelection: true, ImageViewer: true, TranscriptToolGroup: true, TranscriptOutputVisual: true,
        TranscriptOutputFiles: true, TranscriptOutputFindings: true, TranscriptMessageUser: true, TranscriptMessageActions: true,
        TranscriptSessionCard: true, TranscriptToolCall: true, TranscriptRequestPermission: true, TranscriptRequestQuestion: true, TranscriptRequestSite: true,
        TranscriptRequestComputer: true, TranscriptRequestSkill: true, TranscriptRequestPlan: true, TranscriptToolTodo: true, TranscriptToolTask: true,
        TranscriptToolShell: true, TranscriptSessionEvent: true, TranscriptToolWorktree: true, TranscriptSessionNext: true, UiIconButton: { template: '<button data-chapters />' }
      },
      mocks: { tt, formatDuration: () => '1m 00s', formatTokens: (n: number) => String(n) }
    }
  })
  return wrapper
}

describe('answer text around tool calls', () => {
  it('preserves line breaks in streaming and completed thinking', async () => {
    const text = 'First line\nSecond line\n\nNext paragraph'
    const session = (streaming: boolean) => sessionWith([assistant('a1', [{ type: 'thinking', text, durationMs: 5 }], streaming)])
    const page = mountTranscript(session(true))
    const content = () => page.getComponent(TranscriptMessageThinking).get('.whitespace-pre-wrap').element.textContent
    expect(content()).toBe(text)
    await page.setProps({ session: session(false) })
    expect(content()).toBe(text)
  })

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
    expect(w.findAllComponents(TranscriptMessageThinking).map(c => c.props('text'))).toEqual(['first thought'])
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

describe('turn commands', () => {
  it('sends one follow-up after a failed turn and hides it when the conversation moves on', async () => {
    const store = useSessionStore()
    vi.stubGlobal('useSessionStore', () => store)
    const session = sessionWith([
      { kind: 'user', id: 'u1', text: 'first', attachments: [] },
      {
        kind: 'turn', id: 't1', model: 'm', result: 'error', durationMs: 1, costUsd: 0, errorMessage: 'unexpected EOF',
        usage: { inputTokens: 1, outputTokens: 2, cacheReadTokens: 0, cacheCreationTokens: 0 }
      }
    ])
    session.meta.status = 'error'
    const page = mountTranscript(session)
    const retry = page.getComponent(UiButton)
    expect(retry.text()).toBe(tt('Try again'))
    await Promise.all([retry.trigger('click'), retry.trigger('click')])
    await flushPromises()
    expect(store.send).toHaveBeenCalledExactlyOnceWith('s1', 'Try again')
    for (const meta of [{ remote: true }, { status: 'working' as const }]) {
      await page.setProps({ session: { ...session, meta: { ...session.meta, ...meta } } })
      expect(page.findComponent(UiButton).exists()).toBe(false)
    }
    await page.setProps({ session: sessionWith([...session.items, { kind: 'user', id: 'u2', text: 'next', attachments: [] }]) })
    expect(page.findComponent(UiButton).exists()).toBe(false)
  })

  it('resends the bytes of an attachment-only prompt on retry', async () => {
    const store = useSessionStore()
    vi.stubGlobal('useSessionStore', () => store)
    const page = mountTranscript(sessionWith([
      { kind: 'user', id: 'u1', text: '', attachments: [
        { name: 'one.pdf', kind: 'document', mediaType: 'application/pdf', size: 2, url: 'data:application/pdf;base64,AQI=' },
        { name: 'notes', kind: 'document', mediaType: 'text/plain', size: 1, url: 'data:text/plain;base64,QQ==' }
      ] },
      {
        kind: 'turn', id: 't1', model: 'm', result: 'success', durationMs: 1, costUsd: 0, errorMessage: '',
        usage: { inputTokens: 1, outputTokens: 2, cacheReadTokens: 0, cacheCreationTokens: 0 }
      }
    ]))
    page.getComponent({ name: 'TranscriptSessionEvent' }).vm.$emit('retry')
    await vi.waitFor(() => expect(store.send).toHaveBeenCalledExactlyOnceWith('s1', '', [
      expect.objectContaining({ name: 'one.pdf', kind: 'document', data: new Uint8Array([1, 2]) }),
      expect.objectContaining({ name: 'notes', kind: 'text', data: new Uint8Array([65]) })
    ], expect.any(String)))
  })

  it('retries the prompt before an error notice and opens the model menu', async () => {
    const store = useSessionStore()
    const picker = ref('')
    vi.stubGlobal('usePickerRequest', () => picker)
    vi.stubGlobal('useSessionStore', () => store)
    const page = mountTranscript(sessionWith([
      { kind: 'user', id: 'u1', text: 'first', attachments: [] },
      { kind: 'notice', id: 'n1', level: 'error', noticeKind: 'provider', text: 'Overloaded' },
      { kind: 'user', id: 'u2', text: 'next', attachments: [] }
    ]))
    const row = page.getComponent({ name: 'TranscriptSessionEvent' })
    row.vm.$emit('retry')
    row.vm.$emit('retry')
    row.vm.$emit('switchModel')
    await flushPromises()
    expect(store.send).toHaveBeenCalledExactlyOnceWith('s1', 'first')
    expect(picker.value).toBe('model')
  })

  it('explains why an image-only answer cannot be read aloud', () => {
    const page = mountTranscript(sessionWith([
      assistant('a1', [{ type: 'text', text: '![chart](chart.png)' }]),
      {
        kind: 'turn', id: 't1', model: 'm', result: 'success', durationMs: 1, costUsd: 0, errorMessage: '',
        usage: { inputTokens: 1, outputTokens: 2, cacheReadTokens: 0, cacheCreationTokens: 0 }
      }
    ]))
    expect(page.getComponent({ name: 'TranscriptSessionEvent' }).attributes('read-hint')).toBe('No text to read aloud')
  })

  it('reacts to the clicked answer with the account default and ignores nested controls', async () => {
    const store = useSessionStore()
    vi.stubGlobal('useSessionStore', () => store)
    const saved = ref<Record<string, string>>({})
    vi.stubGlobal('useState', (key: string, init: () => unknown) => key === 'account-reactions' ? saved : ref(init()))
    const preference = useReaction()
    expect(preference.current.value).toBe('👍')
    preference.select('🎉')
    const turn: TurnItem = {
      kind: 'turn', id: 't1', model: 'm', result: 'success', durationMs: 1, costUsd: 0, errorMessage: '',
      usage: { inputTokens: 1, outputTokens: 2, cacheReadTokens: 0, cacheCreationTokens: 0 }
    }
    const session = sessionWith([
      assistant('a1', [{ type: 'text', text: 'First' }]), turn,
      assistant('a2', [{ type: 'text', text: 'Second' }]), { ...turn, id: 't2' }
    ])
    const page = mountTranscript(session)
    const first = page.findAllComponents(MarkdownBlockStub)[0]!
    const button = document.createElement('button')
    first.element.appendChild(button)
    button.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(store.send).not.toHaveBeenCalled()
    await first.trigger('dblclick', { button: 0 })
    expect(store.react).toHaveBeenCalledExactlyOnceWith('s1', 't1', '🎉')
    page.findAllComponents({ name: 'TranscriptSessionEvent' })[1]!.vm.$emit('react', '🔥')
    expect(store.react).toHaveBeenLastCalledWith('s1', 't2', '🔥')
    turn.reaction = '🎉'
    await first.trigger('dblclick', { button: 0 })
    expect(store.react).toHaveBeenCalledTimes(2)
    session.meta.remote = true
    await page.setProps({ session: { ...session } })
    await first.trigger('dblclick', { button: 0 })
    expect(store.react).toHaveBeenCalledTimes(2)
    expect(store.send).not.toHaveBeenCalled()
    expect(preference.current.value).toBe('🎉')
    preference.select('👍')
  })

  it('keeps a retry at its original position and switches without another send', async () => {
    const store = useSessionStore()
    vi.stubGlobal('useSessionStore', () => store)
    const turn: TurnItem = {
      kind: 'turn', id: 't1', model: 'm', result: 'success', durationMs: 1, costUsd: 0, errorMessage: '',
      usage: { inputTokens: 1, outputTokens: 2, cacheReadTokens: 0, cacheCreationTokens: 0 }
    }
    const items: SessionState['items'] = [
      { kind: 'user', id: 'u1', text: 'first', attachments: [] },
      assistant('a1', [{ type: 'text', text: 'original' }]), turn,
      { kind: 'user', id: 'u2', text: 'first', attachments: [] },
      assistant('a2', [{ type: 'text', text: 'later' }]), { ...turn, id: 't2' }
    ]
    const page = mountTranscript(sessionWith(items))
    const rows = () => page.findAllComponents({ name: 'TranscriptSessionEvent' })
    rows()[0]!.vm.$emit('retry')
    await flushPromises()
    const uuid = vi.mocked(store.send).mock.calls[0]![3]!
    await page.setProps({ session: sessionWith([...items,
      { kind: 'user', id: 'u3', text: 'first', attachments: [], clientIds: [uuid] },
      assistant('a3', [{ type: 'text', text: 'replacement' }]), { ...turn, id: 't3' }
    ]) })
    const texts = () => page.findAllComponents(MarkdownBlockStub).map(block => block.props('text'))
    expect(texts()).toEqual(['replacement', 'later'])
    rows()[0]!.vm.$emit('select', 0)
    await nextTick()
    expect(texts()).toEqual(['original', 'later'])
    expect(store.send).toHaveBeenCalledTimes(1)
  })

  it('uses the preceding prompt for retry and the following prompt as the fork boundary', async () => {
    const store = useSessionStore()
    vi.stubGlobal('useSessionStore', () => store)
    const toggle = vi.fn()
    vi.stubGlobal('useReadAloud', () => ({ available: ref(true), speaking: ref(''), loading: ref(''), toggle, stop: vi.fn() }))
    const page = mountTranscript(sessionWith([
      { kind: 'user', id: 'u1', text: 'first', attachments: [] },
      assistant('a1', [{ type: 'text', text: 'answer' }]),
      {
        kind: 'turn', id: 't1', model: 'm', result: 'success', durationMs: 1, costUsd: 0, errorMessage: '',
        usage: { inputTokens: 1, outputTokens: 2, cacheReadTokens: 0, cacheCreationTokens: 0 }
      },
      { kind: 'user', id: 'u2', text: 'next', attachments: [] }
    ]))
    const row = page.getComponent({ name: 'TranscriptSessionEvent' })
    row.vm.$emit('retry')
    row.vm.$emit('fork')
    row.vm.$emit('read-aloud')
    await flushPromises()
    expect(store.send).toHaveBeenCalledExactlyOnceWith('s1', 'first', undefined, expect.any(String))
    expect(store.fork).toHaveBeenCalledExactlyOnceWith('s1', { at: 'u2', draft: '' })
    expect(toggle).toHaveBeenCalledExactlyOnceWith('t1', 'answer')
  })
})

describe('automatic speech in the transcript', () => {
  it('stops on session changes and only reads subsequent answers in the same session', async () => {
    const stop = vi.fn()
    const toggle = vi.fn()
    vi.stubGlobal('useAutoReadAloud', () => ref(true))
    vi.stubGlobal('useReadAloud', () => ({ available: ref(true), speaking: ref(''), loading: ref(''), toggle, stop }))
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

describe('transcript viewport', () => {
  it('holds the reading position while streaming and leaves prepended history anchored', async () => {
    vi.stubGlobal('CSS', { supports: () => false })
    let resize: () => void
    let column: HTMLElement
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) {
        resize = callback
      }

      observe(element: HTMLElement) {
        column = element
      }

      disconnect() {}
    })
    const w = mountTranscript(sessionWith([assistant('a', [{ type: 'text', text: 'First' }])]))
    await nextTick()
    const viewport = w.get<HTMLElement>('[role="log"]').element
    let height = 1000
    Object.defineProperty(column!, 'offsetHeight', { get: () => height })
    resize!()
    expect(viewport.scrollTop).toBe(0)
    viewport.scrollTop = -40
    height += 80
    resize!()
    expect(viewport.scrollTop).toBe(-120)
    column!.prepend(document.createElement('div'))
    height += 200
    resize!()
    expect(viewport.scrollTop).toBe(-120)
  })

  it('distinguishes sessions and queued messages even when ids contain colons', async () => {
    const first = createSessionState('host:one')
    first.items.push(assistant('assistant:1', [{ type: 'text', text: 'First' }]))
    const w = mountTranscript(first)
    const log = w.get<HTMLElement>('[role="log"]')
    const scrollTo = vi.fn()
    log.element.scrollTo = scrollTo
    log.element.scrollTop = -250
    await log.trigger('scroll')
    const items = [...first.items, assistant('assistant:2', [{ type: 'text', text: 'Next' }])]
    await w.setProps({ session: { ...first, items } })
    await nextTick()
    expect(scrollTo).not.toHaveBeenCalled()
    await w.setProps({ session: { ...first, items, queue: [{ id: 'q', text: 'Here' }] } })
    await nextTick()
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: 'smooth' })
    await w.setProps({ session: createSessionState('host:two') })
    await nextTick()
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'auto' })
    expect(w.find('[aria-label="Scroll to the latest"]').exists()).toBe(false)
  })

  it('mounts a chapter before jumping and restores paging when switching sessions', async () => {
    const chapter = { ...tool('chapter:1', 'a'), name: 'MarkChapter', input: { title: 'Start' } }
    const messages = Array.from({ length: 122 }, (_, i) => assistant(String(i), [{ type: 'text', text: String(i) }]))
    const w = mountTranscript(sessionWith([chapter, ...messages]))
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {})
    try {
      expect(w.find('[data-chapter]').exists()).toBe(false)
      await w.get('[data-chapters]').trigger('click')
      await w.get('nav button').trigger('click')
      await nextTick()
      expect(w.get('[data-chapter]').text()).toBe('Start')
      expect(scroll).toHaveBeenCalledExactlyOnceWith({ behavior: 'smooth', block: 'center' })
      expect(w.find('nav').exists()).toBe(false)
      const next = createSessionState('second')
      next.items = [chapter, ...messages]
      await w.setProps({ session: next })
      expect(w.find('[data-chapter]').exists()).toBe(false)
      await w.get('[role="log"]').trigger('scroll')
      expect(w.get('[data-chapter]').text()).toBe('Start')
    } finally {
      scroll.mockRestore()
    }
  })
})

it('switches detail levels without losing answers or failed calls', async () => {
  const page = mountTranscript(sessionWith([
    tool('first', 'a'),
    assistant('b', [{ type: 'thinking', text: 'note' }]),
    { ...tool('second', 'b'), status: 'error' },
    assistant('c', [{ type: 'text', text: 'answer' }])
  ]))
  expect(page.getComponent(ToolClusterStub).props('entries')).toHaveLength(3)
  await page.setProps({ view: 'focus' })
  expect(page.getComponent(ToolClusterStub).props('entries')).toMatchObject([{ key: 'second' }])
  expect(page.getComponent(MarkdownBlockStub).props('text')).toBe('answer')
  await page.setProps({ view: 'thinking' })
  expect(page.getComponent(TranscriptMessageThinking).props('text')).toBe('note')
  await page.setProps({ view: 'verbose' })
  expect(page.findComponent(ToolClusterStub).exists()).toBe(false)
  expect(page.getComponent(MarkdownBlockStub).props('text')).toBe('answer')
})

it('binds resend to the clicked prompt and keeps read-only history immutable', async () => {
  const store = useSessionStore()
  vi.stubGlobal('useSessionStore', () => store)
  const session = sessionWith([
    { kind: 'user', id: 'first', text: 'original', attachments: [] },
    { kind: 'user', id: 'last', text: 'latest', attachments: [] }
  ])
  const page = mountTranscript(session)
  function commands() {
    const event = new MouseEvent('contextmenu', { bubbles: true })
    page.get('[data-passage]').element.dispatchEvent(event)
    return resolveContext(event)!
  }
  await commands().find(item => item.label === 'Send again')!.run!()
  expect(store.send).toHaveBeenCalledExactlyOnceWith('s1', 'original', undefined)
  await page.setProps({ session: { ...session, meta: { ...session.meta, remote: true } } })
  expect(commands().map(item => item.label)).toEqual(['Copy message'])
})
