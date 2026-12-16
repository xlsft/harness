import { Code, ConnectError, createRouterTransport } from '@connectrpc/connect'
import { expect, it } from 'vitest'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { ClaudeImportSection, ClaudeImportStatus } from '~/gen/harness/agent/v1/import_pb'
import { createImportStream } from '~/lib/import/stream'
import { ConnectClaudeImportApi } from '~/lib/import/connect'
import { ConnectImportSourcesApi } from '~/lib/import/sources'
import type { ImportProgress } from '~/lib/import/types'

it('keeps the original source section, flags and progress order even without a completed item', async () => {
  const progress: ImportProgress[] = []
  const transport = createRouterTransport(({ service }) => service(AgentService, {
    async* runImportSource(request) {
      expect(request).toMatchObject({ sourceId: 'source', itemIds: ['x'], folder: '', includeSecrets: false, force: true })
      const item = { id: 'x', section: 'future', needsTrust: true, hasSecrets: true, status: ClaudeImportStatus.MANUAL }
      yield { event: { case: 'progress', value: { current: 'starting', total: 1 } } }
      yield { event: { case: 'progress', value: { item, done: 1, total: 1 } } }
      yield { event: { case: 'report', value: { items: [item], manual: 1 } } }
    }
  }))
  const api = new ConnectImportSourcesApi(transport)
  const report = await api.run({ sourceId: 'source', itemIds: ['x'], includeSecrets: false, force: true }, { onProgress: p => progress.push(p) }).done
  expect(progress[0]).toEqual({ current: 'starting', done: 0, total: 1, item: undefined })
  expect(progress[1]?.item).toMatchObject({ id: 'x', section: 'future', needsTrust: true, hasSecrets: true, status: 'manual' })
  expect(report).toMatchObject({ queued: 0, manual: 1, items: [progress[1]?.item] })
})

it('keeps sessions separate from Claude section selection and preserves queues', async () => {
  const transport = createRouterTransport(({ service }) => service(AgentService, {
    async* runClaudeImport(request) {
      expect(request.sections).toEqual([ClaudeImportSection.MCP_SERVERS, ClaudeImportSection.OUTPUT_STYLES])
      expect(request.sessionIds).toEqual([])
      const item = { section: ClaudeImportSection.SESSIONS, status: ClaudeImportStatus.QUEUED }
      yield { event: { case: 'report', value: { items: [item], queued: 1 } } }
    }
  }))
  const api = new ConnectClaudeImportApi(transport)
  const report = await api.run({ sections: ['mcp', 'sessions', 'output-styles'], projectPaths: ['/work'], includeSecrets: false, force: false }).done
  expect(report).toMatchObject({ queued: 1, items: [{ section: 'sessions', status: 'queued' }] })
})

it('distinguishes cancelled streams from failed streams', async () => {
  const transport = createRouterTransport(({ service }) => service(AgentService, {
    async* runImportSource(request) {
      yield { event: { case: 'progress', value: { current: 'checking' } } }
      throw new ConnectError('stopped', request.force ? Code.Canceled : Code.Unavailable)
    }
  }))
  const api = new ConnectImportSourcesApi(transport)
  const input = { sourceId: 'source', itemIds: ['x'], includeSecrets: false }
  await expect(api.run({ ...input, force: true }).done).resolves.toBeNull()
  await expect(api.run({ ...input, force: false }).done).rejects.toMatchObject({ code: Code.Unavailable })
})

it('aborts the active stream when the caller cancels', async () => {
  const handle = createImportStream(async function* (signal) {
    yield await new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('interrupted')), { once: true })
    })
  }, {})
  handle.cancel()
  await expect(handle.done).resolves.toBeNull()
})
