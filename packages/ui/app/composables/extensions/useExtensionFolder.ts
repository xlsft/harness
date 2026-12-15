import { ref } from 'vue'
import type { RowMenuItem } from '~/lib/menu'
import { tt } from '~~/modules/locales/runtime'
import { isDesktop, pickFolder, revealInFolder } from '~~/modules/platform/desktop'

/**
 * Select the project used to load extensions, keeping native cancellation distinct from manual entry.
 * @param initial Current project path for the catalog.
 * @param enterPath Open the manual folder form when the host has no picker.
 * @returns The editable path and the project picker action.
 */
export function useExtensionFolder(initial: string, enterPath: () => void) {
  const cwd = ref<string>(initial)
  async function openFolder() {
    if (!isDesktop()) return enterPath()
    const path = await pickFolder(cwd.value)
    if (path) cwd.value = path
  }
  return { cwd, openFolder }
}

/**
 * Resolve the installation action shared by extension rows and the detail sheet.
 * @param path Installation folder reported by the catalog.
 * @returns A command only when the host can reveal a known path.
 */
export function resolveExtensionFolderAction(path: string): RowMenuItem | undefined {
  if (!path || !isDesktop()) return
  return { label: tt('Show in folder'), run: () => revealInFolder(path) }
}
