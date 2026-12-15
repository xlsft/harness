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
    select: (row: ExtensionPluginVM) => void
    notify: (message: string) => void
    close: () => void
  }
) {
  const store = useExtensionsStore()
  const pane = sheet ? usePluginPane() : undefined

  function change(row: ExtensionPluginVM, action: () => Promise<unknown>, done?: string) {
    if (!sheet) return run(action, done)
    return run(async () => {
      await action()
      pane?.refresh()
      const { plugins } = await store.listPlugins(cwd())
      const plugin = plugins.find(item => item.id === row.plugin.id)
      if (plugin) sheet.select({ ...row, plugin })
    }, done)
  }

  return {
    install(row: ExtensionPluginVM) {
      const { id } = row.plugin
      const done = sheet ? undefined : tt('Installed {0}. Nothing of it runs until you approve it.', [id])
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
    remove(row: ExtensionPluginVM) {
      const { id } = row.plugin
      if (!window.confirm(tt('Remove {0} and its data folder?', [id]))) return
      return run(async () => {
        await store.removePlugin(id, false)
        sheet?.close()
      })
    }
  }
}
