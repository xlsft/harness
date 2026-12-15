// @vitest-environment happy-dom
import { effectScope } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useNow } from '~/composables/platform/useNow'

afterEach(() => vi.useRealTimers())

it('shares one clock, releases it with the last view and refreshes on return', () => {
  vi.useFakeTimers()
  vi.setSystemTime(1000)
  const first = effectScope()
  const second = effectScope()
  const reopened = effectScope()
  try {
    const now = first.run(useNow)!
    expect(now.value).toBe(1000)
    expect(second.run(useNow)).toBe(now)
    expect(vi.getTimerCount()).toBe(1)
    first.stop()
    vi.advanceTimersByTime(1000)
    expect(now.value).toBe(2000)
    second.stop()
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(3000)
    expect(reopened.run(useNow)!.value).toBe(5000)
  } finally {
    first.stop()
    second.stop()
    reopened.stop()
  }
  expect(vi.getTimerCount()).toBe(0)
})
