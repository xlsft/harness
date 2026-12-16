import type { ConnectRouter } from '@connectrpc/connect'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import type { MessageInitShape } from '@bufbuild/protobuf'
import type { DismissProjectImportRequestSchema } from '~/gen/harness/agent/v1/project_import_pb'
import type { ProjectImportApi, ProjectImportStatus, ProjectImportItem, ProjectImportScan, ProjectImportReport } from '~/lib/import/project'

// A believable folder with Claude Code files; the others have none. It remembers an import and a dismissal.
export class MockProjectImportApi implements ProjectImportApi {
  private imported = new Set<string>()
  private dismissed = new Set<string>()

  constructor(private hasFiles: (path: string) => boolean = p => p.endsWith('/dashboard')) {}

  private items(path: string, status: ProjectImportStatus): ProjectImportItem[] {
    if (!this.hasFiles(path)) return []
    const item = (kind: string, source: string, target: string, note = '', needsTrust = false) => ({ kind, source, target, status, note, needsTrust })
    return [
      item('instructions', 'CLAUDE.md', 'AGENTS.md'),
      item('rule', '.claude/rules/api.md', '.harness/rules/api.md'),
      item('settings', '.claude/settings.json', '.harness/settings.json', '2 allow rules and hooks on PostToolUse, which apply only once this folder is trusted', true),
      item('skill', '.claude/skills/release', '.harness/skills/release'),
      item('command', '.claude/commands/test.md', '.harness/commands/test.md')
    ]
  }

  async scan(path: string): Promise<ProjectImportScan> {
    const done = this.imported.has(path)
    const items = this.items(path, done ? 'exists' : 'new')
    const dismissed = this.dismissed.has(path)
    return { root: path, items, offer: items.length > 0 && !done && !dismissed, dismissed, trusted: false }
  }

  async run(path: string): Promise<ProjectImportReport> {
    const done = this.imported.has(path)
    const items = this.items(path, done ? 'exists' : 'imported')
    this.imported.add(path)
    return { root: path, items, imported: done ? 0 : items.length, exists: done ? items.length : 0, skipped: 0, errors: 0 }
  }

  async dismissProjectImport({ path, dismissed }: MessageInitShape<typeof DismissProjectImportRequestSchema>) {
    if (!path) throw new Error('Missing project path')
    if (dismissed) this.dismissed.add(path)
    else this.dismissed.delete(path)
    return {}
  }
}

/**
 * @param router Connection receiving project dismissal requests.
 * @param resolve Active project import state on this device.
 */
export function registerProject(router: ConnectRouter, resolve: () => MockProjectImportApi) {
  router.rpc(AgentService.method.dismissProjectImport, request => resolve().dismissProjectImport(request))
}
