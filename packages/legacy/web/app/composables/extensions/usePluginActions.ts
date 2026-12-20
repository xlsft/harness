import { tt } from '~~/modules/locales/runtime'
import { runsPrograms } from '~/lib/plugins/types'
import { extensionCommands, type ExtensionAction } from '~/lib/extensions/commands'
import { resolveExtensionFolderAction } from './useExtensionFolder'
import { useExtensionRemoval } from '~/composables/extensions/useExtensionRemoval'
import { resolveInstallNotice, resolveMarketplaceNotice } from '~/lib/extensions/view'
import type { ExtensionMarketplace, ExtensionPluginVM } from '~/lib/extensions/types'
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
    missing: (id: string) => void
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
      if (!sheet.isCurrent()) return
      const plugin = plugins.find(item => item.id === row.plugin.id)
      if (!plugin || plugin.status === 'not_installed') sheet.missing(row.plugin.id)
      else sheet.select({ ...row, plugin })
    }, done)
  }

  const actions = {
    install(row: ExtensionPluginVM) {
      const { id } = row.plugin
      const done = sheet ? undefined : resolveInstallNotice(id)
      return change(row, () => store.installPlugin(id, cwd()), done)
    },
    setApproval(row: ExtensionPluginVM, approved: boolean) {
      const { id, contentHash } = row.plugin
      return change(row, () => store.setPluginApproval({ id, approved, contentHash: approved ? contentHash : '' }), approved ? 'Approved on this device.' : '')
    },
    revokeUi(row: ExtensionPluginVM, capability: string) {
      return change(row, () => store.setPluginUiGrant({ pluginId: row.plugin.id, capability, granted: false, contentHash: '' }))
    },
    toggleEnabled(row: ExtensionPluginVM) {
      return change(row, () => store.setPluginEnabled({ id: row.plugin.id, enabled: !row.plugin.enabled }))
    },
    togglePinned(row: ExtensionPluginVM) {
      return change(row, () => store.setPluginPinned({ id: row.plugin.id, pinned: !row.plugin.pinned }))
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

  function forPlugin(row: ExtensionPluginVM): ExtensionAction[] {
    const { plugin } = row
    if (plugin.status === 'not_installed') {
      return [{ key: 'install', label: tt('Install'), primary: true, run: () => actions.install(row) }]
    }
    const items: ExtensionAction[] = []
    if (sheet) {
      items.push(extensionCommands.approval(plugin.approved, value => actions.setApproval(row, value), runsPrograms(plugin.contents)))
    }
    const pin = sheet ? tt('Pin') : tt('Pin this version')
    items.push(
      extensionCommands.toggle(plugin.enabled, plugin.managed, () => actions.toggleEnabled(row)),
      { key: 'update', label: tt('Update'), run: () => actions.update(row) },
      { key: 'pin', label: plugin.pinned ? tt('Unpin') : pin, run: () => actions.togglePinned(row) }
    )
    const folder = !sheet && resolveExtensionFolderAction(row.folder)
    if (folder) items.push({ key: 'folder', navigation: true, ...folder })
    if (!plugin.managed) items.push(extensionCommands.remove(() => actions.remove(row)))
    return items
  }

  function forSuggestion(name: string, source: string): ExtensionAction {
    return {
      key: 'add', label: tt('Add'),
      run: () => run(() => store.addPluginMarketplace({ source }), resolveMarketplaceNotice(name))
    }
  }

  function forMarketplace(market: ExtensionMarketplace): ExtensionAction[] {
    if (market.builtin && sheet) return []
    const done = sheet ? 'Up to date.' : `${market.name} is up to date.`
    const items: ExtensionAction[] = [{
      key: 'update', label: tt('Update'), disabled: market.builtin,
      run: () => run(() => store.updatePluginMarketplace({ name: market.name }), done)
    }]
    if (!market.managed && !market.builtin) items.push(extensionCommands.remove(() => actions.removeMarketplace(market)))
    return items
  }

  return { ...actions, forPlugin, forMarketplace, forSuggestion }
}
