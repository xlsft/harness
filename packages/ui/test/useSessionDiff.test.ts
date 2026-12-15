// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, shallowRef } from 'vue'
import { useSessionDiff } from '~/composables/review/useSessionDiff'
import { createSessionState } from '~/lib/session/reducer'

const files = vi.hoisted(() => ({ diff: vi.fn(), fileDiff: vi.fn() }))
vi.mock('~/stores/files.store', () => ({ useFilesStore: () => files }))
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => ({ version: 1 }) }))

const hunk = (line: string) => ({ oldStart: 1, oldLines: 0, newStart: 1, newLines: 1, lines: [line] })
const large = (version: string) => ({ version, large: true, files: [{ path: '/same', hunks: [] }] })

describe('session changes', () => {
  beforeEach(() => {
    vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
    files.diff.mockResolvedValue(large('initial'))
  })

  afterEach(() => {
    vi.resetAllMocks()
    vi.unstubAllGlobals()
  })

  function render() {
    const session = shallowRef(createSessionState('one'))
    let pane!: ReturnType<typeof useSessionDiff>
    const wrapper = mount({
      setup() {
        pane = useSessionDiff(() => session.value)
        return () => null
      }
    })
    return { pane, session, wrapper }
  }

  it('rejects stale file hunks even if the same path is already in flight', async () => {
    const old = Promise.withResolvers<unknown>()
    files.fileDiff.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ hunks: [hunk('+new')] })
    const { pane, wrapper } = render()
    await flushPromises()
    pane.review.value.collapsed['/same'] = false
    await flushPromises()
    files.diff.mockResolvedValueOnce(large('new'))
    await pane.refresh()
    await flushPromises()
    old.resolve({ hunks: [hunk('+old')] })
    await flushPromises()
    expect(files.fileDiff).toHaveBeenCalledTimes(2)
    expect(pane.hunksOf(pane.groups.value[0]!)).toEqual([hunk('+new')])
    wrapper.unmount()
  })

  it('keeps bases, review flags and cached versions separate across sessions', async () => {
    const { pane, session, wrapper } = render()
    await flushPromises()
    pane.toggleViewed('/same')
    const choice = { kind: 'ref', ref: 'main' } as const
    pane.pickBase(choice)
    await flushPromises()
    session.value = createSessionState('two')
    await flushPromises()
    expect(files.diff).toHaveBeenLastCalledWith('two', '', { kind: 'all' })
    expect(pane.review.value.viewed).toEqual({})
    session.value = createSessionState('one')
    await flushPromises()
    expect(files.diff).toHaveBeenLastCalledWith('one', 'initial', choice)
    expect(pane.review.value.viewed['/same']).toBe(true)
    wrapper.unmount()
  })

  it('does not publish a response after unmount or a base change', async () => {
    const first = Promise.withResolvers<unknown>()
    const last = Promise.withResolvers<unknown>()
    files.diff.mockReturnValueOnce(first.promise).mockReturnValueOnce(last.promise)
    const { pane, wrapper } = render()
    pane.pickBase({ kind: 'uncommitted' })
    first.resolve(large('old-base'))
    await flushPromises()
    expect(pane.live.value).toBeUndefined()
    expect(pane.refreshing.value).toBe(true)
    wrapper.unmount()
    last.resolve(large('after-close'))
    await flushPromises()
    expect(pane.live.value).toBeUndefined()
  })
})
