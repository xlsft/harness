import { Code, ConnectError } from '@connectrpc/connect'
import {
  ClaudeImportSection, ClaudeImportStatus,
  type ClaudeImportItem, type ClaudeImportReport, type RunClaudeImportResponse
} from '~/gen/harness/agent/v1/import_pb'
import type { ImportSourceItem, ImportSourceReport, RunImportSourceResponse } from '~/gen/harness/agent/v1/import_sources_pb'
import type { ClaudeSection } from './claudeCode'
import type { ImportHandle, ImportHandlers, ImportItem, ImportReport, ImportStatus } from './types'

const SECTION_NAME: Record<ClaudeImportSection, ClaudeSection | ''> = {
  [ClaudeImportSection.UNSPECIFIED]: '',
  [ClaudeImportSection.MEMORY]: 'memory',
  [ClaudeImportSection.SETTINGS]: 'settings',
  [ClaudeImportSection.SKILLS]: 'skills',
  [ClaudeImportSection.AGENTS]: 'agents',
  [ClaudeImportSection.COMMANDS]: 'commands',
  [ClaudeImportSection.OUTPUT_STYLES]: 'output-styles',
  [ClaudeImportSection.MCP_SERVERS]: 'mcp',
  [ClaudeImportSection.SESSIONS]: 'sessions',
  [ClaudeImportSection.WORKFLOWS]: 'workflows'
}

// Sessions travel as project paths or session IDs, never as a section checkbox.
const REQUEST_SECTIONS = new Map<ClaudeSection, ClaudeImportSection>()
for (const [id, name] of Object.entries(SECTION_NAME)) {
  if (name && name !== 'sessions') REQUEST_SECTIONS.set(name, Number(id))
}

/** @param sections Chosen sections. @returns Recognized request values in selection order. */
export function resolveSections(sections: ClaudeSection[]): ClaudeImportSection[] {
  return sections.map(name => REQUEST_SECTIONS.get(name)).filter((id): id is ClaudeImportSection => id !== undefined)
}

/** Shared status vocabulary for scanned items, sessions and progress reports. */
export const IMPORT_STATUS: Record<ClaudeImportStatus, ImportStatus> = {
  [ClaudeImportStatus.UNSPECIFIED]: 'skipped',
  [ClaudeImportStatus.NEW]: 'new',
  [ClaudeImportStatus.EXISTS]: 'exists',
  [ClaudeImportStatus.SKIPPED]: 'skipped',
  [ClaudeImportStatus.MANUAL]: 'manual',
  [ClaudeImportStatus.IMPORTED]: 'imported',
  [ClaudeImportStatus.QUEUED]: 'queued',
  [ClaudeImportStatus.ERROR]: 'error'
}

function resolveItemFields(item: ClaudeImportItem | ImportSourceItem) {
  return { kind: item.kind, name: item.name, status: IMPORT_STATUS[item.status], note: item.note }
}

/** @param item Source record. @returns Display fields with the original selection ID and trust flags. */
export function sourceItemView(item: ImportSourceItem) {
  const { id, section, source, target, needsTrust, hasSecrets } = item
  return { ...resolveItemFields(item), id, section, source, target, needsTrust, hasSecrets }
}

/** @param item A scanned or completed item. @returns Its source-specific display fields. */
export function importItemView(item: ClaudeImportItem | ImportSourceItem): ImportItem {
  if ('id' in item) return sourceItemView(item)
  return { ...resolveItemFields(item), section: SECTION_NAME[item.section] }
}

/** @param report Final server report. @returns All counters, including queued uploads for Claude Code. */
export function importReportView(report: ClaudeImportReport | ImportSourceReport): ImportReport {
  const { items, imported, exists, skipped, errors, manual, error } = report
  const queued = 'queued' in report ? report.queued : 0
  return { items: items.map(importItemView), imported, exists, skipped, queued, errors, manual, error }
}

/**
 * @param open Start a source-specific RPC with the run's cancellation signal.
 * @param handlers Observe progress in stream order.
 * @returns A cancellable run that resolves to the last report or null on cancellation.
 */
export function createImportStream(
  open: (signal: AbortSignal) => AsyncIterable<RunClaudeImportResponse | RunImportSourceResponse>,
  handlers: ImportHandlers
): ImportHandle {
  const abort = new AbortController()
  async function consume() {
    let report: ImportReport | null = null
    try {
      for await (const { event } of open(abort.signal)) {
        if (event.case === 'progress') {
          const { current, done, total, item } = event.value
          handlers.onProgress?.({ current, done, total, item: item ? importItemView(item) : undefined })
        } else if (event.case === 'report') {
          report = importReportView(event.value)
        }
      }
    } catch (cause) {
      if (abort.signal.aborted || ConnectError.from(cause).code === Code.Canceled) return null
      throw cause
    }
    return report
  }
  return { done: consume(), cancel: () => abort.abort() }
}
