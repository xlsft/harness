// PluginsApi over the client's PluginService, on the same connect transport (and agent token) as AgentService.

import type { Transport } from '@connectrpc/connect'
import { getServiceClient } from '~~/modules/rpc/runtime/client'
import { PluginService, PluginStatus, type Plugin, type PluginContents, type PluginPane, type PluginStatusItem } from '~/gen/harness/agent/v1/plugins_pb'
import type { PluginContentsVM, PluginPaneVM, PluginsApi, PluginsState, PluginStatusItemVM, PluginStatusVM, PluginVM } from './types'

const STATUS: Partial<Record<PluginStatus, PluginStatusVM>> = {
  [PluginStatus.ACTIVE]: 'active',
  [PluginStatus.NEEDS_APPROVAL]: 'needs_approval',
  [PluginStatus.DISABLED]: 'disabled',
  [PluginStatus.UNTRUSTED_FOLDER]: 'untrusted_folder',
  [PluginStatus.BLOCKED_BY_POLICY]: 'blocked_by_policy',
  [PluginStatus.CHANGED_ON_DISK]: 'changed_on_disk',
  [PluginStatus.BROKEN]: 'broken',
  [PluginStatus.NOT_INSTALLED]: 'not_installed'
}

export const paneFromProto = (p: PluginPane): PluginPaneVM => ({ pluginId: p.pluginId, id: p.id, title: p.title, icon: p.icon, page: p.page })
export const statusItemFromProto = (i: PluginStatusItem): PluginStatusItemVM => ({ pluginId: i.pluginId, id: i.id, text: i.text, icon: i.icon, tooltip: i.tooltip, pane: i.pane, prompt: i.prompt })

export function contentsFromProto(c: PluginContents | undefined): PluginContentsVM {
  return {
    skills: c?.skills ?? [], commands: c?.commands ?? [], agents: c?.agents ?? [], outputStyles: c?.outputStyles ?? [],
    hooks: (c?.hooks ?? []).map(h => ({ event: h.event, matcher: h.matcher, type: h.type, command: h.command, fromSkill: h.fromSkill })),
    mcpServers: (c?.mcpServers ?? []).map(m => ({ name: m.name, transport: m.transport, command: m.command })),
    allowedTools: c?.allowedTools ?? [], skipped: c?.skipped ?? [],
    panes: (c?.panes ?? []).map(paneFromProto), statusItems: (c?.statusItems ?? []).map(statusItemFromProto),
    uiCapabilities: c?.uiCapabilities ?? [], uiNetwork: c?.uiNetwork ?? []
  }
}

export function pluginFromProto(p: Plugin): PluginVM {
  return {
    id: p.id, name: p.name, marketplace: p.marketplace, displayName: p.displayName, description: p.description, version: p.version, commit: p.commit,
    contentHash: p.contentHash, status: STATUS[p.status] ?? 'broken', reason: p.reason, enabled: p.enabled, approved: p.approved, pinned: p.pinned, managed: p.managed,
    suggestedBy: p.suggestedBy, source: p.source, installedAt: p.installedAt, problems: p.problems,
    contents: contentsFromProto(p.contents),
    uiGrants: p.uiGrants.map(g => ({ capability: g.capability, granted: g.granted, grantedAt: g.grantedAt })),
    uiBlocked: p.uiBlocked
  }
}

export class ConnectPluginsApi implements PluginsApi {
  private client

  constructor(transport: Transport) {
    this.client = getServiceClient(PluginService, transport)
  }

  async list(cwd: string): Promise<PluginsState> {
    const res = await this.client.listPlugins({ cwd })
    return {
      plugins: res.plugins.map(pluginFromProto),
      marketplaces: res.marketplaces.map(m => ({ name: m.name, description: m.description, source: m.source, commit: m.commit, updatedAt: m.updatedAt, managed: m.managed, refusal: m.refusal, problem: m.problem,
        plugins: m.plugins.map(l => ({ id: l.id, name: l.name, description: l.description, version: l.version, installed: l.installed })) })),
      sourcesRestricted: res.sourcesRestricted,
      folderTrusted: res.folderTrusted,
      suggestedMarketplaces: res.suggestedMarketplaces
    }
  }

  async install(spec: string, cwd: string) {
    const res = await this.client.installPlugin({ spec, cwd })
    if (!res.plugin) throw new Error('the client returned no plugin')
    return pluginFromProto(res.plugin)
  }

  async update(id: string, cwd: string) {
    const res = await this.client.updatePlugin({ id, cwd })
    return { plugin: res.plugin ? pluginFromProto(res.plugin) : undefined, changed: res.changed, note: res.note }
  }

  async remove(id: string, keepData: boolean) {
    await this.client.removePlugin({ id, keepData })
  }

  async setEnabled(id: string, enabled: boolean) {
    await this.client.setPluginEnabled({ id, enabled })
  }

  async setApproval(id: string, approved: boolean, contentHash: string) {
    await this.client.setPluginApproval({ id, approved, contentHash })
  }

  async setPinned(id: string, pinned: boolean) {
    await this.client.setPluginPinned({ id, pinned })
  }

  async addMarketplace(source: string) {
    return (await this.client.addPluginMarketplace({ source })).name
  }

  async updateMarketplace(name: string) {
    await this.client.updatePluginMarketplace({ name })
  }

  async removeMarketplace(name: string) {
    await this.client.removePluginMarketplace({ name })
  }

  async listUi(sessionId: string) {
    const res = await this.client.listPluginUi({ sessionId })
    return { panes: res.panes.map(paneFromProto), statusItems: res.statusItems.map(statusItemFromProto), pluginNames: res.pluginNames, blocked: res.blocked, contentHashes: res.contentHashes }
  }

  async getPane(pluginId: string, paneId: string, sessionId: string) {
    const res = await this.client.getPluginPane({ pluginId, paneId, sessionId })
    if (!res.pane) throw new Error('the client returned no pane')
    return { pane: paneFromProto(res.pane), html: res.html, csp: res.csp, networkPending: res.networkPending, pluginName: res.pluginName, contentHash: res.contentHash }
  }

  async callUi(pluginId: string, sessionId: string, method: string, paramsJson: string) {
    const res = await this.client.callPluginUi({ pluginId, sessionId, version: 1, method, paramsJson })
    return { resultJson: res.resultJson, needsApproval: res.needsApproval, openFile: res.openFile, theme: res.theme }
  }

  async setUiGrant(pluginId: string, capability: string, granted: boolean, contentHash: string) {
    await this.client.setPluginUiGrant({ pluginId, capability, granted, contentHash })
  }
}
