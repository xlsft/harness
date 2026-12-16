import type { MessageFields } from '~~/modules/rpc/runtime/fields'
// The Extensions screen: what this device has (Yours) and what it could add (Discover). The client joins skills, plugins and MCP servers
// (ExtensionsService); this layer only carries the answers. Changes to plugins and servers still go through PluginsApi and McpApi.

import type {
  CreateSkillRequest,
  DiscoverExtensionsRequest,
  ExtensionPlugin,
  ExtensionPluginGroup,
  ListExtensionPluginsResponse,
  ConnectorOption,
  DiscoverCategory,
  DiscoverExtensionsResponse,
  DiscoverItem,
  DiscoverSection,
  ExtensionConnector,
  ExtensionMarketplace,
  ExtensionSkill,
  ExtensionSkillGroup,
  GetExternalSkillResponse,
  GetSkillDetailResponse,
  InstalledExternalSkill,
  ListExtensionConnectorsResponse,
  ListExtensionSkillsResponse
} from '~/gen/harness/agent/v1/extensions_pb'
import { ConnectorStatus, ExtensionKind } from '~/gen/harness/agent/v1/extensions_pb'
import type { PluginVM } from '~/lib/plugins/types'

export { ConnectorStatus, ExtensionKind }
export type {
  ConnectorOption,
  DiscoverCategory,
  DiscoverExtensionsResponse,
  DiscoverItem,
  DiscoverSection,
  ExtensionConnector,
  ExtensionMarketplace,
  ExtensionSkill,
  ExtensionSkillGroup,
  GetExternalSkillResponse,
  GetSkillDetailResponse,
  InstalledExternalSkill,
  ListExtensionConnectorsResponse,
  ListExtensionSkillsResponse
}

/** Form selected by the catalog’s Add menu. */
export type AddMode = 'skill' | 'install' | 'connector' | 'marketplace' | 'folder'

/** One catalog filter with its available choices. */
export interface FilterMenu {
  key: string
  title: string
  options: { value: string, label: string }[]
}

/** The catalog item selected in the extension sheet. */
export type DetailTarget
  = | { kind: 'skill', row: ExtensionSkill }
    | { kind: 'plugin', row: ExtensionPluginVM }
    | { kind: 'connector', row: ExtensionConnector }
    | { kind: 'discover', item: DiscoverItem }
    | { kind: 'marketplace', market: ExtensionMarketplace }

export type ExtensionType = 'skills' | 'connectors' | 'plugins'
export type ExtensionView = 'yours' | 'discover'

/** Catalog row after checking for a plugin and normalizing its status. */
export type ExtensionPluginVM = Omit<MessageFields<ExtensionPlugin>, 'plugin'> & { plugin: PluginVM }

/** Group of validated catalog rows. */
export type ExtensionPluginGroupVM = Omit<MessageFields<ExtensionPluginGroup>, 'plugins'> & { plugins: ExtensionPluginVM[] }

/** Preserve the generated marketplace entries alongside the normalized rows. */
export type ExtensionPluginsVM = Omit<MessageFields<ListExtensionPluginsResponse>, 'groups' | 'marketplaces'> & {
  groups: ExtensionPluginGroupVM[]
  marketplaces: ExtensionMarketplace[]
}

/** Discovery always starts with a kind. The server supplies defaults for omitted filters. */
export type DiscoverQuery = Pick<DiscoverExtensionsRequest, 'kind'> & Partial<MessageFields<DiscoverExtensionsRequest>>

/** A complete skill draft submitted by the editor. */
export type SkillDraft = MessageFields<CreateSkillRequest>
