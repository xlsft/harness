import { computed, onScopeDispose, ref, watch } from 'vue'
import { useIssueList } from './useIssueList'
import { useIssueCreation } from './useIssueCreation'
import { errorText } from '~/lib/error'
import { ProjectLevel, type Card } from '~/lib/issues/types'
import { useIssuesStore } from '~/stores/issues.store'

/**
 * Coordinate board selection, inline creation and the filtered list for one issue workspace.
 * @returns The current project, board commands, list controls, drafts and shared feedback.
 */
export function useIssueWorkspace() {
  const issues = useIssuesStore()
  const projectId = ref<string>('')
  const boardId = ref<string>('')
  const loaded = ref<boolean>(false)
  const loadingBoards = ref<boolean>(false)
  const error = ref<string>()
  const shared = ref<boolean>(false)
  const pending = ref<Set<string>>(new Set())
  const project = computed(() => issues.projects.find(row => row.id === projectId.value))
  const canManage = computed(() => project.value?.level === ProjectLevel.MANAGE)
  watch([projectId, canManage, () => issues.connection], () => {
    shared.value = false
  }, { flush: 'sync' })
  let workspaceRevision = 0
  let boardRevision = 0

  const { loadList, filter, ...list } = useIssueList({ projectId, loaded, selectProject, act })
  const drafts = useIssueCreation({
    act,
    projectId: () => projectId.value,
    shared: () => canManage.value && shared.value,
    filter: () => filter.value,
    loadBoards,
    refreshCards
  })

  async function act(action: () => Promise<unknown>, current = () => true) {
    // Concurrent board and list reads must not clear one another's failures on success.
    const revision = workspaceRevision
    error.value = undefined
    try {
      await action()
    } catch (cause) {
      if (revision === workspaceRevision && current()) error.value = errorText(cause)
    }
  }

  async function refreshCards() {
    await Promise.all([issues.loadBoard(boardId.value), loadList()])
  }

  async function loadBoards(selected = boardId.value) {
    const revision = ++boardRevision
    const id = projectId.value
    loadingBoards.value = true
    try {
      await issues.loadBoards(id)
      if (revision !== boardRevision || id !== projectId.value) return
      boardId.value = issues.boards.some(row => row.id === selected) ? selected : issues.boards[0]?.id ?? ''
      await issues.loadBoard(boardId.value)
    } finally {
      if (revision === boardRevision) loadingBoards.value = false
    }
  }

  async function loadProjects() {
    if (!issues.connection) return
    const revision = ++workspaceRevision
    boardRevision++
    loaded.value = false
    await act(async () => {
      await Promise.all([issues.loadProjects(), issues.loadViews()])
      if (revision !== workspaceRevision) return
      if (!project.value) projectId.value = issues.projects[0]?.id ?? ''
      await loadBoards()
      if (revision === workspaceRevision) loaded.value = true
    })
  }

  function selectProject(id: string) {
    projectId.value = id
    boardId.value = ''
    return act(() => loadBoards())
  }

  function selectBoard(id: string) {
    boardId.value = id
    return act(refreshCards)
  }

  function retireCommands() {
    pending.value = new Set()
  }

  function change(key: string, write: () => Promise<unknown>, refreshOnFailure = false) {
    const active = pending.value
    if (!issues.board || active.has(key)) return
    const current = () => active === pending.value
    active.add(key)
    return act(async () => {
      let accepted = false
      try {
        await write()
        accepted = true
      } finally {
        // A rejected move may indicate that another client has moved the card.
        if (current() && (accepted || refreshOnFailure)) await refreshCards()
      }
    }, current).finally(() => active.delete(key))
  }

  const syncing = computed<boolean>(() => pending.value.has('sync'))
  const commands = {
    retrying: (id: string) => pending.value.has(`retry:${id}`),
    moving: (id: string) => pending.value.has(`move:${id}`),
    sync() {
      const id = boardId.value
      return change('sync', () => issues.syncBoard(id))
    },
    retryOutput(id: string) {
      return change(`retry:${id}`, () => issues.retryOutput(id))
    },
    move(card: Card, stageId: string, beforeCardId: string) {
      if (card.id === beforeCardId || card.boardId !== boardId.value) return
      return change(`move:${card.id}`, () => issues.moveCard(card.id, { stageId, beforeCardId, expectedVersion: card.version }), true)
    },
    refresh: () => act(refreshCards)
  }

  function retire() {
    workspaceRevision++
    boardRevision++
    retireCommands()
  }

  onScopeDispose(retire)
  watch([projectId, boardId], retireCommands, { flush: 'sync' })
  watch(() => issues.connection, () => {
    retire()
    projectId.value = ''
    boardId.value = ''
    loaded.value = false
    loadingBoards.value = false
    error.value = undefined
    if (issues.connection) void loadProjects()
  }, { flush: 'sync' })

  return {
    projectId, boardId, project, loaded, loadingBoards, error, shared, canManage, syncing,
    loadProjects, selectProject, selectBoard, drafts, commands, ...list
  }
}
