import assert from 'node:assert/strict'
import { it } from 'node:test'
import { createSessionStatus } from '../../src/editor/session.status.ts'
import type { FileDiffInfo } from '../../src/client/rpc.ts'

function createWindow() {
  const status = {
    command: '', text: '', tooltip: '', visible: false,
    show() { this.visible = true },
    hide() { this.visible = false }
  }
  const requests: { id: string, resolve(files: FileDiffInfo[]): void, reject(error: Error): void }[] = []
  const logs: string[] = []
  const session = createSessionStatus({
    unavailable: 'Changes unavailable',
    status,
    readChanges: id => new Promise((resolve, reject) => requests.push({ id, resolve, reject })),
    log: line => logs.push(line)
  })
  return { session, status, requests, logs }
}

it('notifies all readers when a session is selected, before the file list arrives', async () => {
  const { session, requests, status } = createWindow()
  const readers = [session.whenSession(), session.whenSession()]
  await session.select('')
  const selected = session.select('s1')
  assert.deepEqual(await Promise.all(readers), ['s1', 's1'])
  assert.equal(await session.whenSession(), 's1')
  assert.deepEqual(requests.map(request => request.id), ['s1'])
  requests[0]!.resolve([{ path: 'a' }])
  await selected
  assert.equal(status.command, 'harness.reviewChanges')
  assert.equal(status.text, '$(diff) 1 changed')
  assert.equal(status.visible, true)
})

it('keeps only the newest file list across session switches and concurrent edits', async () => {
  const { session, requests, status } = createWindow()
  const first = session.select('s1')
  const second = session.select('s2')
  const edit = session.refreshChanges()
  assert.deepEqual(requests.map(request => request.id), ['s1', 's2', 's2'])
  requests[2]!.resolve([{ path: 'a' }, { path: 'b' }])
  await edit
  requests[1]!.resolve([])
  requests[0]!.resolve([{ path: 'c' }])
  await Promise.all([first, second])
  assert.equal(session.sessionId(), 's2')
  assert.equal(session.changedFiles(), 2)
  assert.equal(status.text, '$(diff) 2 changed')
  assert.equal(status.visible, true)

  const pending = session.refreshChanges()
  await session.select('')
  requests[3]!.resolve([{ path: 'a' }])
  await pending
  assert.equal(session.changedFiles(), 0)
  assert.equal(status.visible, false)
})

it('replaces stale counts with an unavailable status and recovers on refresh', async () => {
  const { session, requests, status, logs } = createWindow()
  const selected = session.select('s1')
  requests[0]!.resolve([{ path: 'a' }])
  await selected
  const stale = session.refreshChanges()
  const failed = session.select('s2')
  assert.equal(session.changedFiles(), 0)
  assert.equal(status.visible, false)
  requests[2]!.reject(new Error('offline'))
  await failed
  requests[1]!.reject(new Error('stale'))
  await stale
  assert.equal(logs.length, 1)
  assert.equal(status.text, '$(warning) Changes unavailable')
  assert.match(logs[0]!, /offline/)
  assert.equal(session.changedFiles(), 0)
  assert.equal(status.visible, true)
  const retry = session.refreshChanges()
  requests[3]!.resolve([])
  await retry
  assert.equal(session.changedFiles(), 0)
  assert.equal(status.visible, false)
})
