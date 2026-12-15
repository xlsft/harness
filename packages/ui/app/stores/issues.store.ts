import { defineStore } from 'pinia'
import { computed, shallowRef, watch } from 'vue'
import { useSessionStore } from '~/stores/session.store'
import { createCardSelection } from '~/lib/issues/selection'
import type { Board, Card, CardFilterInit, IssuesApi, Project, SavedView } from '~/lib/issues/types'

/** Owns the active issue workspace and invalidates outstanding reads on reconnect. */
export const useIssuesStore = defineStore('issues', () => {
  const session = useSessionStore()
  const api = computed<IssuesApi | undefined>(() => session.transport?.issues())
  const connection = shallowRef<number>(api.value ? 1 : 0)
  let version = connection.value
  const state = { projects: 0, boards: 0, board: 0, list: 0, views: 0 }
  const projects = shallowRef<Project[]>([])
  const boards = shallowRef<Board[]>([])
  const board = shallowRef<Board>()
  const cards = shallowRef<Card[]>([])
  const list = shallowRef<Card[]>([])
  const views = shallowRef<SavedView[]>([])
  const { reset: resetSelection, ...selection } = createCardSelection(client)

  function client() {
    if (!api.value) throw new Error('Not connected')
    return api.value
  }

  const methods = {
    listProjects: (...args: Parameters<IssuesApi['listProjects']>) => client().listProjects(...args),
    prepareSession: (...args: Parameters<IssuesApi['prepareSession']>) => client().prepareSession(...args),
    linkSession: (...args: Parameters<IssuesApi['linkSession']>) => client().linkSession(...args),
    async loadProjects() {
      const id = ++state.projects
      const source = client()
      const result = await source.listProjects()
      if (id !== state.projects) return
      const next = result.length ? result : [await source.ensureDefaultProject()]
      if (id === state.projects) projects.value = next
    },
    async loadBoards(projectId: string) {
      const id = ++state.boards
      const next = projectId ? await client().listBoards(projectId) : []
      if (id === state.boards) boards.value = next
    },
    async loadBoard(boardId: string) {
      const id = ++state.board
      if (boardId !== board.value?.id) {
        board.value = undefined
        cards.value = []
      }
      if (!boardId) return
      const result = await client().getBoard(boardId)
      if (id !== state.board) return
      board.value = result.board
      cards.value = result.cards
    },
    async loadList(filter?: CardFilterInit) {
      const id = ++state.list
      const next = filter ? await client().listCards(filter) : []
      if (id === state.list) list.value = next
    },
    async loadViews() {
      const id = ++state.views
      const next = await client().listViews()
      if (id === state.views) views.value = next
    },
    async isAdmin() {
      try {
        return await session.transport?.users().isAdmin() ?? false
      } catch {
        return false
      }
    },
    listConnections: (...args: Parameters<IssuesApi['listConnections']>) => client().listConnections(...args),
    listFolderLinks: (...args: Parameters<IssuesApi['listFolderLinks']>) => client().listFolderLinks(...args),
    listProviderProjects: (...args: Parameters<IssuesApi['listProviderProjects']>) => client().listProviderProjects(...args),
    searchConnection: (...args: Parameters<IssuesApi['searchConnection']>) => client().searchConnection(...args),
    listFields: (...args: Parameters<IssuesApi['listFields']>) => client().listFields(...args),
    createBoard: (...args: Parameters<IssuesApi['createBoard']>) => client().createBoard(...args),
    updateBoard: (...args: Parameters<IssuesApi['updateBoard']>) => client().updateBoard(...args),
    deleteBoard: (...args: Parameters<IssuesApi['deleteBoard']>) => client().deleteBoard(...args),
    syncBoard: (...args: Parameters<IssuesApi['syncBoard']>) => client().syncBoard(...args),
    createProject: (...args: Parameters<IssuesApi['createProject']>) => client().createProject(...args),
    updateProject: (...args: Parameters<IssuesApi['updateProject']>) => client().updateProject(...args),
    deleteProject: (...args: Parameters<IssuesApi['deleteProject']>) => client().deleteProject(...args),
    setShares: (...args: Parameters<IssuesApi['setShares']>) => client().setShares(...args),
    setFolderLink: (...args: Parameters<IssuesApi['setFolderLink']>) => client().setFolderLink(...args),
    createCard: (...args: Parameters<IssuesApi['createCard']>) => client().createCard(...args),
    updateCard: (...args: Parameters<IssuesApi['updateCard']>) => client().updateCard(...args),
    deleteCard: (...args: Parameters<IssuesApi['deleteCard']>) => client().deleteCard(...args),
    moveCard: (...args: Parameters<IssuesApi['moveCard']>) => client().moveCard(...args),
    retryOutput: (...args: Parameters<IssuesApi['retryOutput']>) => client().retryOutput(...args),
    comment: (...args: Parameters<IssuesApi['comment']>) => client().comment(...args),
    deleteComment: (...args: Parameters<IssuesApi['deleteComment']>) => client().deleteComment(...args),
    relate: (...args: Parameters<IssuesApi['relate']>) => client().relate(...args),
    saveView: (...args: Parameters<IssuesApi['saveView']>) => client().saveView(...args),
    deleteView: (...args: Parameters<IssuesApi['deleteView']>) => client().deleteView(...args)
  }

  watch(api, () => {
    for (const key of Object.keys(state) as (keyof typeof state)[]) state[key]++
    projects.value = []
    boards.value = []
    board.value = undefined
    cards.value = []
    list.value = []
    views.value = []
    resetSelection()
    connection.value = api.value ? ++version : 0
  }, { flush: 'sync' })

  return {
    connection: connection as Readonly<typeof connection>,
    projects: projects as Readonly<typeof projects>,
    boards: boards as Readonly<typeof boards>,
    board: board as Readonly<typeof board>,
    cards: cards as Readonly<typeof cards>,
    list: list as Readonly<typeof list>,
    views: views as Readonly<typeof views>,
    ...selection,
    ...methods
  }
})
