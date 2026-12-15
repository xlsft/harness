import { computed, onScopeDispose, ref, watch } from 'vue'
import { useIssuesStore } from '~/stores/issues.store'

/**
 * Coordinate project, board and card selection for the mounted issue workspace.
 * @param act Run a navigation request through the frame's error handling.
 * @returns Selection refs, readiness and reload operations for the frame.
 */
export function useIssueWorkspace(act: (action: () => Promise<unknown>) => Promise<void>) {
  const issues = useIssuesStore()
  const projectId = ref<string>('')
  const boardId = ref<string>('')
  const loaded = ref<boolean>(false)
  const project = computed(() => issues.projects.find(row => row.id === projectId.value))
  let workspaceRevision = 0
  let boardRevision = 0

  async function loadBoards(selected = boardId.value) {
    const revision = ++boardRevision
    const connection = issues.connection
    const id = projectId.value
    await issues.loadBoards(id)
    if (revision !== boardRevision || connection !== issues.connection || id !== projectId.value) return
    boardId.value = issues.boards.some(row => row.id === selected) ? selected : issues.boards[0]?.id ?? ''
    await issues.loadBoard(boardId.value)
  }

  async function loadProjects() {
    const connection = issues.connection
    if (!connection) return
    const revision = ++workspaceRevision
    const current = () => revision === workspaceRevision && connection === issues.connection
    boardRevision++
    loaded.value = false
    await act(async () => {
      await Promise.all([issues.loadProjects(), issues.loadViews()])
      if (!current()) return
      if (!project.value) projectId.value = issues.projects[0]?.id ?? ''
      await loadBoards()
      if (current()) loaded.value = true
    })
  }

  function retire() {
    workspaceRevision++
    boardRevision++
  }

  onScopeDispose(retire)
  watch(() => issues.connection, () => {
    retire()
    projectId.value = ''
    boardId.value = ''
    loaded.value = false
    if (issues.connection) void loadProjects()
  })

  return { projectId, boardId, project, loaded, loadProjects, loadBoards }
}
