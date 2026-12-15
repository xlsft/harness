import { bindOperations } from '~/lib/operations'
import { defineStore } from 'pinia'
import { computed, shallowRef, watch } from 'vue'
import { useTrackersStore } from '~/stores/trackers.store'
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

  async function readCards<T>(view: 'board' | 'list', load: () => Promise<T> | undefined, apply: (result?: T) => void) {
    const id = ++state[view]
    const request = load()
    let result: T | undefined
    try {
      result = request ? await request : undefined
    } catch (error) {
      if (id === state[view]) throw error
      return
    }
    if (id === state[view]) apply(result)
  }

  const methods = {
    ...bindOperations(client, [
      'listProjects', 'createProject', 'updateProject', 'deleteProject', 'setShares',
      'listProviderProjects', 'searchConnection', 'listFolderLinks', 'setFolderLink',
      'createBoard', 'updateBoard', 'deleteBoard', 'syncBoard', 'listFields',
      'createCard', 'updateCard', 'deleteCard', 'moveCard', 'relate', 'comment', 'deleteComment',
      'prepareSession', 'linkSession', 'retryOutput', 'saveView', 'deleteView'
    ]),
    listConnections: useTrackersStore().listConnections,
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
    loadBoard(boardId: string) {
      if (boardId && boardId !== board.value?.id) {
        board.value = undefined
        cards.value = []
      }
      return readCards('board', () => boardId ? client().getBoard(boardId) : undefined, (result) => {
        board.value = result?.board
        cards.value = result?.cards ?? []
      })
    },
    loadList(filter?: CardFilterInit) {
      return readCards('list', () => filter ? client().listCards(filter) : undefined, (next) => {
        list.value = next ?? []
      })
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
    }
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
