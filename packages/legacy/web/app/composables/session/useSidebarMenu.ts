import { computed, ref, watch, type Ref } from 'vue'
import { useWebChatStore } from '~/stores/webChat.store'
import type { SessionMeta } from '~/lib/session/types'
import type { IconName } from '~~/modules/ui/utils/icons'
import { deleteSessionWithRecovery } from '~/lib/session/recovery'
import { useSessionNavigation } from './useSessionNavigation'
import { useCopyText } from '~/composables/platform/useCopyText'
import { saveFile } from '~/lib/download'
import { useMenuCommand } from '~/composables/navigation/useRowMenuAction'
import { ExportFormat } from '~/lib/library/types'
import type { RowMenuItem } from '~/lib/menu'
import { tt } from '~~/modules/locales/runtime'
import { useTerminalRequests } from '~/composables/terminal/useTerminalRequests'
import { isDesktop, listFolderTargets, openFolder, openExternal, revealInFolder } from '~~/modules/platform/desktop'

/**
 * Share local folder commands and action feedback between sidebar menus.
 * @param open Menu visibility controlled by the sidebar.
 * @param kind Row whose update can fail.
 * @param folder Current path, resolved when a command runs.
 * @returns Host-supported folder items and a runner that closes the menu first.
 */
export function useSidebarMenu(open: Ref<boolean>, kind: 'group' | 'session', folder: () => string) {
  const execute = useMenuCommand(open)
  const copyText = useCopyText()
  const desktop = isDesktop()
  const folderActions = computed<(RowMenuItem & { icon: 'folder' | 'copy' })[]>(() => {
    const copy = { icon: 'copy' as const, label: tt('Copy path'), run: () => copyText(folder()) }
    if (!desktop) return [copy]
    return [{ icon: 'folder', label: tt('Show in Finder'), run: () => revealInFolder(folder()) }, copy]
  })

  function run(action: () => unknown) {
    return execute(action, () => kind === 'group' ? tt('Could not update the group') : tt('Could not update the session'))
  }

  return { folderActions, run }
}

/**
 * Bind session-specific navigation and downloads to the selected sidebar row.
 * @param id Current session ID.
 * @param openHere Select the session and return to the transcript.
 * @param serverOnly Use the signed-in server for transcript downloads.
 * @returns Supported window targets and export formats.
 */
export function useSessionTargets(id: Ref<string>, openHere: () => unknown, serverOnly = false) {
  const web = serverOnly ? useWebChatStore() : undefined
  const library = useLibraryStore()
  const toast = useToast()
  const desktop = isDesktop()
  const methods = {
    openInTab() {
      const url = new URL(window.location.href)
      url.search = ''
      url.hash = ''
      url.searchParams.set('session', id.value)
      return openExternal(url.href)
    },
    async exportAs(format: ExportFormat) {
      const file = web ? await web.exportSession(id.value, format) : await library.exportSession({ sessionId: id.value, format })
      await saveFile(file.name, async () => file.content as Uint8Array<ArrayBuffer>, toast)
    }
  }

  const openTargets = computed<RowMenuItem[]>(() => [
    { label: tt('This window'), run: openHere },
    ...(desktop ? [] : [{ label: tt('New tab'), run: methods.openInTab }])
  ])
  const exportTargets = computed<RowMenuItem[]>(() => [
    { label: tt('Export as Markdown'), run: () => methods.exportAs(ExportFormat.MARKDOWN) },
    { label: tt('Export as JSONL'), run: () => methods.exportAs(ExportFormat.JSONL) }
  ])
  return { openTargets, exportTargets }
}

/** One sidebar command used by both menu rendering and key dispatch. */
export interface SidebarCommand extends RowMenuItem {
  key: string
  icon: IconName
  shortcut?: string
  title?: string
  confirmation?: string
  divider?: boolean
}

/**
 * @param props Live sidebar session, position in the tree and descendants.
 * @param rename Start inline title editing in the owning sidebar.
 * @returns Available commands and launch targets for this session.
 */
export function useSessionCommands(props: { session: { meta: SessionMeta }, serverOnly?: boolean, sub: boolean, children: number }, rename: () => void) {
  const web = props.serverOnly ? useWebChatStore() : undefined
  const store = useSessionStore()
  const route = useRoute()
  const { openSession } = useSessionNavigation()
  const id = computed<string>(() => props.session.meta.id)
  const targets = useSessionTargets(id, () => openSession(id.value), props.serverOnly)

  const commands = computed<SidebarCommand[]>(() => {
    const { id, remote, pinned, unread } = props.session.meta
    const rows: SidebarCommand[] = [
      { key: 'pin', icon: 'pin', shortcut: 'P', label: pinned ? tt('Unpin') : tt('Pin'), run: () => web ? web.setFlag(id, 'pinned', !pinned) : store.setPinned(id, !pinned) },
      { key: 'unread', icon: 'dot', shortcut: 'U', label: unread ? tt('Mark as read') : tt('Mark as unread'), run: () => web ? web.setFlag(id, 'unread', !unread) : store.setUnread(id, !unread) },
      { key: 'rename', icon: 'edit', shortcut: 'R', label: tt('Rename'), run: rename }
    ]
    if (!store.sessions[id]?.meta.unsupported.includes('fork')) {
      rows.push({
        key: 'fork', icon: 'branch', shortcut: 'F', label: remote ? tt('Continue here…') : tt('Fork'),
        async run() {
          if (web) {
            await web.fork(undefined, undefined, id)
            return
          }
          if (remote) return navigateTo({ path: '/', query: { new: '1', fork: id } })
          await store.fork(id)
          if (route.path !== '/') await navigateTo('/')
        }
      })
    }
    if (props.sub) {
      rows.push({ key: 'detach', divider: true, icon: 'arrow-up-right', label: tt('Detach to top level'), run: () => store.detach(id) })
    }
    rows.push({
      key: 'archive', divider: true, icon: 'archive', shortcut: 'A', label: web && props.session.meta.archived ? tt('Unarchive') : tt('Archive'),
      title: props.children ? tt('Sub-sessions that will also be archived: {0}', [props.children]) : undefined,
      run: () => web ? web.setFlag(id, 'archived', !props.session.meta.archived) : store.archive(id)
    }, {
      key: 'delete', icon: 'trash', shortcut: 'D', label: tt('Delete'),
      title: props.children ? tt('Sub-sessions stay, moved to the top level') : undefined,
      confirmation: props.children ? tt('Delete? Sub-sessions stay') : tt('Delete for good?'),
      run: () => web ? web.changeTitle(id, 'delete', props.session.meta.title) : deleteSessionWithRecovery(id)
    })
    return rows
  })

  return { commands, ...targets }
}

/**
 * @param folder Directory represented by this sidebar group.
 * @param visible Whether the project menu is open.
 * @param terminal Whether a local terminal pane is available.
 * @returns Installed folder targets and the active session's terminal command.
 */
export function useProjectTargets(folder: () => string, visible: () => boolean, terminal: boolean) {
  const ssh = isDesktop() ? useSshStore() : undefined
  const shell = terminal ? useTerminalRequests() : undefined
  const targets = ref<string[]>([])
  watch([visible, folder, () => ssh?.host], async ([open, path, host], _, cleanup) => {
    targets.value = []
    if (!open || !path || !isDesktop() || host) return
    let active = true
    cleanup(() => {
      active = false
    })
    try {
      const names = await listFolderTargets()
      if (active) targets.value = names
    } catch {
      // Older desktop shells only support revealing the folder.
      if (active) targets.value = []
    }
  }, { immediate: true })
  return computed<(RowMenuItem & { icon: IconName })[]>(() => {
    const path = folder()
    if (!path) return []
    const items: (RowMenuItem & { icon: IconName })[] = targets.value.map(name => ({
      label: tt('Open in {0}', [name]), icon: 'external', run: () => openFolder(name, path)
    }))
    if (shell) items.push({ label: tt('Open in terminal'), icon: 'term', run: () => shell.openTerminal(path) })
    return items
  })
}
