import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventPacer, isPacedEvent, LIVE_FRAME_MS } from '~/lib/session/pacing'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('live event pacing', () => {
  it('trickles a burst in small ordered batches and flushes everything at a barrier', () => {
    const seen: string[] = []
    const pacer = new EventPacer<string>(e => seen.push(e), false)
    for (let i = 0; i < 10; i++) pacer.push(`tool-${i}`)
    expect(seen).toEqual([])
    vi.advanceTimersByTime(LIVE_FRAME_MS)
    expect(seen).toEqual(['tool-0', 'tool-1'])
    pacer.flush()
    seen.push('question')
    expect(seen).toEqual([...Array.from({ length: 10 }, (_, i) => `tool-${i}`), 'question'])
    vi.advanceTimersByTime(100)
    expect(seen).toHaveLength(11)
  })

  it('accelerates a large backlog and applies backpressure without dropping or reordering events', () => {
    const seen: number[] = []
    const pacer = new EventPacer<number>(e => seen.push(e), false)
    for (let i = 0; i < 70; i++) pacer.push(i)
    vi.advanceTimersByTime(LIVE_FRAME_MS)
    expect(seen).toEqual(Array.from({ length: 32 }, (_, i) => i))
    for (let i = 70; i < 326; i++) pacer.push(i)
    expect(seen.length).toBeGreaterThan(32)
    expect(seen.length).toBeLessThan(326)
    expect(new Set(seen).size).toBe(seen.length)
    pacer.flush()
    expect(seen).toEqual(Array.from({ length: 326 }, (_, i) => i))
  })

  it('bypasses animation pacing for reduced motion', () => {
    const seen: string[] = []
    const pacer = new EventPacer<string>(e => seen.push(e), true)
    pacer.push('text')
    pacer.push('tool')
    expect(seen).toEqual(['text', 'tool'])
  })

  it('paces only deltas and tool calls, never questions or completion', () => {
    expect(isPacedEvent({ event: { case: 'assistantDelta' } })).toBe(true)
    expect(isPacedEvent({ event: { case: 'toolCallStarted' } })).toBe(true)
    expect(isPacedEvent({ event: { case: 'toolCallFinished' } })).toBe(true)
    expect(isPacedEvent({ event: { case: 'questionAsked' } })).toBe(false)
    expect(isPacedEvent({ event: { case: 'turnFinished' } })).toBe(false)
  })
})
