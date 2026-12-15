import { bindOperations } from '~/lib/operations'
import { defineStore } from 'pinia'
import { computed, shallowRef, watch } from 'vue'
import { useTrackersStore } from '~/stores/trackers.store'
import { useConnectionStore } from '~/stores/connection.store'
import { useSessionClient } from '~/lib/session/client'
import { createCardSelection } from '~/lib/issues/selection'
import type { Board, Card, CardFilterInit, Project, SavedView } from '~/lib/issues/types'

/** Owns the active issue workspace and invalidates outstanding reads on reconnect. */
export const useIssuesStore = defineStore('issues', () => {
  const { client } = useSessionClient()
  const connection = useConnectionStore()
  const api = () => client().issues()
  const state = { projects: 0, boards: 0, board: 0, list: 0, views: 0 }
  const projects = shallowRef<Project[]>([])
  const boards = shallowRef<Board[]>([])
  const board = shallowRef<Board>()
  const cards = shallowRef<Card[]>([])
  const list = shallowRef<Card[]>([])
  const views = shallowRef<SavedView[]>([])
  const { reset: resetSelection, ...selection } = createCardSelection(api)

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
    ...bindOperations(api, [
      'listProjects', 'createProject', 'updateProject', 'deleteProject', 'setShares',
      'listProviderProjects', 'searchConnection', 'listFolderLinks', 'setFolderLink',
      'createBoard', 'updateBoard', 'deleteBoard', 'syncBoard', 'listFields',
      'createCard', 'updateCard', 'deleteCard', 'moveCard', 'relate', 'comment', 'deleteComment',
      'prepareSession', 'linkSession', 'retryOutput', 'saveView', 'deleteView'
    ]),
    listConnections: useTrackersStore().listConnections,
    async loadProjects() {
      const id = ++state.projects
      const source = api()
      const result = await source.listProjects()
      if (id !== state.projects) return
      const next = result.length ? result : [await source.ensureDefaultProject()]
      if (id === state.projects) projects.value = next
    },
    async loadBoards(projectId: string) {
      const id = ++state.boards
      const next = projectId ? await api().listBoards(projectId) : []
      if (id === state.boards) boards.value = next
    },
    loadBoard(boardId: string) {
      if (boardId && boardId !== board.value?.id) {
        board.value = undefined
        cards.value = []
      }
      return readCards('board', () => boardId ? api().getBoard(boardId) : undefined, (result) => {
        board.value = result?.board
        cards.value = result?.cards ?? []
      })
    },
    loadList(filter?: CardFilterInit) {
      return readCards('list', () => filter ? api().listCards(filter) : undefined, (next) => {
        list.value = next ?? []
      })
    },
    async loadViews() {
      const id = ++state.views
      const next = await api().listViews()
      if (id === state.views) views.value = next
    },
    async isAdmin() {
      try {
        return await client().users().isAdmin()
      } catch {
        return false
      }
    }
  }

  watch(() => connection.version, () => {
    for (const key of Object.keys(state) as (keyof typeof state)[]) state[key]++
    projects.value = []
    boards.value = []
    board.value = undefined
    cards.value = []
    list.value = []
    views.value = []
    resetSelection()
  }, { flush: 'sync' })

  return {
    connection: computed(() => connection.version),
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
