import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { McpService } from '~/gen/harness/mcp/v1/mcp_pb'
import { ExtensionsService } from '~/gen/harness/agent/v1/extensions_pb'
import type { SlashTarget } from '~/lib/session/slashCommands'
import { defineStore } from 'pinia'
import { useEnvironmentStore } from '~/stores/environment.store'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'
import { computed, shallowRef, watch } from 'vue'
import { createDiscovery } from '~/lib/extensions/discovery'
import type { DiscoverItem, DiscoverQuery, ExtensionPluginVM, ExtensionPluginsVM, SkillDraft, ExtensionType, ListExtensionConnectorsResponse, ListExtensionSkillsResponse } from '~/lib/extensions/types'
import { contentsFromProto, pluginFromProto } from '~/lib/plugins/connect'
import type { PluginsApi } from '~/lib/plugins/types'
import type { McpOAuthFlow, McpOAuthStart, McpRule, McpSecretChanges, McpServerEntry, McpServerInput, McpServerSource, Server } from '~/lib/mcp/types'

/** Owns the extension catalog, marketplace actions and connector permissions for the current client. */
export const useExtensionsStore = defineStore('extensions', () => {
  const { session, client, connected } = useSessionClient()
  const environment = useEnvironmentStore()
  let revision = 0
  const skills = shallowRef<ListExtensionSkillsResponse>()
  const plugins = shallowRef<ExtensionPluginsVM>()
  const connectors = shallowRef<ListExtensionConnectorsResponse>()
  const agent = () => client().rpc(AgentService)
  const mcp = () => client().rpc(McpService)
  const catalog = () => client().rpc(ExtensionsService)
  const discovery = createDiscovery(query => catalog().discoverExtensions(query))
  const cwd = computed<string>(() => session.current?.meta.noFolder ? '' : session.current?.meta.cwd ?? '')

  async function readPlugins(cwd: string): Promise<ExtensionPluginsVM> {
    const res = await catalog().listExtensionPlugins({ cwd })
    return {
      groups: res.groups.map(g => ({ key: g.key, title: g.title, plugins: g.plugins.filter(p => p.plugin).map(p => ({
        plugin: pluginFromProto(p.plugin!), category: p.category, tags: p.tags, publisher: p.publisher, homepage: p.homepage, license: p.license, folder: p.folder
      })) })),
      marketplaces: res.marketplaces,
      cwd: res.cwd,
      folderTrusted: res.folderTrusted,
      sourcesRestricted: res.sourcesRestricted,
      suggestedMarketplaces: res.suggestedMarketplaces
    }
  }

  function requireServer(entry: McpServerEntry | undefined) {
    if (!entry) throw new Error('the client returned no server')
    return entry
  }

  async function updateServer(server: McpServerInput, secrets: McpSecretChanges, baseVersion: bigint) {
    const { entry, conflict } = await agent().updateMcpServer({ server, secrets, baseVersion })
    return { entry, conflict }
  }

  async function saveServer(base: Server, next: McpServerInput, secrets: McpSecretChanges) {
    const result = await updateServer(next, secrets, base.version)
    if (result.conflict) {
      throw new Error('Someone else changed this server in the meantime. Close the form and open it again to see the change.')
    }
    return result.entry
  }

  const methods = {
    saveServer,
    setServerEnabled(server: Server, enabled: boolean) {
      return saveServer(server, { ...server, enabled }, { set: {}, remove: [] })
    },
    ...bindOperations(() => client().plugins(), [
      'getPane', 'callUi', 'setUiGrant', 'addMarketplace', 'removeMarketplace', 'updateMarketplace'
    ]),
    async createSkill(draft: SkillDraft) {
      return (await catalog().createSkill(draft)).path
    },
    async removeSkill(name: string, path: string, cwd: string) {
      await catalog().removeSkill({ name, path, cwd })
    },
    async installExternal(id: string, hash: string) {
      return (await catalog().installExternalSkill({ id, hash })).skill
    },
    async setExternalApproval(name: string, approved: boolean, contentHash: string) {
      await catalog().setExternalSkillApproval({ name, approved, contentHash })
    },
    async removeExternal(name: string) {
      await catalog().removeExternalSkill({ name })
    },
    listUi: (id: string) => client().plugins().listUi(id),
    listSlashCommands: (target: SlashTarget) => client().listSlashCommands(target),
    clear() {
      revision++
      discovery.invalidate({ clear: true })
      skills.value = undefined
      plugins.value = undefined
      connectors.value = undefined
    },
    async load(type: ExtensionType, folder: string, query?: DiscoverQuery) {
      const version = ++revision
      discovery.invalidate()
      if (query) {
        const request = { ...query, cwd: folder }
        const result = await catalog().discoverExtensions(request)
        if (version === revision) discovery.publish(request, result)
        return
      }
      if (type === 'skills') {
        const result = await catalog().listExtensionSkills({ cwd: folder })
        if (version === revision) skills.value = result
        return
      }
      if (type === 'plugins') {
        const result = await readPlugins(folder)
        if (version === revision) plugins.value = result
        return
      }
      const result = await catalog().listExtensionConnectors({ cwd: folder })
      if (version === revision) connectors.value = result
    },
    loadMore: discovery.loadMore,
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
      return cached ?? find(await readPlugins(folder))
    },
    setSkillEnabled: (name: string, enabled: boolean) => client().setSkillEnabled(name, enabled),
    getSkill: (name: string, path: string, cwd: string) => catalog().getSkillDetail({ name, path, cwd }),
    getExternal: (id: string) => catalog().getExternalSkill({ id }),
    installPlugin: (...args: Parameters<PluginsApi['install']>) => client().plugins().install(...args),
    listPlugins: (...args: Parameters<PluginsApi['list']>) => client().plugins().list(...args),
    updatePlugin: (...args: Parameters<PluginsApi['update']>) => client().plugins().update(...args),
    removePlugin: (...args: Parameters<PluginsApi['remove']>) => client().plugins().remove(...args),
    setPluginApproval: (...args: Parameters<PluginsApi['setApproval']>) => client().plugins().setApproval(...args),
    setPluginEnabled: (...args: Parameters<PluginsApi['setEnabled']>) => client().plugins().setEnabled(...args),
    setPluginPinned: (...args: Parameters<PluginsApi['setPinned']>) => client().plugins().setPinned(...args),
    inspectServer(serverId: string, folder = '') {
      return agent().inspectMcpServer({ serverId, folder })
    },
    updateServer,
    async createServer(source: McpServerSource, server: McpServerInput, secrets: McpSecretChanges) {
      const { entry } = await agent().createMcpServer({ source, server, secrets })
      return requireServer(entry)
    },
    async removeServer(serverId: string) {
      await agent().deleteMcpServer({ serverId })
    },
    async setServerApproval(serverId: string, folder: string, approved: boolean) {
      const { entry } = await agent().setMcpServerApproval({ serverId, folder, approved })
      return requireServer(entry)
    },
    async setTrust(path: string, trusted: boolean) {
      await agent().setWorkspaceTrust({ path, trusted })
    },
    async setToolRule(server: string, tool: string, rule: McpRule, deviceLocal: boolean) {
      await agent().setMcpToolRule({ server, tool, rule, deviceLocal })
    },
    async startOAuth(serverId: string): Promise<McpOAuthStart> {
      const { flowId, authorizationUrl } = await mcp().startOAuth({ serverId })
      return { flowId, authorizationUrl }
    },
    async getOAuthFlow(flowId: string): Promise<McpOAuthFlow> {
      const { state, errorMessage } = await mcp().getOAuthFlow({ flowId })
      return { state, errorMessage }
    },
    async revokeAuth(serverId: string) {
      await mcp().revokeAuth({ serverId })
    }
  }

  watch(() => session.transport, methods.clear, { flush: 'sync' })

  return {
    connected,
    cwd,
    skills: skills as Readonly<typeof skills>,
    plugins: plugins as Readonly<typeof plugins>,
    connectors: connectors as Readonly<typeof connectors>,
    discover: discovery.results,
    ...methods
  }
})
