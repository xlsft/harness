// @vitest-environment happy-dom
import { effectScope, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { createGreeting, resolveGreeting } from '~/lib/session/greeting'
import { useGreeting } from '~/composables/session/useGreeting'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  localStorage.clear()
})

it.each([
  [0, 'night'], [4, 'night'], [5, 'morning'], [11, 'morning'],
  [12, 'afternoon'], [16, 'afternoon'], [17, 'evening'],
  [22, 'evening'], [23, 'night']
] as const)('selects the local pool at hour %i or the general pool with equal odds', (hour, pool) => {
  const date = new Date(2026, 11, 20, hour)
  vi.spyOn(Math, 'random').mockReturnValueOnce(0.5).mockReturnValueOnce(0.499)
  expect(createGreeting(date).pool).toBe(pool)
  expect(createGreeting(date).pool).toBe('general')
})

it('selects a stable index within a pool using the local date', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.1)
  const prompts = new Set<string>()
  for (let day = 1; day <= 31; day++) {
    const date = new Date(2026, 11, day)
    const choice = createGreeting(date)
    expect(createGreeting(new Date(2026, 11, day, 23, 59)).index).toBe(choice.index)
    prompts.add(resolveGreeting(choice, date.getTime())!)
  }
  expect(prompts.size).toBe(8)
})

it('keeps a choice across reload and midnight until exactly two hours after selection', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 31, 22, 30))
  vi.stubGlobal('useState', () => ref())
  const coin = vi.spyOn(Math, 'random').mockReturnValue(0.9)
  const first = effectScope()
  const original = first.run(useGreeting)!.value
  expect(original).toBeTruthy()
  first.stop()
  vi.setSystemTime(new Date(2027, 0, 1, 0, 29, 59))
  const next = effectScope()
  try {
    const phrase = next.run(useGreeting)!
    expect(phrase.value).toBe(original)
    expect(coin).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1000)
    expect(coin).toHaveBeenCalledTimes(2)
    expect(phrase.value).not.toBe(original)
  } finally {
    next.stop()
  }
})
