// Importing a folder's Claude Code files into its .harness and AGENTS.md (AgentService ScanProjectImport, RunProjectImport and
// DismissProjectImport, proto/harness/agent/v1/project_import.proto). The client decides what there is and whether to offer it,
// and remembers a dismissal on this device: this only renders the answer.

import type { Transport } from '@connectrpc/connect'
import { getServiceClient } from '~~/modules/rpc/runtime/client'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { IMPORT_STATUS } from './stream'
import type { ProjectImportItem as ItemPb } from '~/gen/harness/agent/v1/project_import_pb'

export type ProjectImportStatus = 'new' | 'exists' | 'skipped' | 'imported' | 'error'

export interface ProjectImportItem {
  kind: string
  source: string
  target: string
  status: ProjectImportStatus
  note: string
  // It holds hooks or allow rules, which apply only once the folder is trusted.
  needsTrust: boolean
}

export interface ProjectImportScan {
  root: string
  items: ProjectImportItem[]
  offer: boolean
  dismissed: boolean
  trusted: boolean
}

export interface ProjectImportReport {
  root: string
  items: ProjectImportItem[]
  imported: number
  exists: number
  skipped: number
  errors: number
}

export interface ProjectImportApi {
  scan(path: string): Promise<ProjectImportScan>
  run(path: string, force?: boolean): Promise<ProjectImportReport>
  dismiss(path: string, dismissed?: boolean): Promise<void>
}

// What an import would bring, for the offer's list.
export function comingOver(items: ProjectImportItem[]): ProjectImportItem[] {
  return items.filter(i => i.status === 'new')
}

// "1 instructions file, 3 skills": what comes over, by kind, in the order found.
export function offerSummary(items: ProjectImportItem[]): string {
  const counts = new Map<string, number>()
  for (const i of comingOver(items)) counts.set(i.kind, (counts.get(i.kind) ?? 0) + 1)
  return [...counts].map(([kind, n]) => `${n} ${kindLabel(kind, n)}`).join(', ')
}

const KIND_LABELS: Record<string, [string, string]> = {
  'instructions': ['instructions file', 'instructions files'],
  'rule': ['rule', 'rules'],
  'settings': ['settings file', 'settings files'],
  'hook-script': ['hook script', 'hook scripts'],
  'skill': ['skill', 'skills'],
  'command': ['command', 'commands'],
  'agent': ['agent', 'agents'],
  'output-style': ['output style', 'output styles'],
  'workflow': ['workflow', 'workflows']
}

export function kindLabel(kind: string, n = 1): string {
  const l = KIND_LABELS[kind]
  return l ? l[n === 1 ? 0 : 1] : kind
}

/** @param item Folder import record. @returns Unsupported project statuses as skipped. */
export function projectItemView(item: ItemPb): ProjectImportItem {
  const { kind, source, target, note, needsTrust } = item
  const status = IMPORT_STATUS[item.status] ?? 'skipped'
  return { kind, source, target, note, needsTrust, status: status === 'manual' || status === 'queued' ? 'skipped' : status }
}

export class ConnectProjectImportApi implements ProjectImportApi {
  private client

  constructor(transport: Transport) {
    this.client = getServiceClient(AgentService, transport)
  }

  async scan(path: string): Promise<ProjectImportScan> {
    const r = await this.client.scanProjectImport({ path })
    return { root: r.root, items: r.items.map(projectItemView), offer: r.offer, dismissed: r.dismissed, trusted: r.trusted }
  }

  async run(path: string, force = false): Promise<ProjectImportReport> {
    const r = await this.client.runProjectImport({ path, force })
    return { root: r.root, items: r.items.map(projectItemView), imported: r.imported, exists: r.exists, skipped: r.skipped, errors: r.errors }
  }

  async dismiss(path: string, dismissed = true): Promise<void> {
    await this.client.dismissProjectImport({ path, dismissed })
  }
}
