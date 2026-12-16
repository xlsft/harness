import type { ExtensionMarketplace, ExtensionPluginVM, ExtensionSkill } from '~/lib/extensions/types'
import { useExtensionsStore } from '~/stores/extensions.store'

/**
 * @param run The catalog or detail runner that reports errors and refreshes its view.
 * @param close Close the detail sheet after the selected item has been removed.
 * @returns Confirmed removal commands for installed extensions and marketplaces.
 */
export function useExtensionRemoval(run: (action: () => Promise<void>) => Promise<unknown>, close?: () => void) {
  const store = useExtensionsStore()

  function remove(message: string, action: () => Promise<unknown>) {
    if (!window.confirm(message)) return
    return run(async () => {
      await action()
      close?.()
    })
  }

  return {
    skill({ external, command, canRemove }: ExtensionSkill, cwd: string) {
      const prompt = (name: string) => tt('Delete {0} from this device? Its files go too.', [name])
      if (external) return remove(prompt(external.name), () => store.removeExternalSkill({ name: external.name }))
      if (canRemove && command) return remove(prompt(command.name), () => store.removeSkill({ name: command.name, path: command.path, cwd }))
    },
    plugin({ plugin }: ExtensionPluginVM) {
      return remove(tt('Remove {0} and its data folder?', [plugin.id]), () => store.removePlugin({ id: plugin.id, keepData: false }))
    },
    marketplace({ name }: ExtensionMarketplace) {
      return remove(tt('Remove the marketplace {0} and the plugins installed from it?', [name]), () => store.removePluginMarketplace({ name }))
    }
  }
}
