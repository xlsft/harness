import { create } from '@bufbuild/protobuf'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { useConnectionStore } from '~/stores/connection.store'
import { useSessionStore } from '~/stores/session.store'
import { useIssuesStore } from '~/stores/issues.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import { CardSchema } from '~/gen/harness/library/v1/boards_pb'
import { TrackerConnectionScope, type Card, type ProjectMember, type TrackerIssue } from '~/lib/issues/types'

describe('issue workspace', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSessionStore().transport = markRaw(new MockTransport())
  })

  it('drops project, board and view failures from a disconnected workspace', async () => {
    const issues = useIssuesStore()
    const api = useSessionStore().transport!.issues()
    const delayed = Promise.withResolvers<never>()
    vi.spyOn(api, 'listProjects').mockReturnValueOnce(delayed.promise)
    vi.spyOn(api, 'listBoards').mockReturnValueOnce(delayed.promise)
    vi.spyOn(api, 'listViews').mockReturnValueOnce(delayed.promise)
    const pending = Promise.all([issues.loadProjects(), issues.loadBoards('prj_core'), issues.loadViews()])
    useSessionStore().transport = markRaw(new MockTransport())
    delayed.reject(new Error('previous workspace'))
    await expect(pending).resolves.toEqual([undefined, undefined, undefined])
  })

  it('skips default creation for a superseded project list and reports current failures', async () => {
    const issues = useIssuesStore()
    const api = useSessionStore().transport!.issues()
    const delayed = Promise.withResolvers<never[]>()
    const ensure = vi.spyOn(api, 'ensureDefaultProject')
    const projects = vi.spyOn(api, 'listProjects').mockReturnValueOnce(delayed.promise)
    const pending = issues.loadProjects()
    await issues.loadProjects()
    delayed.resolve([])
    await pending
    expect(ensure).not.toHaveBeenCalled()
    projects.mockRejectedValueOnce(new Error('current workspace'))
    await expect(issues.loadProjects()).rejects.toThrow('current workspace')
  })

  it('ignores an obsolete default project failure after a new load', async () => {
    const issues = useIssuesStore()
    const api = useSessionStore().transport!.issues()
    vi.spyOn(api, 'listProjects').mockResolvedValueOnce([])
    const delayed = Promise.withResolvers<never>()
    const started = Promise.withResolvers<undefined>()
    vi.spyOn(api, 'ensureDefaultProject').mockImplementationOnce(() => {
      started.resolve(undefined)
      return delayed.promise
    })
    const pending = issues.loadProjects()
    await started.promise
    await issues.loadProjects()
    delayed.reject(new Error('obsolete default'))
    await expect(pending).resolves.toBeUndefined()
    expect(issues.projects.length).toBeGreaterThan(0)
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

  it('ignores an obsolete board error but reports a failed current refresh', async () => {
    const issues = useIssuesStore()
    const api = useSessionStore().transport!.issues()
    const delayed = Promise.withResolvers<Awaited<ReturnType<typeof api.getBoard>>>()
    const board = vi.spyOn(api, 'getBoard').mockReturnValueOnce(delayed.promise)
    const pending = issues.loadBoard('previous')
    await issues.loadBoard('brd_flow')
    delayed.reject(new Error('Old board failed'))
    await pending
    expect(issues.board?.id).toBe('brd_flow')
    board.mockRejectedValueOnce(new Error('Refresh failed'))
    await expect(issues.loadBoard('brd_flow')).rejects.toThrow('Refresh failed')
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

  it('follows the shared connection version even when two transports share the issues service', async () => {
    const session = useSessionStore()
    const connection = useConnectionStore()
    const first = markRaw(new MockTransport())
    session.transport = first
    const issues = useIssuesStore()
    await issues.loadBoard('brd_flow')
    const previous = issues.connection
    const next = markRaw(new MockTransport())
    vi.spyOn(next, 'issues').mockReturnValue(first.issues())
    session.transport = next
    expect(issues.connection).toBe(connection.version)
    expect(issues.connection).not.toBe(previous)
    expect(issues.board).toBeUndefined()
    expect(issues.cards).toEqual([])
    await issues.loadBoard('brd_flow')
    expect(next.issues).toHaveBeenCalledOnce()
    expect(issues.board?.id).toBe('brd_flow')
  })

  it('keeps the selected card when a device tracker answers after a switch', async () => {
    const issues = useIssuesStore()
    const api = useSessionStore().transport!.issues()
    const detail = await api.getCard('crd_1')
    const card = create(CardSchema, {
      id: detail.card.id, boardId: detail.card.boardId, projectId: detail.card.projectId,
      external: { connection: { scope: TrackerConnectionScope.DEVICE, id: 'local' }, externalId: 'LOCAL-1' }
    })
    vi.spyOn(api, 'getCard').mockResolvedValueOnce({ ...detail, card, issue: undefined })
    const tracker = Promise.withResolvers<TrackerIssue | undefined>()
    const started = Promise.withResolvers<undefined>()
    const device = vi.spyOn(api, 'deviceIssue').mockImplementationOnce(() => {
      started.resolve(undefined)
      return tracker.promise
    })
    const board = vi.spyOn(api, 'getBoard')

    const first = issues.loadDetail(card.id)
    await started.promise
    expect(device).toHaveBeenCalledWith('local', 'LOCAL-1')
    await issues.loadDetail('crd_2')
    tracker.resolve(undefined)
    await first

    expect(issues.detail?.card.id).toBe('crd_2')
    expect(issues.detailBoard?.id).toBe('brd_flow')
    expect(board).toHaveBeenCalledOnce()
  })

  it('resets the entire selection and discards late project members on reconnect', async () => {
    const issues = useIssuesStore()
    const api = useSessionStore().transport!.issues()
    const users = await api.listMembers('prj_core')
    const delayed = Promise.withResolvers<ProjectMember[]>()
    const started = Promise.withResolvers<undefined>()
    vi.spyOn(api, 'listMembers').mockImplementationOnce(() => {
      started.resolve(undefined)
      return delayed.promise
    })
    const pending = issues.loadDetail('crd_1')
    await started.promise
    expect(issues.detail?.card.id).toBe('crd_1')
    expect(issues.detailBoard?.id).toBe('brd_flow')

    useSessionStore().transport = markRaw(new MockTransport())
    delayed.resolve(users)
    await pending
    expect(issues.detail).toBeUndefined()
    expect(issues.detailBoard).toBeUndefined()
    expect(issues.members).toEqual([])
  })

  it('retains the card and its board if project members become unavailable', async () => {
    const issues = useIssuesStore()
    const api = useSessionStore().transport!.issues()
    await issues.loadDetail('crd_1')
    expect(issues.members).toHaveLength(1)
    vi.spyOn(api, 'listMembers').mockRejectedValueOnce(new Error('Not allowed'))
    await issues.loadDetail('crd_1')
    expect(issues.detail?.card.id).toBe('crd_1')
    expect(issues.detailBoard?.id).toBe('brd_flow')
    expect(issues.members).toEqual([])
  })
})
