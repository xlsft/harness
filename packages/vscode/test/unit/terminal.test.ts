import assert from 'node:assert/strict'
import { it } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import type { TerminalShellExecution, TerminalShellExecutionEndEvent, TerminalShellExecutionStartEvent } from 'vscode'
import { TerminalWatcher } from '../../src/editor/terminal.ts'

function event<T>() {
  const listeners = new Set<(value: T) => void>()
  return {
    subscribe(listener: (value: T) => void) {
      listeners.add(listener)
      return { dispose: () => listeners.delete(listener) }
    },
    fire(value: T) {
      for (const listener of listeners) listener(value)
    },
    listeners
  }
}

function delayedOutput() {
  let resolve!: (value: string) => void
  const promise = new Promise<string>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function setup() {
  const start = event<TerminalShellExecutionStartEvent>()
  const end = event<TerminalShellExecutionEndEvent>()
  const watcher = new TerminalWatcher({
    onDidStartTerminalShellExecution: start.subscribe,
    onDidEndTerminalShellExecution: end.subscribe
  })
  function run(value: string, output: Promise<string>) {
    const execution: TerminalShellExecution = {
      commandLine: { value, confidence: 2, isTrusted: true },
      cwd: undefined,
      async *read() { yield await output }
    }
    start.fire({ execution } as TerminalShellExecutionStartEvent)
    return (exitCode: number | undefined) => end.fire({ execution, exitCode } as TerminalShellExecutionEndEvent)
  }
  return { watcher, run, start, end }
}

it('captures an exit reported before output finishes and keeps the latest completed command', async () => {
  const { watcher, run } = setup()
  const pending = delayedOutput()
  const earlier = run('earlier', pending.promise)
  earlier(1)
  const later = run('later', Promise.resolve('ok\r\n'))
  later(0)
  await setImmediate()
  assert.deepEqual(watcher.lastCommand(), { command: 'later', output: 'ok\n', exitCode: 0 })
  pending.resolve('late')
  await setImmediate()
  assert.equal(watcher.lastCommand()?.command, 'later')
  watcher.dispose()
})

it('waits briefly for a late exit and releases all listeners and pending captures on disposal', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { watcher, run, start, end } = setup()
  const finish = run('first', Promise.resolve('failed'))
  await setImmediate()
  assert.equal(watcher.lastCommand(), undefined)
  finish(2)
  await setImmediate()
  assert.equal(watcher.lastCommand()?.exitCode, 2)
  run('missing exit', Promise.resolve('partial'))
  await setImmediate()
  t.mock.timers.tick(1000)
  await setImmediate()
  assert.deepEqual(watcher.lastCommand(), { command: 'missing exit', output: 'partial', exitCode: undefined })
  run('waiting', Promise.resolve('discard'))
  const pending = delayedOutput()
  run('reading', pending.promise)
  await setImmediate()
  watcher.dispose()
  pending.resolve('discard')
  await setImmediate()
  t.mock.timers.tick(1000)
  await setImmediate()
  assert.equal(start.listeners.size + end.listeners.size, 0)
  assert.equal(watcher.lastCommand()?.command, 'missing exit')
})
