import type { SlashTarget } from '~/lib/session/slashCommands'
import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'
import { computed, shallowRef, watch } from 'vue'
import type { DiscoverExtensionsResponse, DiscoverItem, DiscoverQuery, ExtensionPluginsVM, ExtensionsApi, ExtensionType, ListExtensionConnectorsResponse, ListExtensionSkillsResponse } from '~/lib/extensions/types'
import { contentsFromProto } from '~/lib/plugins/connect'
import type { PluginsApi } from '~/lib/plugins/types'
import type { McpApi } from '~/lib/mcp/types'

/** Owns the extension catalog, marketplace actions and connector permissions for the current client. */
export const useExtensionsStore = defineStore('extensions', () => {
  const { session, client, connected } = useSessionClient()
  const state: { version: number, query?: DiscoverQuery } = { version: 0 }
  const skills = shallowRef<ListExtensionSkillsResponse>()
  const plugins = shallowRef<ExtensionPluginsVM>()
  const connectors = shallowRef<ListExtensionConnectorsResponse>()
  const discover = shallowRef<DiscoverExtensionsResponse>()
  const cwd = computed<string>(() => session.current?.meta.noFolder ? '' : session.current?.meta.cwd ?? '')

  const methods = {
    getPane: (...args: Parameters<PluginsApi['getPane']>) => client().plugins().getPane(...args),
    callUi: (...args: Parameters<PluginsApi['callUi']>) => client().plugins().callUi(...args),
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
      return (await client().listRecentFolders()).map(folder => folder.path)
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
    createSkill: (...args: Parameters<ExtensionsApi['createSkill']>) => client().extensions().createSkill(...args),
    removeSkill: (...args: Parameters<ExtensionsApi['removeSkill']>) => client().extensions().removeSkill(...args),
    getExternal: (...args: Parameters<ExtensionsApi['externalSkill']>) => client().extensions().externalSkill(...args),
    installExternal: (...args: Parameters<ExtensionsApi['installExternal']>) => client().extensions().installExternal(...args),
    setExternalApproval: (...args: Parameters<ExtensionsApi['setExternalApproval']>) => client().extensions().setExternalApproval(...args),
    removeExternal: (...args: Parameters<ExtensionsApi['removeExternal']>) => client().extensions().removeExternal(...args),
    installPlugin: (...args: Parameters<PluginsApi['install']>) => client().plugins().install(...args),
    listPlugins: (...args: Parameters<PluginsApi['list']>) => client().plugins().list(...args),
    updatePlugin: (...args: Parameters<PluginsApi['update']>) => client().plugins().update(...args),
    removePlugin: (...args: Parameters<PluginsApi['remove']>) => client().plugins().remove(...args),
    setPluginApproval: (...args: Parameters<PluginsApi['setApproval']>) => client().plugins().setApproval(...args),
    setPluginEnabled: (...args: Parameters<PluginsApi['setEnabled']>) => client().plugins().setEnabled(...args),
    setPluginPinned: (...args: Parameters<PluginsApi['setPinned']>) => client().plugins().setPinned(...args),
    setUiGrant: (...args: Parameters<PluginsApi['setUiGrant']>) => client().plugins().setUiGrant(...args),
    addMarketplace: (...args: Parameters<PluginsApi['addMarketplace']>) => client().plugins().addMarketplace(...args),
    removeMarketplace: (...args: Parameters<PluginsApi['removeMarketplace']>) => client().plugins().removeMarketplace(...args),
    updateMarketplace: (...args: Parameters<PluginsApi['updateMarketplace']>) => client().plugins().updateMarketplace(...args),
    inspectServer: (...args: Parameters<McpApi['inspect']>) => client().mcp().inspect(...args),
    updateServer: (...args: Parameters<McpApi['update']>) => client().mcp().update(...args),
    createServer: (...args: Parameters<McpApi['create']>) => client().mcp().create(...args),
    removeServer: (...args: Parameters<McpApi['remove']>) => client().mcp().remove(...args),
    setServerApproval: (...args: Parameters<McpApi['setApproval']>) => client().mcp().setApproval(...args),
    setTrust: (...args: Parameters<McpApi['setTrust']>) => client().mcp().setTrust(...args),
    setToolRule: (...args: Parameters<McpApi['setToolRule']>) => client().mcp().setToolRule(...args),
    startOAuth: (...args: Parameters<McpApi['startOAuth']>) => client().mcp().startOAuth(...args),
    getOAuthFlow: (...args: Parameters<McpApi['oauthFlow']>) => client().mcp().oauthFlow(...args),
    revokeAuth: (...args: Parameters<McpApi['revokeAuth']>) => client().mcp().revokeAuth(...args)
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
