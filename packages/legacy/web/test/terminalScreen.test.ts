// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { mountTerminalScreen } from '~/lib/terminal/screen'

afterEach(() => {
  vi.useRealTimers()
})

it('lets xterm finish viewport initialization when splitting replaces a new screen', () => {
  vi.useFakeTimers()
  const events: string[] = []
  const screen = {
    open() {
      setTimeout(() => events.push('measure'), 0)
    },
    dispose() {
      events.push('dispose')
    }
  }
  const release = mountTerminalScreen(screen, document.createElement('div'))
  release()
  vi.runAllTimers()
  release()
  expect(events).toEqual(['measure', 'dispose'])
})

it('disposes an initialized terminal synchronously', () => {
  vi.useFakeTimers()
  const screen = { open: vi.fn(), dispose: vi.fn() }
  const release = mountTerminalScreen(screen, document.createElement('div'))
  vi.runAllTimers()
  expect(screen.dispose).not.toHaveBeenCalled()
  release()
  expect(screen.dispose).toHaveBeenCalledOnce()
})
