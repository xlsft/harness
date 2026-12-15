import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { useSessionStore } from '~/stores/session.store'
import { useIssuesStore } from '~/stores/issues.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import type { Card } from '~/lib/issues/types'

describe('issue workspace', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSessionStore().transport = markRaw(new MockTransport())
  })

  it('ignores a late result for the previous filter', async () => {
    const issues = useIssuesStore()
    const api = useSessionStore().transport!.issues()
    const { cards } = await api.getBoard('brd_flow')
    const delayed = Promise.withResolvers<Card[]>()
    vi.spyOn(api, 'listCards').mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(cards)
    const pending = issues.loadList({ query: 'old' })
    await issues.loadList({ query: 'new' })
    delayed.resolve([])
    await pending
    expect(issues.list).toEqual(cards)
  })

  it('clears data and ignores a board response from a disconnected workspace', async () => {
    const issues = useIssuesStore()
    await issues.loadProjects()
    expect(issues.projects.length).toBeGreaterThan(0)
    const pending = issues.loadBoard('brd_flow')
    useSessionStore().transport = markRaw(new MockTransport())
    await pending
    expect(issues.projects).toEqual([])
    expect(issues.board).toBeUndefined()
    expect(issues.cards).toEqual([])
  })
})
