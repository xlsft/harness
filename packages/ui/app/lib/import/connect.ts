// ClaudeImportApi on the agent transport. Cancelling aborts the call, which stops the run on the client.

import type { Transport } from '@connectrpc/connect'
import { getServiceClient } from '~~/modules/rpc/runtime/client'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import type { ClaudeImportProject as ProjectPb, ScanClaudeImportResponse } from '~/gen/harness/agent/v1/import_pb'
import type { ClaudeImportApi, ClaudeImportProject, ClaudeImportRequest, ClaudeImportScan } from './claudeCode'
import { createImportStream, IMPORT_STATUS, importItemView, resolveSections } from './stream'
import type { ImportHandle, ImportHandlers } from './types'

export { importItemView, importReportView } from './stream'

export function importProjectView(p: ProjectPb): ClaudeImportProject {
  return {
    folder: p.folder,
    path: p.path,
    sessionCount: p.sessionCount,
    importedCount: p.importedCount,
    totalBytes: Number(p.totalBytes),
    newestAt: p.newestAt,
    sessions: p.sessions.map(s => ({ id: s.id, title: s.title, sizeBytes: Number(s.sizeBytes), updatedAt: s.updatedAt, status: IMPORT_STATUS[s.status], note: s.note }))
  }
}

export function importScanView(r: ScanClaudeImportResponse): ClaudeImportScan {
  return { found: r.found, claudeDir: r.claudeDir, items: r.items.map(importItemView), projects: r.projects.map(importProjectView), connected: r.connected, serverChecked: r.serverChecked }
}

export class ConnectClaudeImportApi implements ClaudeImportApi {
  private client

  constructor(transport: Transport) {
    this.client = getServiceClient(AgentService, transport)
  }

  async scan(claudeDir?: string) {
    return importScanView(await this.client.scanClaudeImport({ claudeDir }))
  }

  run(req: ClaudeImportRequest, handlers: ImportHandlers = {}): ImportHandle {
    return createImportStream(signal => this.client.runClaudeImport({
      sections: resolveSections(req.sections),
      projectPaths: req.projectPaths,
      sessionIds: req.sessionIds ?? [],
      includeSecrets: req.includeSecrets,
      force: req.force,
      claudeDir: req.claudeDir
    }, { signal }), handlers)
  }
}
