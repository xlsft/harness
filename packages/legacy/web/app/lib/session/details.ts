import { formatDuration } from '~/utils/format'
import { editedPath, isEditTool } from '~/utils/tools'
import { tt } from '~~/modules/locales/runtime'
import { sessionActivity } from './activity'
import type { SessionState } from './types'

const DETAILS_OUTPUT_LIMIT = 3
const MINUTE_MS = 60_000

function age(ms: number) {
  return `${Math.max(1, Math.round(ms / MINUTE_MS))}m`
}

/**
 * @param session Current transcript in display order.
 * @returns The last three successfully edited paths in chronological order.
 */
export function resolveSessionOutputs(session: SessionState) {
  const files = new Set<string>()
  for (const item of session.items) {
    if (item.kind !== 'tool' || item.status !== 'ok' || !isEditTool(item.name)) continue
    const path = editedPath(item)
    if (!path) continue
    files.delete(path)
    files.add(path)
  }
  return [...files].slice(-DETAILS_OUTPUT_LIMIT)
}

/**
 * @param session Session with supported agent and task capabilities.
 * @returns Visible activity sections and their running rows in session order.
 */
export function resolveSessionActivity(session: SessionState) {
  const groups = [
    { capability: 'sub_sessions', title: tt('Agents'), icon: 'agent' as const, duration: age, read: sessionActivity.resolveAgents },
    { capability: 'background_tasks', title: tt('Background tasks'), icon: 'term' as const, duration: formatDuration, read: sessionActivity.resolveTasks }
  ]
  return groups.filter(group => !session.meta.unsupported.includes(group.capability)).map(({ read, ...group }) => {
    const items = read(session)
    const running = items.filter(sessionActivity.isRunning).map(item => ({
      id: item.id,
      startedAt: item.startedAt,
      label: 'command' in item ? item.command : item.name,
      port: 'command' in item ? sessionActivity.resolvePort(item) : undefined
    }))
    return { ...group, running, finished: items.length - running.length }
  })
}
