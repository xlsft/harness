import type { SlashTarget } from '~/lib/session/slashCommands'
import { defineStore } from 'pinia'
import { useEnvironmentStore } from '~/stores/environment.store'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'
import { computed, shallowRef, watch } from 'vue'
import type { DiscoverExtensionsResponse, DiscoverItem, DiscoverQuery, ExtensionPluginVM, ExtensionPluginsVM, ExtensionsApi, ExtensionType, ListExtensionConnectorsResponse, ListExtensionSkillsResponse } from '~/lib/extensions/types'
import { contentsFromProto } from '~/lib/plugins/connect'
import type { PluginsApi } from '~/lib/plugins/types'
import type { McpApi } from '~/lib/mcp/types'

/** Owns the extension catalog, marketplace actions and connector permissions for the current client. */
export const useExtensionsStore = defineStore('extensions', () => {
  const { session, client, connected } = useSessionClient()
  const environment = useEnvironmentStore()
  const state: { version: number, query?: DiscoverQuery } = { version: 0 }
  const skills = shallowRef<ListExtensionSkillsResponse>()
  const plugins = shallowRef<ExtensionPluginsVM>()
  const connectors = shallowRef<ListExtensionConnectorsResponse>()
  const discover = shallowRef<DiscoverExtensionsResponse>()
  const cwd = computed<string>(() => session.current?.meta.noFolder ? '' : session.current?.meta.cwd ?? '')

  const methods = {
    ...bindOperations(() => client().plugins(), [
      'getPane', 'callUi', 'setUiGrant', 'addMarketplace', 'removeMarketplace', 'updateMarketplace'
    ]),
    ...bindOperations(() => client().extensions(), [
      'createSkill', 'removeSkill', 'installExternal', 'setExternalApproval', 'removeExternal'
    ]),
    ...bindOperations(() => client().mcp(), ['setTrust', 'setToolRule', 'startOAuth', 'revokeAuth']),
    listUi: (id: string) => client().plugins().listUi(id),
    listSlashCommands: (target: SlashTarget) => client().listSlashCommands(target),
    clear() {
      state.version++
      state.query = undefined
      skills.value = undefined
      plugins.value = undefined
      connectors.value = undefined
      discover.value = undefined
    },
    async load(type: ExtensionType, folder: string, query?: DiscoverQuery) {
      const version = ++state.version
      state.query = undefined
      const api = client().extensions()
      if (query) {
        const result = await api.discover({ ...query, cwd: folder })
        if (version !== state.version) return
        state.query = { ...query, refresh: undefined, cwd: folder }
        discover.value = result
        return
      }
      if (type === 'skills') {
        const result = await api.skills(folder)
        if (version === state.version) skills.value = result
        return
      }
      if (type === 'plugins') {
        const result = await api.plugins(folder)
        if (version === state.version) plugins.value = result
        return
      }
      const result = await api.connectors(folder)
      if (version === state.version) connectors.value = result
    },
    async loadMore(cursor: string, key: string) {
      if (!state.query) return
      const query = { ...state.query, section: key, cursor }
      const version = state.version
      const section = discover.value?.sections.find(item => item.key === query.section)
      if (!section || !query.cursor || section.nextCursor !== query.cursor) return
      const result = await client().extensions().discover(query)
      if (version !== state.version || !discover.value?.sections.includes(section)) return
      const next = result.sections.find(item => item.key === query.section)
      const items = [...section.items, ...(next?.items ?? [])]
      discover.value = {
        ...discover.value,
        sections: discover.value.sections.map(item => item === section
          ? { ...item, items, nextCursor: next?.nextCursor ?? '', total: items.length }
          : item)
      }
    },
    async listFolders() {
      return (await environment.listRecentFolders()).map(folder => folder.path)
    },
    async installListing(item: DiscoverItem, folder: string): Promise<ExtensionPluginVM> {
      const plugin = await methods.installPlugin(item.pluginId, folder)
      const { category, tags, publisher, homepage, license } = item
      return { plugin, category, tags, publisher, homepage, license, folder: '' }
    },
    resolveListingContents(item: DiscoverItem) {
      if (item.contents) return contentsFromProto(item.contents)
    },
    async findPlugin(id: string, folder: string) {
      function find(catalog: ExtensionPluginsVM) {
        for (const group of catalog.groups) {
          const row = group.plugins.find(item => item.plugin.id === id)
          if (row) return row
        }
      }
      const cached = plugins.value?.cwd === folder ? find(plugins.value) : undefined
      return cached ?? find(await client().extensions().plugins(folder))
    },
    setSkillEnabled: (name: string, enabled: boolean) => client().setSkillEnabled(name, enabled),
    getSkill: (...args: Parameters<ExtensionsApi['skillDetail']>) => client().extensions().skillDetail(...args),
    getExternal: (...args: Parameters<ExtensionsApi['externalSkill']>) => client().extensions().externalSkill(...args),
    installPlugin: (...args: Parameters<PluginsApi['install']>) => client().plugins().install(...args),
    listPlugins: (...args: Parameters<PluginsApi['list']>) => client().plugins().list(...args),
    updatePlugin: (...args: Parameters<PluginsApi['update']>) => client().plugins().update(...args),
    removePlugin: (...args: Parameters<PluginsApi['remove']>) => client().plugins().remove(...args),
    setPluginApproval: (...args: Parameters<PluginsApi['setApproval']>) => client().plugins().setApproval(...args),
    setPluginEnabled: (...args: Parameters<PluginsApi['setEnabled']>) => client().plugins().setEnabled(...args),
    setPluginPinned: (...args: Parameters<PluginsApi['setPinned']>) => client().plugins().setPinned(...args),
    inspectServer: (...args: Parameters<McpApi['inspect']>) => client().mcp().inspect(...args),
    updateServer: (...args: Parameters<McpApi['update']>) => client().mcp().update(...args),
    createServer: (...args: Parameters<McpApi['create']>) => client().mcp().create(...args),
    removeServer: (...args: Parameters<McpApi['remove']>) => client().mcp().remove(...args),
    setServerApproval: (...args: Parameters<McpApi['setApproval']>) => client().mcp().setApproval(...args),
    getOAuthFlow: (...args: Parameters<McpApi['oauthFlow']>) => client().mcp().oauthFlow(...args)
  }

  watch(() => session.transport, methods.clear, { flush: 'sync' })

  return {
    connected,
    cwd,
    skills: skills as Readonly<typeof skills>,
    plugins: plugins as Readonly<typeof plugins>,
    connectors: connectors as Readonly<typeof connectors>,
    discover: discover as Readonly<typeof discover>,
    ...methods
  }
})
