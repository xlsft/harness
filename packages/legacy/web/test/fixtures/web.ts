import { create } from '@bufbuild/protobuf'
import { ListSessionsResponseSchema, UpsertSessionResponseSchema, GetSessionTranscriptResponseSchema } from '~/gen/harness/sync/v1/sync_pb'
import { vi } from 'vitest'
import { ListModelsResponseSchema, StreamMessageResponseSchema } from '~/gen/harness/llm/v1/gateway_pb'
import { ListHostsResponseSchema, CommandAck_Outcome, DeliveryState, SubscribeSessionResponseSchema } from '~/gen/harness/relay/v1/relay_pb'

/** @returns A browser gateway and relay with a streamed reply and a replayed prompt. */
export function createBrowserServices() {
  let onText: (() => void) | undefined
  return {
    listSessions: vi.fn(async () => create(ListSessionsResponseSchema, { sessions: [
      { info: { id: 'desktop', title: 'Existing', noFolder: true } },
      { info: { id: 'private', cwd: '/project' } }
    ] })),
    getSessionTranscript: vi.fn(async () => create(GetSessionTranscriptResponseSchema, { entries: [
      { type: 'user', uuid: 'user', seq: 1n, entryJson: JSON.stringify({ message: { content: 'Question' } }) },
      { type: 'assistant', uuid: 'reply', seq: 2n, entryJson: JSON.stringify({ message: { content: [
        { type: 'thinking', thinking: 'private' }, { type: 'text', text: 'Answer' }
      ] } }) }
    ] })),
    upsertSession: vi.fn(async () => create(UpsertSessionResponseSchema, { session: { info: { noFolder: true } } })),
    appendSessionEvents: vi.fn(async (_input: unknown) => ({ accepted: 2 })),
    listModels: vi.fn(async () => create(ListModelsResponseSchema, {
      models: [{ id: 'small' }, { id: 'main', maxOutputTokens: 1024n }], slots: { main: 'main' }
    })),
    afterFirstText(callback: () => void) {
      onText = callback
    },
    streamMessage: vi.fn(async function* () {
      yield create(StreamMessageResponseSchema, { event: { case: 'contentBlockStart', value: {
        block: { block: { case: 'text', value: { text: 'Hello' } } }
      } } })
      onText?.()
      yield create(StreamMessageResponseSchema, { event: { case: 'contentBlockDelta', value: { delta: { case: 'text', value: ' world' } } } })
      yield create(StreamMessageResponseSchema, { event: { case: 'messageStop', value: {} } })
    }),
    listHosts: vi.fn(async () => create(ListHostsResponseSchema, { hosts: [
      { hostId: 'old', deviceId: 'first', deviceName: 'Laptop', sessions: [{ id: 'a', updatedAt: '2026-01-01' }] },
      { hostId: 'later', deviceId: 'first', deviceName: 'Laptop', sessions: [{ id: 'b', updatedAt: '2026-02-01' }] },
      { hostId: 'live', deviceId: 'first', deviceName: 'Laptop', online: true, sessions: [{ id: 'c' }] },
      { hostId: 'other', deviceId: 'second', deviceName: 'Laptop', sessions: [{ id: 'd' }] }
    ] })),
    subscribeSession: vi.fn(async function* (_request: unknown, options: { signal: AbortSignal }) {
      yield create(SubscribeSessionResponseSchema, { event: { case: 'sessionEvent', value: {
        seq: 1n, event: { case: 'userMessage', value: { uuid: 'first', content: [{ block: { case: 'text', value: { text: 'Prompt' } } }] } }
      } } })
      yield create(SubscribeSessionResponseSchema, { event: { case: 'hostState', value: { online: true } } })
      await new Promise<void>(resolve => options.signal.addEventListener('abort', () => resolve()))
    }),
    sendUserMessage: vi.fn(async () => ({ result: { delivery: DeliveryState.ACKED, ack: { outcome: CommandAck_Outcome.OK } } }))
  }
}
