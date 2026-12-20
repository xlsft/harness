import { McpService, Transport, type Server } from '~/gen/harness/mcp/v1/mcp_pb'
import { Scope } from '~/gen/harness/common/v1/scope_pb'
import { defineStore } from 'pinia'
import { computed, shallowRef, watch } from 'vue'
import { DocumentKind, SyncService, type Document } from '~/gen/harness/sync/v1/sync_pb'
import { useSessionClient } from '~/lib/session/client'
import { create } from '@bufbuild/protobuf'
import { DiscoverItemSchema, ExtensionKind } from '~/gen/harness/agent/v1/extensions_pb'
import type { McpSecretChanges, McpServerInput } from '~/lib/mcp/types'
import catalog from '../../../../client/extensions/catalog.json'
import marketplace from '../../../../client/extensions/builtin/.claude-plugin/marketplace.json'
import { tt } from '~~/modules/locales/runtime'
import { errorText } from '~/lib/error'

/** Loads synced skills and personal or shared MCP apps on the current server. */
export const useWebExtensionsStore = defineStore('webExtensions', () => {
  const { client, session } = useSessionClient()
  const servers = shallowRef<Server[]>([])
  const items = shallowRef<Document[]>([])
  const error = shallowRef<string>()
  const loading = shallowRef(false)
  let request: AbortController | undefined
  watch(() => session.connectionVersion, () => {
    request?.abort()
    servers.value = []
    items.value = []
    error.value = undefined
    loading.value = false
  }, { flush: 'sync' })

  async function load() {
    request?.abort()
    const { signal } = request = new AbortController()
    const api = client().rpc(SyncService)
    const snapshot = new Map<string, Document>()
    let pageToken = ''
    loading.value = true
    error.value = undefined
    try {
      const result = await client().rpc(McpService).listServers({ scopes: [Scope.USER, Scope.ORG], includeDisabled: true }, { signal })
      if (!signal.aborted) servers.value = result.servers
    } catch (cause) {
      if (!signal.aborted) error.value = errorText(cause)
    }
    if (signal.aborted) return
    try {
      do {
        const result = await api.listChanges({ kinds: [DocumentKind.SKILL], pageToken }, { signal })
        if (signal.aborted) return
        for (const { change } of result.changes) {
          if (change.case === 'document') snapshot.set(change.value.id, change.value)
          if (change.case === 'tombstone') snapshot.delete(change.value.id)
        }
        pageToken = result.nextPageToken
      } while (pageToken)
      items.value = [...snapshot.values()].sort((a, b) => a.key.localeCompare(b.key))
    } catch (cause) {
      if (!signal.aborted) error.value = errorText(cause)
    } finally {
      if (!signal.aborted) loading.value = false
    }
  }
  const listings = computed(() => [
    ...servers.value.map(server => create(DiscoverItemSchema, {
      kind: ExtensionKind.CONNECTOR, id: server.id, name: server.name, installed: true,
      description: server.remote?.url, sourceLabel: server.enabled ? tt('Added') : tt('Off')
    })),
    ...items.value.map(skill => create(DiscoverItemSchema, {
      kind: ExtensionKind.SKILL, id: skill.id, name: skill.key, description: skill.content, installed: true
    })),
    ...catalog.connectors.filter(app => app.url && !servers.value.some(server => server.remote?.url === app.url))
      .map(app => create(DiscoverItemSchema, {
        kind: ExtensionKind.CONNECTOR, id: app.id, name: app.name, publisher: app.publisher,
        description: app.description, homepage: app.homepage,
        options: [{ label: app.name, remote: true, server: { name: app.id, enabled: true, transport: Transport.STREAMABLE_HTTP, remote: { url: app.url } } }]
      })),
    ...marketplace.plugins.map(kit => create(DiscoverItemSchema, {
      kind: ExtensionKind.PLUGIN, id: kit.name, name: kit.name, description: kit.description, homepage: kit.homepage, license: kit.license
    }))
  ])

  async function saveSkill(key: string, content: string, baseVersion = 0n) {
    const source = session.connectionVersion
    const { result } = await client().rpc(SyncService).putDocument({
      ref: { kind: DocumentKind.SKILL, key, scope: Scope.USER }, content, baseVersion
    })
    if (source !== session.connectionVersion) return
    if (result.case !== 'document') throw new Error(tt('This skill already exists or has changed. Refresh and try again.'))
    await load()
  }

  async function connect(server: McpServerInput, secrets: McpSecretChanges, base?: Server) {
    const source = session.connectionVersion
    const api = client().rpc(McpService)
    if (base) {
      const { result } = await api.updateServer({ server, secrets, baseVersion: base.version })
      if (result.case !== 'server') throw new Error(tt('The connector has changed. Refresh and try again.'))
    } else {
      await api.createServer({ server: { ...server, scope: Scope.USER }, secrets })
    }
    if (source !== session.connectionVersion) return
    await load()
  }

  return { listings, items, servers, error, loading, load, connect, saveSkill }
})
