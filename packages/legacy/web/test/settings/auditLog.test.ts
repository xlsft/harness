import { flushPromises } from '@vue/test-utils'
import { effectScope, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useEnterpriseStore } from '~/stores/enterprise.store'
import { downloadCsv } from '~~/modules/platform/download'
import { useAuditDecisions, useAuditEvents, useAuditLog, useMcpAudit } from '~/composables/settings/useAuditLog'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'

vi.mock('~~/modules/platform/download', () => ({ downloadCsv: vi.fn() }))

function setupSession() {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.transport = new MockTransport()
  const scope = effectScope()
  return { session, scope, enterprise: useEnterpriseStore() }
}

function setup(visible = ref(true)) {
  const { session, scope } = setupSession()
  const read = vi.fn(async (cursor: string) => ({ rows: [cursor || 'initial'], next: cursor ? '' : 'older' }))
  const log = scope.run(() => useAuditLog(read, () => visible.value))!
  return { session, scope, read, log }
}

afterEach(() => {
  vi.useRealTimers()
})

it('invalidates pagination immediately and waits for the last filter edit before fetching', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const { scope, log, read } = setup()
  await flushPromises()
  const older = Promise.withResolvers<{ rows: string[], next: string }>()
  read.mockReturnValueOnce(older.promise)
  const pending = log.more()
  await log.more()
  log.refresh(true)
  await vi.advanceTimersByTimeAsync(200)
  log.refresh(true)
  older.resolve({ rows: ['stale'], next: 'stale cursor' })
  await pending
  expect(log.loading.value).toBe(true)
  expect(log.rows.value).toEqual([])
  expect(log.next.value).toBeUndefined()
  await vi.advanceTimersByTimeAsync(249)
  expect(read.mock.calls).toEqual([[''], ['older']])
  await vi.advanceTimersByTimeAsync(1)
  await log.more()
  expect(log.rows.value).toEqual(['initial', 'older'])
  expect(log.next.value).toBeFalsy()
  scope.stop()
})

it('loads expanded sections only and ignores stale errors after reconnect or disposal', async () => {
  const open = ref(false)
  const { scope, session, log, read } = setup(open)
  expect(read).not.toHaveBeenCalled()
  const old = Promise.withResolvers<never>()
  read.mockReturnValueOnce(old.promise)
  open.value = true
  session.transport = new MockTransport()
  old.reject(new Error('old server'))
  await flushPromises()
  expect(log.error.value).toBeUndefined()
  expect(log.rows.value).toEqual(['initial'])
  session.transport = null
  expect(log.rows.value).toEqual([])
  session.transport = new MockTransport()
  scope.stop()
  await flushPromises()
  expect(log.rows.value).toEqual([])
})

it('discards a pending export when the server changes', async () => {
  const { session, enterprise, scope } = setupSession()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof enterprise.exportAudit>>>()
  vi.spyOn(enterprise, 'exportAudit').mockReturnValueOnce(pending.promise)
  const events = scope.run(useAuditEvents)!
  const exporting = events.exportCsv()
  session.transport = new MockTransport()
  pending.resolve({ csv: new Uint8Array([65]), rows: 1, truncated: false })
  await exporting
  expect(downloadCsv).not.toHaveBeenCalled()
  expect(events.note.value).toBeUndefined()
  scope.stop()
})

it('exports a single independent snapshot even while the event query is debounced', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const { enterprise, scope } = setupSession()
  const read = vi.spyOn(enterprise, 'listAudit').mockResolvedValue({ events: [], nextPageToken: 'more' })
  const result = { csv: new Uint8Array([65]), rows: 2, truncated: true }
  const pending = Promise.withResolvers<typeof result>()
  const send = vi.spyOn(enterprise, 'exportAudit').mockReturnValueOnce(pending.promise)
  const events = scope.run(useAuditEvents)!
  await flushPromises()
  events.filter.value.actor = 'alice'
  expect(events.next.value).toBeUndefined()
  const exporting = events.exportCsv()
  await events.exportCsv()
  events.filter.value.actor = 'bob'
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ actor: 'alice' }))
  expect(read).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ actor: '' }), '')
  await vi.advanceTimersByTimeAsync(250)
  await events.more()
  expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ actor: 'bob' }), 'more')
  pending.resolve(result)
  await exporting
  expect(downloadCsv).toHaveBeenCalledExactlyOnceWith('harness-audit.csv', result.csv)
  expect(events.note.value).toContain('newest 2 events')
  scope.stop()
})

it('queries MCP on expansion and changes the action without reusing the previous cursor', async () => {
  const { enterprise, scope } = setupSession()
  const read = vi.spyOn(enterprise, 'listMcpAudit').mockResolvedValue({ entries: [], nextCursor: 'more' })
  const mcp = scope.run(useMcpAudit)!
  expect(read).not.toHaveBeenCalled()
  mcp.open.value = true
  await flushPromises()
  await mcp.more()
  mcp.action.value = 'call_tool'
  mcp.open.value = false
  mcp.action.value = 'all'
  expect(read.mock.calls).toEqual([
    [{ action: '', cursor: '', limit: 50 }],
    [{ action: '', cursor: 'more', limit: 50 }],
    [{ action: 'call_tool', cursor: '', limit: 50 }]
  ])
  scope.stop()
})

it('filters decisions locally until a session query is submitted', async () => {
  const { enterprise, scope } = setupSession()
  const read = vi.spyOn(enterprise, 'listDecisions')
  const decisions = scope.run(useAuditDecisions)!
  expect(read).not.toHaveBeenCalled()
  decisions.open.value = true
  await flushPromises()
  decisions.session.value = ' current '
  decisions.shown.value = 'deny'
  expect(decisions.rows.value.map(row => row.decision)).toEqual(['deny'])
  expect(read).toHaveBeenCalledOnce()
  await decisions.refresh()
  expect(read).toHaveBeenLastCalledWith({ sessionId: 'current' })
  scope.stop()
})

it('clears the last CSV success as soon as a new export starts even if it fails', async () => {
  const { enterprise, scope } = setupSession()
  const retry = Promise.withResolvers<never>()
  vi.spyOn(enterprise, 'exportAudit')
    .mockResolvedValueOnce({ csv: new Uint8Array([65]), rows: 1, truncated: false })
    .mockReturnValueOnce(retry.promise)
  const events = scope.run(useAuditEvents)!
  await events.exportCsv()
  expect(events.note.value).toBeTruthy()
  const exporting = events.exportCsv()
  expect(events.note.value).toBeUndefined()
  retry.reject(new Error('Export failed'))
  await exporting
  expect(events.exportError.value).toContain('Export failed')
  expect(events.note.value).toBeUndefined()
  scope.stop()
})
