import { computed, ref, watch } from 'vue'
import { errorText } from '~/lib/error'
import { baseName, dirName, relativePath, statusOf, type TreeRow } from '~/lib/files/tree'
import type { RowMenuItem } from '~/lib/menu'
import { isDesktop, openWithDefaultApp, revealInFolder } from '~~/modules/platform/desktop'
import { useCopyText } from '~/composables/platform/useCopyText'
import { useTerminalRequests } from '~/composables/terminal/useTerminalRequests'
import type { useFileWorkspace } from './useFileWorkspace'
import type { useShow } from '~/composables/panes/useShow'

type FileAction = RowMenuItem & { sep?: boolean }
type FileTarget = Pick<TreeRow, 'path' | 'git' | 'name'> & { dir: boolean }
interface MenuPoint { x: number, y: number }

/**
 * Offers the same file commands from tabs, tree rows and the viewer.
 * @param workspace Open files, roots and status of the active session.
 * @param cwd Session folder, also used before the roots arrive.
 * @param show Shared navigation command for opening a diff.
 * @returns Context menu state and file commands.
 */
export function useFileActions(
  workspace: Pick<ReturnType<typeof useFileWorkspace>, 'sid' | 'remote' | 'openFile' | 'roots' | 'status'>,
  cwd: () => string,
  show: ReturnType<typeof useShow>['show']
) {
  const toast = useToast()
  const copyText = useCopyText()
  const { openTerminal } = useTerminalRequests()
  const desktop = isDesktop()
  const attach = useState<string[]>('composer-attach', () => [])
  const menu = ref<{ row: FileTarget, point: MenuPoint }>()

  const methods = {
    openRow(row: Pick<TreeRow, 'path' | 'git' | 'name' | 'kind'>, point: MenuPoint) {
      menu.value = { row: { path: row.path, dir: row.kind === 'dir', git: row.git, name: row.name }, point }
    },
    openTab(path: string, event: MouseEvent) {
      event.preventDefault()
      menu.value = {
        row: { path, dir: false, git: statusOf(path, workspace.status.value), name: baseName(path) },
        point: { x: event.clientX, y: event.clientY }
      }
    },
    copyPath(path: string, relative = false) {
      const text = relative ? relativePath(path, workspace.roots.value) : path
      return copyText(text, tt('Copied {0}', [relative ? 'relative path' : 'path']))
    },
    mention(path: string) {
      // Only strip the primary working directory. Other roots need an absolute mention.
      for (const folder of [workspace.roots.value[0]?.path, cwd()]) {
        const base = folder?.replace(/\/+$/, '')
        if (base && path.startsWith(base + '/')) return path.slice(base.length + 1)
      }
      return path
    },
    async run(action: FileAction) {
      if (!actions.value.includes(action)) return
      menu.value = undefined
      try {
        await action.run()
      } catch (cause) {
        toast.add({ title: tt('Could not {0}', [action.label.toLowerCase()]), description: errorText(cause), color: 'error' })
      }
    }
  }

  const open = computed<boolean>({
    get: () => !!menu.value,
    set: (value) => {
      if (!value) menu.value = undefined
    }
  })
  const actions = computed<FileAction[]>(() => {
    const row = menu.value?.row
    if (!row) return []
    const { path, dir, git } = row
    const items: FileAction[] = []
    if (!dir) items.push({ label: tt('Open'), run: () => workspace.openFile(path, true) })
    if (!dir && git) items.push({ label: tt('Open in diff'), run: () => show({ kind: 'diff', path }) })
    items.push(
      { label: tt('Attach as context'), run: () => attach.value.push(methods.mention(path)), sep: true },
      { label: tt('Copy path'), run: () => methods.copyPath(path), sep: true },
      { label: tt('Copy relative path'), run: () => methods.copyPath(path, true) }
    )
    if (desktop) {
      items.push({ label: tt('Reveal in Finder'), run: () => revealInFolder(path), sep: true })
      if (!dir) items.push({ label: tt('Open in default app'), run: () => openWithDefaultApp(path) })
    }
    items.push({ label: tt('Open in terminal'), run: () => openTerminal(dir ? path : dirName(path)), sep: !desktop })
    return items
  })

  watch([workspace.sid, workspace.remote, cwd], () => {
    menu.value = undefined
  }, { flush: 'sync' })

  return { menu, open, actions, desktop, openWithDefaultApp, ...methods }
}
