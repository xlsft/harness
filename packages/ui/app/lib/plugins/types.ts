// Extensions > Plugins works on the client's PluginService. The client decides what may run; this only shows it and sends intent.

import type {
  GetPluginPaneResponse, ListPluginsResponse, ListPluginUiResponse, Plugin, PluginContents, PluginMarketplace,
  CallPluginUiResponse, PluginHook, PluginListing, PluginMcpServer, PluginPane, PluginStatusItem, PluginUiGrant
} from '~/gen/harness/agent/v1/plugins_pb'
import type { MessageFields } from '~~/modules/rpc/runtime/fields'
import { tt } from '~~/modules/locales/runtime'

export type PluginStatusVM = 'active' | 'needs_approval' | 'disabled' | 'untrusted_folder' | 'blocked_by_policy' | 'changed_on_disk' | 'broken' | 'not_installed'

/** A hook contributed by an installed plugin. */
export type PluginHookVM = MessageFields<PluginHook>

/** An MCP server supplied by a plugin. */
export type PluginMcpVM = MessageFields<PluginMcpServer>

/** A document the host can open for this plugin. */
export type PluginPaneVM = MessageFields<PluginPane>

/** A status bar action that opens a pane or sends a prompt. */
export type PluginStatusItemVM = MessageFields<PluginStatusItem>

/** Approval for a capability on the current plugin content. */
export type PluginUiGrantVM = MessageFields<PluginUiGrant>

/** Installed contributions and UI capabilities for a plugin. */
export type PluginContentsVM = MessageFields<PluginContents>

/** The UI normalizes status names and provides empty contents for unavailable plugins. */
export type PluginVM = Omit<MessageFields<Plugin>, 'status' | 'installedAt' | 'contents'> & {
  status: PluginStatusVM
  installedAt?: string
  contents: PluginContentsVM
}

/** An installable entry in a marketplace. */
export type PluginListingVM = MessageFields<PluginListing>

/** Marketplace metadata and the listings it exposes. */
export type PluginMarketplaceVM = MessageFields<PluginMarketplace>

/** Catalog response with normalized plugin rows. */
export type PluginsState = Omit<MessageFields<ListPluginsResponse>, 'plugins'> & { plugins: PluginVM[] }

/** Session contributions, policy restrictions and content hashes for grants. */
export type PluginUiListVM = MessageFields<ListPluginUiResponse>

/** The host checks for a pane before accepting its document. */
export type PluginPaneDocVM = Omit<MessageFields<GetPluginPaneResponse>, 'pane'> & { pane: PluginPaneVM }

/** A requested capability must be approved before repeating the call. */
export type PluginUiCallVM = MessageFields<CallPluginUiResponse>

export interface PluginsApi {
  list(cwd: string): Promise<PluginsState>
  install(spec: string, cwd: string): Promise<PluginVM>
  update(id: string, cwd: string): Promise<{ plugin: PluginVM | undefined, changed: boolean, note: string }>
  remove(id: string, keepData: boolean): Promise<void>
  setEnabled(id: string, enabled: boolean): Promise<void>
  // contentHash is the hash of what was shown: the client refuses other content.
  setApproval(id: string, approved: boolean, contentHash: string): Promise<void>
  setPinned(id: string, pinned: boolean): Promise<void>
  addMarketplace(source: string): Promise<string>
  updateMarketplace(name: string): Promise<void>
  removeMarketplace(name: string): Promise<void>
  listUi(sessionId: string): Promise<PluginUiListVM>
  getPane(pluginId: string, paneId: string, sessionId: string): Promise<PluginPaneDocVM>
  callUi(pluginId: string, sessionId: string, method: string, paramsJson: string): Promise<PluginUiCallVM>
  // Only the app's own controls call this, never a pane. contentHash is what was shown.
  setUiGrant(pluginId: string, capability: string, granted: boolean, contentHash: string): Promise<void>
}

// What a capability lets a plugin's panes do, for the person deciding.
export function capabilityLabel(c: string, network: string[] = []): string {
  switch (c) {
    case 'session.read': return tt('Read this session\'s title, model, mode, folder, cost and recent messages')
    case 'session.prompt': return tt('Send messages to this session')
    case 'files.open': return tt('Open files of this session in the Files pane')
    case 'theme.read': return tt('Read the app\'s theme colors')
    case 'network': return network.length ? tt('Reach {0}', [network.join(', ')]) : tt('Reach the network')
  }
  return c
}

export function statusLabel(s: PluginStatusVM): string {
  return {
    active: 'Runs',
    needs_approval: 'Needs approval',
    disabled: 'Off',
    untrusted_folder: 'Folder not trusted',
    blocked_by_policy: 'Blocked by policy',
    changed_on_disk: 'Changed on disk',
    broken: 'Can\'t be read',
    not_installed: 'Not installed'
  }[s]
}

// What to read before approving: true when the plugin can do more than give the model text.
export function runsPrograms(c: PluginContentsVM): boolean {
  return c.hooks.length > 0 || c.mcpServers.length > 0 || c.allowedTools.length > 0
}
