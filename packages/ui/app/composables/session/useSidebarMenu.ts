import { computed, type Ref } from 'vue'
import { useCopyText } from '~/composables/platform/useCopyText'
import { saveFile } from '~/lib/download'
import { errorText } from '~/lib/error'
import { ExportFormat } from '~/lib/library/types'
import type { RowMenuItem } from '~/lib/menu'
import { tt } from '~~/modules/locales/runtime'
import { isDesktop, openExternal, revealInFolder } from '~~/modules/platform/desktop'

/**
 * Share local folder commands and action feedback between sidebar menus.
 * @param open Menu visibility controlled by the sidebar.
 * @param kind Row whose update can fail.
 * @param folder Current path, resolved when a command runs.
 * @returns Host-supported folder items and a runner that closes the menu first.
 */
export function useSidebarMenu(open: Ref<boolean>, kind: 'group' | 'session', folder: () => string) {
  const toast = useToast()
  const copyText = useCopyText()
  const desktop = isDesktop()
  const folderActions = computed<(RowMenuItem & { icon: 'folder' | 'copy' })[]>(() => {
    const copy = { icon: 'copy' as const, label: tt('Copy path'), run: () => copyText(folder()) }
    if (!desktop) return [copy]
    return [{ icon: 'folder', label: tt('Show in Finder'), run: () => revealInFolder(folder()) }, copy]
  })

  async function run(action: () => unknown) {
    open.value = false
    try {
      await action()
    } catch (cause) {
      const title = kind === 'group' ? tt('Could not update the group') : tt('Could not update the session')
      toast.add({ title, description: errorText(cause), color: 'error' })
    }
  }

  return { folderActions, run }
}

/**
 * Bind session-specific navigation and downloads to the selected sidebar row.
 * @param id Current session ID.
 * @param openHere Select the session and return to the transcript.
 * @returns Supported window targets and export formats.
 */
export function useSessionTargets(id: Ref<string>, openHere: () => unknown) {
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
      const file = await library.exportSession(id.value, format)
      await saveFile(file.name, async () => file.content, toast)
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
