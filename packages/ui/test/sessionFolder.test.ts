import { create } from '@bufbuild/protobuf'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, markRaw } from 'vue'
import { useSessionFolder } from '~/composables/session/useSessionFolder'
import { ListBranchesResponseSchema, type ListBranchesResponse, type RecentFolder } from '~/gen/harness/agent/v1/agent_pb'
import { useSessionStore } from '~/stores/session.store'
import { isDesktop, pickFolder } from '~~/modules/platform/desktop'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: vi.fn(), pickFolder: vi.fn() }))

describe('new session folder', () => {
  beforeEach(() => {
    vi.mocked(isDesktop).mockReturnValue(true)
    vi.mocked(pickFolder).mockReset()
    setActivePinia(createPinia())
    useSessionStore().transport = markRaw(new MockTransport())
  })

  it('ignores an old branch response even after selecting the original folder again', async () => {
    const transport = useSessionStore().transport!
    const delayed = Promise.withResolvers<ListBranchesResponse>()
    vi.spyOn(transport, 'listBranches')
      .mockReturnValueOnce(delayed.promise)
      .mockResolvedValue(create(ListBranchesResponseSchema, { current: 'main' }))
    const folder = useSessionFolder('/a', vi.fn())
    folder.baseRef.value = 'previous'
    folder.fromPr.value = '42'
    folder.select('/b')
    expect(folder.baseRef.value).toBe('')
    expect(folder.fromPr.value).toBe('')
    folder.select('/a')
    await vi.waitFor(() => expect(folder.current.value).toBe('main'))
    delayed.resolve(create(ListBranchesResponseSchema, { current: 'stale' }))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(folder.current.value).toBe('main')
  })

  it('preserves a selection made while recent folders are loading', async () => {
    const pending = Promise.withResolvers<RecentFolder[]>()
    vi.spyOn(useSessionStore().transport!, 'listRecentFolders').mockReturnValueOnce(pending.promise)
    const folder = useSessionFolder('/initial', vi.fn())
    const loading = folder.load()
    folder.select('/selected')
    pending.resolve([])
    await loading
    expect(folder.cwd.value).toBe('/selected')
    expect(folder.folders.value.map(item => item.path)).toEqual(['/selected'])
  })

  it('ignores an obsolete native choice even after returning to the same path', async () => {
    const delayed = Promise.withResolvers<string>()
    vi.mocked(pickFolder).mockReturnValueOnce(delayed.promise)
    const folder = useSessionFolder('/initial', vi.fn())
    const opening = folder.pick()
    folder.select('/other')
    folder.select('/initial')
    delayed.resolve('/stale')
    expect(await opening).toBe(false)
    expect(folder.cwd.value).toBe('/initial')
    expect(folder.folders.value.map(item => item.path)).not.toContain('/stale')
  })

  it('keeps one native dialog while recent folders load, then selects its result', async () => {
    const delayed = Promise.withResolvers<string>()
    vi.mocked(pickFolder).mockReturnValueOnce(delayed.promise)
    vi.spyOn(useSessionStore().transport!, 'listRecentFolders').mockResolvedValue([])
    const folder = useSessionFolder('/initial', vi.fn())
    const opening = folder.pick()
    await folder.load()
    expect(await folder.pick()).toBe(false)
    expect(pickFolder).toHaveBeenCalledExactlyOnceWith('/initial')
    delayed.resolve('/selected')
    expect(await opening).toBe(true)
    expect(folder.cwd.value).toBe('/selected')
  })

  it('invalidates stale failures on reconnect and leaves a newer picker active', async () => {
    const first = Promise.withResolvers<string>()
    const second = Promise.withResolvers<string>()
    vi.mocked(pickFolder).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const folder = useSessionFolder('/repo', vi.fn())
    const stale = folder.pick()
    useSessionStore().transport = markRaw(new MockTransport())
    const opening = folder.pick()
    first.reject(new Error('Disconnected'))
    expect(await stale).toBe(false)
    second.resolve('/selected')
    expect(await opening).toBe(true)
    expect(folder.cwd.value).toBe('/selected')
  })

  it('discards a choice after leaving the draft', async () => {
    const scope = effectScope()
    const delayed = Promise.withResolvers<string>()
    vi.mocked(pickFolder).mockReturnValueOnce(delayed.promise)
    const folder = scope.run(() => useSessionFolder('/repo', vi.fn()))!
    const opening = folder.pick()
    scope.stop()
    delayed.resolve('/other')
    expect(await opening).toBe(false)
    expect(folder.cwd.value).toBe('/repo')
  })

  it('closes the web picker on an explicit selection without native access', async () => {
    vi.mocked(isDesktop).mockReturnValue(false)
    const folder = useSessionFolder('/repo', vi.fn())
    await folder.pick()
    expect(folder.browsing.value).toBe(true)
    folder.select('')
    expect(folder.browsing.value).toBe(false)
    expect(pickFolder).not.toHaveBeenCalled()
  })
})
