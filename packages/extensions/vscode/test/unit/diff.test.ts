import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { registerHooks } from 'node:module'
import { it } from 'node:test'
import { commands } from './fixtures/diff.host.ts'

// The VS Code runtime module is only available inside an editor window.
const host = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'vscode') return { url: new URL('./fixtures/diff.host.ts', import.meta.url).href, shortCircuit: true }
    return next(specifier, context)
  }
})
const { DiffController } = await import('../../src/editor/diff.ts')
host.deregister()

const request = { diffId: 'same', path: 'readme.md' }

it('isolates a reopened diff from a late abort of its predecessor', async t => {
  const diffs = new DiffController()
  t.after(() => diffs.dispose())
  const first = new AbortController()
  const original = diffs.show(request, first.signal)
  diffs.accept()
  assert.equal((await original).outcome, 'DIFF_OUTCOME_ACCEPTED')
  const second = new AbortController()
  const replacement = diffs.show(request, second.signal)
  first.abort()
  assert.equal(diffs.count(), 1)
  diffs.reject('new feedback')
  assert.deepEqual(await replacement, { outcome: 'DIFF_OUTCOME_REJECTED', comment: 'new feedback' })
  assert.equal(getEventListeners(second.signal, 'abort').length, 0)
})

it('keeps a new diff open if the dismissed editor command fails late', async t => {
  const diffs = new DiffController()
  t.after(() => diffs.dispose())
  let fail!: (error: Error) => void
  const command = new Promise<void>((_, reject) => { fail = reject })
  t.mock.method(commands, 'executeCommand', (name: string) => name === 'vscode.diff' ? command : Promise.resolve(), { times: 1 })
  const first = new AbortController()
  const original = diffs.show(request, first.signal)
  first.abort()
  assert.equal((await original).outcome, 'DIFF_OUTCOME_DISMISSED')
  const second = new AbortController()
  const replacement = diffs.show(request, second.signal)
  fail(new Error('obsolete'))
  await Promise.resolve()
  assert.equal(diffs.count(), 1)
  second.abort()
  assert.equal((await replacement).outcome, 'DIFF_OUTCOME_DISMISSED')
})

it('releases the abort listener when the editor cannot open a diff', async t => {
  const diffs = new DiffController()
  t.after(() => diffs.dispose())
  t.mock.method(commands, 'executeCommand', () => Promise.reject(new Error('unavailable')), { times: 1 })
  const client = new AbortController()
  await assert.rejects(diffs.show(request, client.signal), /unavailable/)
  assert.equal(diffs.count(), 0)
  assert.equal(getEventListeners(client.signal, 'abort').length, 0)
})

it('skips the editor when the client has already disconnected', async t => {
  const diffs = new DiffController()
  t.after(() => diffs.dispose())
  const editor = t.mock.method(commands, 'executeCommand')
  const result = await diffs.show(request, AbortSignal.abort())
  assert.equal(result.outcome, 'DIFF_OUTCOME_DISMISSED')
  assert.equal(editor.mock.callCount(), 0)
  assert.equal(diffs.count(), 0)
})
