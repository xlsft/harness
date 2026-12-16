import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import { absolutePath, showTargetFile, type FilterHit, type TreeRow } from '~/lib/files/tree'
import type { useFileWorkspace } from './useFileWorkspace'
import type { useShow } from '~/composables/panes/useShow'

type Workspace = Pick<ReturnType<typeof useFileWorkspace>, 'sid' | 'remote' | 'roots' | 'vs' | 'query' | 'openFile' | 'expand' | 'reveal'>

/**
 * Resolves file links, search results and Show requests for this pane.
 * @param workspace Active file view and its tree operations.
 * @param cwd Session directory while the workspace roots are loading.
 * @param target Shared Show request. Other panes own non-file requests.
 * @param tree Mounted tree, hidden while the user is filtering.
 * @returns Highlighted lines, scroll counter and navigation commands.
 */
export function useFileNavigation(
  workspace: Workspace,
  cwd: () => string,
  target: ReturnType<typeof useShow>['target'],
  tree: Readonly<Ref<{ reveal: (path: string) => void } | null>>
) {
  const toast = useToast()
  const filesOpen = useState<string>('files-open-path', () => '')
  const state = ref<{
    lines: Map<string, { start: number, end: number }>
    scroll: number
  }>({ lines: new Map(), scroll: 0 })
  let revision = 0

  const methods = {
    async reveal(path: string, directory = false) {
      const request = ++revision
      const selected = workspace.vs.value.selected
      const found = await workspace.reveal(path)
      if (request !== revision || workspace.vs.value.selected !== selected) return
      if (directory) workspace.expand(path)
      if (directory || found) tree.value?.reveal(path)
    },
    open(path: string) {
      workspace.openFile(path, true)
      return methods.reveal(path)
    },
    openHit(hit: Pick<FilterHit, 'path' | 'dir'>) {
      workspace.query.value = ''
      return hit.dir ? methods.reveal(hit.path, true) : methods.open(hit.path)
    },
    openRow(row: TreeRow, pin: boolean) {
      if (row.deleted) {
        toast.add({ title: `${row.name} was deleted`, description: tt('Open it in the diff to see what it had.'), color: 'neutral' })
        return
      }
      workspace.openFile(row.path, pin)
    }
  }

  const root = computed<string>(() => workspace.roots.value[0]?.path ?? cwd())
  const highlight = computed<{ lines: { start: number, end: number } | null, scroll: number }>(() => ({
    lines: state.value.lines.get(workspace.vs.value.selected) ?? null,
    scroll: state.value.scroll
  }))

  watch([workspace.sid, workspace.remote, cwd], () => {
    revision++
    state.value = { lines: new Map(), scroll: 0 }
    workspace.query.value = ''
  }, { flush: 'sync' })
  watch(target, (request) => {
    if (request?.kind !== 'file') return
    target.value = null
    if (workspace.remote.value) return
    const file = showTargetFile(request, root.value)
    if (file.lines) state.value.lines.set(file.path, file.lines)
    else state.value.lines.delete(file.path)
    state.value.scroll++
    void methods.open(file.path)
  }, { immediate: true })
  watch(filesOpen, (path) => {
    if (!path) return
    filesOpen.value = ''
    if (!workspace.remote.value) void methods.open(absolutePath(path, root.value))
  }, { immediate: true })
  // A request can precede the first root listing.
  watch(workspace.roots, (roots) => {
    const path = workspace.vs.value.selected
    if (roots.length && path && !workspace.remote.value) void methods.reveal(path)
  })
  onScopeDispose(() => {
    revision++
  })

  return { highlight, openHit: methods.openHit, openRow: methods.openRow }
}
