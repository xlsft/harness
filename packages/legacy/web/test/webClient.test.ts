import { create } from '@bufbuild/protobuf'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it } from 'vitest'
import { markRaw } from 'vue'
import { ExportFormat } from '~/gen/harness/agent/v1/library_pb'
import { SessionInfoSchema } from '~/gen/harness/agent/v1/agent_pb'
import { MessageSchema, Role } from '~/gen/harness/llm/v1/content_pb'
import { createChatEntry, resolveChatMessage } from '~/lib/session/webTranscript'
import { textOf } from '~/lib/session/reducer'
import { useSessionStore } from '~/stores/session.store'
import { useWebChatStore } from '~/stores/webChat.store'
import { useWebRelayStore } from '~/stores/webRelay.store'
import { MockTransport } from './fixtures/transport'
import { createBrowserServices } from './fixtures/web'

let services: ReturnType<typeof createBrowserServices>
beforeEach(() => {
  setActivePinia(createPinia())
  services = createBrowserServices()
  const transport = new MockTransport({ tick: 0 })
  useSessionStore().transport = markRaw(Object.assign(transport, { rpc: () => services }))
})

it('streams a chat, carries history forward and isolates the next conversation', async () => {
  const chat = useWebChatStore()
  await chat.load()
  chat.edit({ draft: 'Hi' })
  await chat.send()
  expect(textOf(chat.threads[0]!.messages[1]!.content)).toBe('Hello world')
  chat.edit({ draft: 'Next' })
  await chat.send()
  expect(services.streamMessage).toHaveBeenLastCalledWith(expect.objectContaining({
    model: 'main', maxTokens: 1024, messages: chat.threads[0]!.messages.slice(0, 3)
  }), expect.anything())
  chat.start()
  expect(chat.threads[0]!.messages).toHaveLength(0)
  useSessionStore().transport = null
  expect(chat.threads).toHaveLength(0)
})

it('restores an interrupted prompt without sending a partial response as context', async () => {
  const chat = useWebChatStore()
  await chat.load()
  chat.edit({ draft: 'Retry me' })
  const sending = chat.send()
  chat.stop()
  await sending
  expect(chat.threads[0]).toMatchObject({ draft: 'Retry me', messages: [] })
})

it('replays a session, sends through the viewer and cancels the old stream on selection', async () => {
  const relay = useWebRelayStore()
  relay.open(create(SessionInfoSchema, { id: 'one' }))
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(relay.current?.items[0]).toMatchObject({ kind: 'user', text: 'Prompt' })
  expect(await relay.command('Next')).toBe(true)
  expect(services.sendUserMessage).toHaveBeenCalledWith(expect.objectContaining({
    request: expect.objectContaining({ sessionId: 'one' })
  }), expect.anything())
  relay.open(create(SessionInfoSchema, { id: 'two' }))
  expect(services.subscribeSession.mock.calls[0]![1].signal.aborted).toBe(true)
  expect(relay.current?.items).toHaveLength(0)
  relay.reset()
})

it('continues a synced folderless chat using visible text and the last parent', async () => {
  const chat = useWebChatStore()
  await chat.recent()
  await chat.load()
  expect(chat.state.active).toBeTruthy()
  expect(chat.threads.some(item => item.id === 'private')).toBe(false)
  await chat.select('desktop')
  const thread = chat.threads.find(item => item.id === 'desktop')!
  expect(thread.messages.map(message => textOf(message.content))).toEqual(['Question', 'Answer'])
  chat.edit({ draft: 'Next' })
  await chat.send()
  expect(services.upsertSession).not.toHaveBeenCalled()
  expect(services.appendSessionEvents).toHaveBeenCalledWith(expect.objectContaining({
    sessionId: 'desktop', entries: [expect.objectContaining({ parentUuid: 'reply' }), expect.objectContaining({ type: 'assistant' })]
  }))
})

it('retries a failed append without repeating the model call or changing entry IDs', async () => {
  const chat = useWebChatStore()
  await chat.load()
  services.appendSessionEvents.mockRejectedValueOnce(new Error('Offline'))
  chat.edit({ draft: 'Hi' })
  await chat.send()
  expect(chat.threads[0]!.queue).toHaveLength(2)
  await chat.save()
  expect(services.streamMessage).toHaveBeenCalledOnce()
  expect(services.appendSessionEvents.mock.calls[1]).toEqual(services.appendSessionEvents.mock.calls[0])
  expect(chat.threads[0]!.queue).toBeUndefined()
})

it('restores inline image and PDF content without accepting tool results from the transcript', () => {
  const data = Uint8Array.of(1, 2, 255)
  const message = create(MessageSchema, { role: Role.USER, content: [
    { block: { case: 'text', value: { text: 'Read these' } } },
    { block: { case: 'image', value: { mediaType: 'image/png', data } } },
    { block: { case: 'document', value: { mediaType: 'application/pdf', title: 'sample.pdf', data } } }
  ] })
  const entry = createChatEntry('chat', '', message)
  const line = JSON.parse(entry.entryJson)
  line.message.content.push({ type: 'tool_result', content: 'ignore' })
  entry.entryJson = JSON.stringify(line)
  expect(resolveChatMessage(entry)).toEqual(message)
})

it('groups offline history by display name while retaining distinct live targets and original hosts', async () => {
  const relay = useWebRelayStore()
  await relay.load()
  expect(relay.machines.map(group => group.sessions.map(info => info.id))).toEqual([['b', 'a', 'd'], ['c']])
  expect(relay.hosts.map(host => host.sessions.length)).toEqual([1, 1, 1, 1])
})

it('loads archives and updates only the selected session flag', async () => {
  const chat = useWebChatStore()
  await chat.recent()
  expect(services.listSessions).toHaveBeenCalledWith(expect.objectContaining({ includeArchived: true }), expect.anything())
  await chat.select('desktop')
  for (const key of ['pinned', 'unread', 'archived'] as const) {
    await chat.setFlag('desktop', key, true)
    expect(services.upsertSession).toHaveBeenLastCalledWith({
      session: { info: { id: 'desktop', [key]: true } }, updatePaths: ['info.' + key]
    })
  }
  expect(chat.state.active).not.toBe('desktop')
})

it('exports visible chat text as Markdown and full transcript records as JSONL', async () => {
  const chat = useWebChatStore()
  const decoder = new TextDecoder()
  const markdown = await chat.exportSession('desktop', ExportFormat.MARKDOWN)
  expect(decoder.decode(markdown.content)).toMatch(/Question[\s\S]*Answer/)
  expect(decoder.decode(markdown.content)).not.toContain('private')
  const json = await chat.exportSession('desktop', ExportFormat.JSONL)
  expect(decoder.decode(json.content).trim().split('\n').map(line => JSON.parse(line))).toHaveLength(2)
})

it('repeats the selected prompt without consuming a draft and forks through the chosen answer', async () => {
  const chat = useWebChatStore()
  await chat.load()
  await chat.recent()
  await chat.select('desktop')
  chat.edit({ draft: 'Keep this' })
  await chat.send(1)
  const original = chat.threads.find(thread => thread.id === 'desktop')!
  expect(original.draft).toBe('Keep this')
  expect(original.messages.map(message => textOf(message.content))).toEqual(['Question', 'Answer', 'Question', 'Hello world'])
  await chat.fork(1)
  const branch = chat.threads[0]!
  expect(branch.id).not.toBe(original.id)
  expect(chat.state.active).toBe(branch.id)
  expect(branch.messages.map(message => textOf(message.content))).toEqual(['Question', 'Answer'])
  expect(services.appendSessionEvents).toHaveBeenLastCalledWith({
    sessionId: branch.id, entries: [
      expect.objectContaining({ type: 'user', parentUuid: '' }),
      expect.objectContaining({ type: 'assistant', uuid: branch.parent })
    ]
  })
  expect(services.streamMessage).toHaveBeenCalledOnce()
  expect(original.messages).toHaveLength(4)
})

it('drains each conversation independently and keeps the selected thread', async () => {
  const chat = useWebChatStore()
  await chat.load()
  const first = chat.active!
  chat.edit({ draft: 'One' })
  const running = chat.send()
  chat.edit({ draft: 'Two' })
  await chat.send()
  expect(chat.current?.queue.map(item => item.text)).toEqual(['Two'])
  chat.start()
  const second = chat.active!
  chat.edit({ draft: 'Other' })
  await Promise.all([running, chat.send()])
  expect(chat.active?.id).toBe(second.id)
  expect(first.messages.map(message => textOf(message.content))).toEqual(['One', 'Hello world', 'Two', 'Hello world'])
  expect(second.messages.map(message => textOf(message.content))).toEqual(['Other', 'Hello world'])
  expect(chat.current?.items.map(item => item.kind)).toEqual(['user', 'assistant', 'turn'])
  expect(first.waiting).toHaveLength(0)
})

it('forks before a user message with its text as the editable draft', async () => {
  const chat = useWebChatStore()
  await chat.load()
  await chat.recent()
  await chat.select('desktop')
  await chat.fork(0, 'Question')
  expect(chat.active?.draft).toBe('Question')
  expect(chat.current?.items).toHaveLength(0)
  expect(services.streamMessage).not.toHaveBeenCalled()
})

it('edits and cancels queued messages without changing the live turn', async () => {
  const chat = useWebChatStore()
  await chat.load()
  chat.edit({ draft: 'Running' })
  const running = chat.send()
  chat.edit({ draft: 'Edit this' })
  await chat.send()
  await chat.queued(chat.current!.queue[0]!.id, 'edit')
  expect(chat.active?.draft).toBe('Edit this')
  await chat.send()
  await chat.queued(chat.current!.queue[0]!.id, 'cancel')
  await running
  expect(services.streamMessage).toHaveBeenCalledOnce()
})

it('keeps and syncs visible text when stopped after the first streamed block', async () => {
  const chat = useWebChatStore()
  await chat.load()
  services.afterFirstText(chat.stop)
  chat.edit({ draft: 'Stop after first text' })
  await chat.send()
  expect(chat.active?.messages.map(message => textOf(message.content))).toEqual(['Stop after first text', 'Hello'])
  expect(services.appendSessionEvents).toHaveBeenCalledOnce()
  expect(chat.current?.meta.status).toBe('idle')
})
