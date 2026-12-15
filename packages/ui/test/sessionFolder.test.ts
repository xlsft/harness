import { create } from '@bufbuild/protobuf'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { useSessionFolder } from '~/composables/useSessionFolder'
import { ListBranchesResponseSchema, type ListBranchesResponse, type RecentFolder } from '~/gen/harness/agent/v1/agent_pb'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

describe('new session folder', () => {
  beforeEach(() => {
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
})
