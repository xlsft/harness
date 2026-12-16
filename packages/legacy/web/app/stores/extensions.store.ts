import { PluginService } from '~/gen/harness/agent/v1/plugins_pb'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { McpService } from '~/gen/harness/mcp/v1/mcp_pb'
import { ExtensionsService } from '~/gen/harness/agent/v1/extensions_pb'
import { defineStore } from 'pinia'
import { useEnvironmentStore } from '~/stores/environment.store'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'
import { computed, shallowRef, watch } from 'vue'
import { ExtensionKind, type DiscoverItem, type DiscoverQuery, type ExtensionPluginVM, type ExtensionPluginsVM, type ExtensionType, type ListExtensionConnectorsResponse, type ListExtensionSkillsResponse, type DiscoverExtensionsResponse } from '~/lib/extensions/types'
import { errorText } from '~/lib/error'
import { createDiscovery } from '~/lib/extensions/discovery'
import { contentsFromProto, pluginFromProto } from '~/lib/plugins/connect'
import type { McpSecretChanges, McpServerEntry, McpServerInput, McpServerSource, Server } from '~/lib/mcp/types'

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
  const listings = shallowRef<Partial<Record<ExtensionType, DiscoverExtensionsResponse>>>({})
  const problems = shallowRef<string[]>([])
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

  async function saveServer(base: Server, next: McpServerInput, secrets: McpSecretChanges) {
    const result = await agent().updateMcpServer({ server: next, secrets, baseVersion: base.version })
    if (result.conflict) {
      throw new Error('Someone else changed this server in the meantime. Close the form and open it again to see the change.')
    }
    return result.entry
  }

  const { install: installPlugin, list: listPlugins, update: updatePlugin, ...panes } = bindOperations(
    () => client().plugins(),
    ['install', 'list', 'update', 'getPane', 'callUi', 'listUi']
  )

  const methods = {
    ...bindOperations(agent, ['inspectMcpServer', 'deleteMcpServer', 'setWorkspaceTrust', 'setMcpToolRule']),
    ...bindOperations(mcp, ['startOAuth', 'getOAuthFlow', 'revokeAuth']),
    ...bindOperations(catalog, [
      'createSkill', 'getSkillDetail', 'removeSkill', 'getExternalSkill', 'installExternalSkill',
      'setExternalSkillApproval', 'removeExternalSkill'
    ]),
    saveServer,
    setServerEnabled(server: Server, enabled: boolean) {
      return saveServer(server, { ...server, enabled }, { set: {}, remove: [] })
    },
    ...panes,
    installPlugin,
    listPlugins,
    updatePlugin,
    ...bindOperations(() => client().rpc(PluginService), [
      'removePlugin', 'setPluginApproval', 'setPluginEnabled', 'setPluginPinned', 'setPluginUiGrant',
      'addPluginMarketplace', 'removePluginMarketplace', 'updatePluginMarketplace'
    ]),
    ...bindOperations(client, ['listSlashCommands', 'setSkillEnabled']),
    clear() {
      revision++
      discovery.invalidate({ clear: true })
      listings.value = {}
      problems.value = []
      skills.value = undefined
      plugins.value = undefined
      connectors.value = undefined
    },
    invalidateListings() {
      revision++
      listings.value = {}
      discovery.invalidate({ clear: true })
    },
    async loadCatalog(folder: string, query: string, added: boolean, refresh = false, searchOnly = false, options?: DiscoverQuery) {
      const version = ++revision
      discovery.invalidate({ clear: true })
      listings.value = {}
      problems.value = []
      const pending: Promise<void>[] = []
      function read<T>(request: Promise<T>, publish: (result: T) => void) {
        pending.push(request.then((result) => {
          if (version === revision) publish(result)
        }).catch((cause) => {
          if (version === revision) problems.value = [...new Set([...problems.value, errorText(cause)])]
        }))
      }
      if (!searchOnly || !skills.value || !connectors.value || !plugins.value) {
        read(catalog().listExtensionSkills({ cwd: folder }), (result) => {
          skills.value = result
        })
        read(catalog().listExtensionConnectors({ cwd: folder }), (result) => {
          connectors.value = result
        })
        read(readPlugins(folder), (result) => {
          plugins.value = result
        })
      }
      if (!added) {
        function discover(type: ExtensionType, kind: ExtensionKind) {
          if (options && options.kind !== kind) return
          const request = { ...options, kind, cwd: folder, query, refresh, hideInstalled: true }
          read(catalog().discoverExtensions(request), (result) => {
            if (type === 'connectors') discovery.publish(request, result)
            listings.value = { ...listings.value, [type]: result }
          })
        }
        discover('connectors', ExtensionKind.CONNECTOR)
        discover('skills', ExtensionKind.SKILL)
        discover('plugins', ExtensionKind.PLUGIN)
      }
      await Promise.all(pending)
    },
    async load(type: ExtensionType, folder: string, query?: DiscoverQuery) {
      const version = ++revision
      discovery.invalidate()
      listings.value = {}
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
    async createServer(source: McpServerSource, server: McpServerInput, secrets: McpSecretChanges) {
      const { entry } = await agent().createMcpServer({ source, server, secrets })
      return requireServer(entry)
    },
    async setServerApproval(serverId: string, folder: string, approved: boolean) {
      const { entry } = await agent().setMcpServerApproval({ serverId, folder, approved })
      return requireServer(entry)
    }
  }

  watch(() => session.transport, methods.clear, { flush: 'sync' })

  return {
    connected,
    cwd,
    skills: skills as Readonly<typeof skills>,
    plugins: plugins as Readonly<typeof plugins>,
    connectors: connectors as Readonly<typeof connectors>,
    listings: computed(() => listings.value.connectors ? { ...listings.value, connectors: discovery.results.value } : listings.value),
    problems,
    discover: discovery.results,
    ...methods
  }
})
