import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MessageQueue } from '../src/message.queue.ts'
import type { SystemMessage } from '../src/protocol.ts'

test('a later read cannot take a message already assigned to a pending reader', async () => {
  const queue = new MessageQueue()
  const first = queue.next()
  const init: SystemMessage = { type: 'system', subtype: 'init', session_id: 's1', uuid: '1' }
  queue.push(init)
  const second = queue.next()
  queue.close()
  assert.deepEqual(await Promise.all([first, second]), [init, undefined])
})

test('unread messages drain before a process error, even after a second close', async () => {
  const queue = new MessageQueue()
  const init: SystemMessage = { type: 'system', subtype: 'init', session_id: 's1', uuid: '1' }
  const failure = new Error('process failed')
  queue.push(init)
  queue.close(failure)
  queue.close()
  assert.equal(await queue.next(), init)
  await assert.rejects(queue.next(), error => error === failure)
})

test('preserves arrival order across partially drained message and reader batches', async () => {
  const queue = new MessageQueue()
  const message = (uuid: string): SystemMessage => ({ type: 'system', subtype: 'init', session_id: 's1', uuid })
  queue.push(message('a'))
  queue.push(message('b'))
  assert.equal((await queue.next())?.uuid, 'a')
  queue.push(message('c'))
  assert.equal((await queue.next())?.uuid, 'b')
  assert.equal((await queue.next())?.uuid, 'c')

  const readers = [queue.next(), queue.next()]
  queue.push(message('d'))
  readers.push(queue.next(), queue.next())
  queue.push(message('e'))
  queue.push(message('f'))
  queue.close()
  assert.deepEqual((await Promise.all(readers)).map(item => item?.uuid), ['d', 'e', 'f', undefined])
})
