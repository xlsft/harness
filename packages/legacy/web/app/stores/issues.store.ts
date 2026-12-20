import { LocalTrackerService } from '~/gen/harness/agent/v1/trackers_pb'
import { BoardService } from '~/gen/harness/library/v1/boards_pb'
import { ProjectService } from '~/gen/harness/library/v1/projects_pb'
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
  const { client, session } = useSessionClient()
  const connection = useConnectionStore()
  const api = () => client().issues()
  const revisions = { projects: 0, boards: 0, board: 0, list: 0, views: 0 }
  const projects = shallowRef<Project[]>([])
  let boardProject = ''
  const boards = shallowRef<Board[]>([])
  const board = shallowRef<Board>()
  const cards = shallowRef<Card[]>([])
  const list = shallowRef<Card[]>([])
  const views = shallowRef<SavedView[]>([])
  const { reset: resetSelection, ...selection } = createCardSelection(api)

  async function readWorkspace<T>(
    resource: keyof typeof revisions,
    load: (current: () => boolean) => Promise<T> | undefined,
    apply: (result?: T) => void
  ) {
    const revision = ++revisions[resource]
    const current = () => revisions[resource] === revision
    let result: T | undefined
    try {
      const request = load(current)
      result = request ? await request : undefined
    } catch (error) {
      if (current()) throw error
      return
    }
    if (current()) apply(result)
  }

  const methods = {
    ...bindOperations(() => client().rpc(ProjectService), ['deleteProject']),
    ...bindOperations(() => client().rpc(BoardService), ['deleteBoard', 'deleteCard', 'commentCard', 'deleteCardComment', 'deleteSavedView']),
    ...bindOperations(() => client().rpc(LocalTrackerService), ['setFolderProject', 'prepareIssueSession']),
    ...bindOperations(api, [
      'listProjects', 'createProject', 'updateProject', 'setShares',
      'listProviderProjects', 'searchConnection', 'listFolderLinks',
      'createBoard', 'updateBoard', 'syncBoard', 'listFields',
      'createCard', 'updateCard', 'moveCard', 'relate',
      'linkSession', 'retryOutput', 'saveView'
    ]),
    listConnections: useTrackersStore().listConnections,
    loadProjects() {
      return readWorkspace('projects', async (current) => {
        const source = api()
        const rows = await source.listProjects()
        if (rows.length || !current()) return rows
        return [await source.ensureDefaultProject()]
      }, (rows) => {
        projects.value = rows ?? []
      })
    },
    loadBoards(projectId: string) {
      if (boardProject !== projectId) {
        boardProject = projectId
        revisions.board++
        boards.value = []
        board.value = undefined
        cards.value = []
      }
      return readWorkspace('boards', () => projectId ? api().listBoards(projectId) : undefined, (rows) => {
        boards.value = rows ?? []
      })
    },
    loadBoard(boardId: string) {
      if (boardId && boardId !== board.value?.id) {
        board.value = undefined
        cards.value = []
      }
      return readWorkspace('board', () => boardId ? api().getBoard(boardId) : undefined, (result) => {
        board.value = result?.board
        cards.value = result?.cards ?? []
      })
    },
    loadList(filter?: CardFilterInit) {
      return readWorkspace('list', () => filter ? api().listCards(filter) : undefined, (next) => {
        list.value = next ?? []
      })
    },
    loadViews() {
      return readWorkspace('views', () => api().listViews(), (rows) => {
        views.value = rows ?? []
      })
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
    for (const key of Object.keys(revisions) as (keyof typeof revisions)[]) revisions[key]++
    projects.value = []
    boardProject = ''
    boards.value = []
    board.value = undefined
    cards.value = []
    list.value = []
    views.value = []
    resetSelection()
  }, { flush: 'sync' })

  return {
    serverOnly: computed(() => session.transport?.serverOnly),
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
