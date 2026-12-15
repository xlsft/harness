import { useExtensionRemoval } from '~/composables/extensions/useExtensionRemoval'
import { resolveInstallNotice } from '~/lib/extensions/view'
import type { ExtensionPluginVM } from '~/lib/extensions/types'
import { useExtensionsStore } from '~/stores/extensions.store'

/**
 * Share plugin commands between the catalog and the selected plugin.
 * @param cwd Resolve the active project when a command runs.
 * @param run Own pending state, errors and catalog invalidation in the calling view.
 * @param sheet Keep the selected plugin in sync when a detail sheet is open.
 * @returns Plugin actions bound to the current project and view.
 */
export function usePluginActions(
  cwd: () => string,
  run: (action: () => Promise<unknown>, done?: string) => Promise<unknown>,
  sheet?: {
    isCurrent: () => boolean
    select: (row: ExtensionPluginVM) => void
    notify: (message: string) => void
    close: () => void
  }
) {
  const store = useExtensionsStore()
  const removal = useExtensionRemoval(run, sheet?.close)
  const pane = sheet ? usePluginPane() : undefined

  function change(row: ExtensionPluginVM, action: () => Promise<unknown>, done?: string) {
    if (!sheet) return run(action, done)
    return run(async () => {
      await action()
      if (!sheet.isCurrent()) return
      pane?.refresh()
      const { plugins } = await store.listPlugins(cwd())
      const plugin = plugins.find(item => item.id === row.plugin.id)
      if (plugin) sheet.select({ ...row, plugin })
    }, done)
  }

  return {
    install(row: ExtensionPluginVM) {
      const { id } = row.plugin
      const done = sheet ? undefined : resolveInstallNotice(id)
      return change(row, () => store.installPlugin(id, cwd()), done)
    },
    setApproval(row: ExtensionPluginVM, approved: boolean) {
      const { id, contentHash } = row.plugin
      return change(row, () => store.setPluginApproval(id, approved, approved ? contentHash : ''), approved ? 'Approved on this device.' : '')
    },
    revokeUi(row: ExtensionPluginVM, capability: string) {
      return change(row, () => store.setUiGrant(row.plugin.id, capability, false, ''))
    },
    toggleEnabled(row: ExtensionPluginVM) {
      return change(row, () => store.setPluginEnabled(row.plugin.id, !row.plugin.enabled))
    },
    togglePinned(row: ExtensionPluginVM) {
      return change(row, () => store.setPluginPinned(row.plugin.id, !row.plugin.pinned))
    },
    update(row: ExtensionPluginVM) {
      return change(row, async () => {
        const result = await store.updatePlugin(row.plugin.id, cwd())
        if (sheet) return sheet.notify(result.note)
        return result.changed ? `${row.plugin.id} is now ${result.plugin?.version}. Read what it holds and approve it again.` : result.note
      })
    },
    remove: removal.plugin,
    removeMarketplace: removal.marketplace
  }
}
